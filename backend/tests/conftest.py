"""Test setup.

Unit tests need nothing. API tests (marked `db`) run against a dedicated database that is
created, migrated and dropped by this file. Point them at it with TEST_DATABASE_URL, or let
it derive `<db>_test` from DATABASE_URL. The real database is never touched.
"""

import asyncio
import os
import re

import pytest

_base_url = os.environ.get("TEST_DATABASE_URL") or (
    re.sub(r"/([^/?]+)(\?|$)", r"/\1_test\2", os.environ["DATABASE_URL"]) if os.environ.get("DATABASE_URL") else ""
)

if _base_url:
    # Must happen before anything imports app.config.
    os.environ["DATABASE_URL"] = _base_url
    os.environ["DB_NULLPOOL"] = "true"


def pytest_collection_modifyitems(config, items):
    if _base_url:
        return
    skip = pytest.mark.skip(reason="No TEST_DATABASE_URL / DATABASE_URL; API tests need Postgres.")
    for item in items:
        if "db" in item.keywords:
            item.add_marker(skip)


async def _recreate_database(url: str) -> None:
    import asyncpg

    m = re.match(r"postgresql\+asyncpg://(?P<auth>[^@]+)@(?P<host>[^/]+)/(?P<db>[^?]+)", url)
    assert m, f"unexpected TEST_DATABASE_URL {url}"
    db = m["db"]
    assert db.endswith("_test"), "refusing to recreate a database whose name doesn't end in _test"
    conn = await asyncpg.connect(f"postgresql://{m['auth']}@{m['host']}/postgres")
    try:
        await conn.execute(f'DROP DATABASE IF EXISTS "{db}" WITH (FORCE)')
        await conn.execute(f'CREATE DATABASE "{db}"')
    finally:
        await conn.close()


@pytest.fixture(scope="session")
def migrated_db():
    from alembic import command
    from alembic.config import Config

    asyncio.run(_recreate_database(_base_url))
    cfg = Config(os.path.join(os.path.dirname(__file__), "..", "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(os.path.dirname(__file__), "..", "alembic"))
    command.upgrade(cfg, "head")
    asyncio.run(_seed_fixtures())
    yield
    command.downgrade(cfg, "base")


TEST_USER, TEST_PASSWORD = "tester", "tester-pass"


async def _seed_fixtures() -> None:
    """Production removes the demo catalog (0005); tests still use it, plus a manager login."""
    import importlib.util
    from decimal import Decimal

    from app.db import SessionLocal
    from app.models import Item, User
    from app.services.auth import hash_password

    path = os.path.join(os.path.dirname(__file__), "..", "alembic", "versions", "0002_seed.py")
    spec = importlib.util.spec_from_file_location("seed_0002", path)
    seed = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(seed)

    async with SessionLocal() as s, s.begin():
        for row in seed.SEED_ITEMS:
            s.add(Item(**{**row, **{k: Decimal(row[k]) for k in seed.NUMERIC_KEYS}}, is_stock_item=True, erp_sync_status="Synced"))
            await s.flush()  # keep `seq` in catalog order
        s.add(User(username=TEST_USER, full_name="Test Manager", role="manager", password_hash=hash_password(TEST_PASSWORD)))


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
async def client(migrated_db):
    import httpx

    from app.main import app

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test/api/v1") as c:
        r = await c.post("/auth/login", json={"username": TEST_USER, "password": TEST_PASSWORD})
        assert r.status_code == 200, r.text
        c.headers["Authorization"] = f"Bearer {r.json()['token']}"
        if r.json()["shift"] is None:
            assert (await c.post("/shifts/open", json={"opening_cash": 1000})).status_code == 201
        yield c


@pytest.fixture
async def anon_client(migrated_db):
    import httpx

    from app.main import app

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test/api/v1") as c:
        yield c
