"""API tests against a real (throwaway) Postgres database. See conftest.py."""

import pytest
from sqlalchemy import select

pytestmark = [pytest.mark.db, pytest.mark.anyio]


async def _jobs_for(ref_id: str) -> list:
    from app.db import SessionLocal
    from app.models import SyncJob

    async with SessionLocal() as s:
        return (await s.scalars(select(SyncJob).where(SyncJob.ref_id == ref_id).order_by(SyncJob.id))).all()


async def test_health(client):
    r = await client.get("/health")
    assert r.json() == {"status": "ok", "db": True}


async def test_seed_catalog_in_legacy_order(client):
    r = await client.get("/items")
    assert r.status_code == 200
    items = r.json()
    assert len(items) == 16
    assert items[0]["item_code"] == "HW-PT-001"
    assert items[-1]["item_code"] == "HW-LC-016"
    assert isinstance(items[0]["standard_rate"], float)


async def test_filters_search_and_sort(client):
    r = await client.get("/items", params={"group": "Electrical"})
    assert {i["item_code"] for i in r.json()} == {"HW-EL-010", "HW-EL-011", "HW-EL-012"}

    r = await client.get("/items", params={"group": "Electrical", "in_stock": True})
    assert "HW-EL-012" not in {i["item_code"] for i in r.json()}  # seeded with 0 stock

    r = await client.get("/items", params={"q": "boysen"})
    assert {i["item_code"] for i in r.json()} == {"HW-PN-003", "HW-PN-004"}

    r = await client.get("/items", params={"q": "yard bay 0"})  # bin location is searchable
    assert {i["item_code"] for i in r.json()} == {"HW-LC-005", "HW-LC-006", "HW-LC-007", "HW-LC-016"}

    r = await client.get("/items", params={"q": "100%"})  # LIKE wildcards are escaped
    assert [i["item_code"] for i in r.json()] == []

    r = await client.get("/items", params={"sort": "price_desc"})
    assert r.json()[0]["item_code"] == "HW-PT-001"


async def test_by_barcode(client):
    r = await client.get("/items/by-barcode/4800300100059")
    assert r.json()["item_code"] == "HW-LC-005"
    assert (await client.get("/items/by-barcode/0000000000000")).status_code == 404


async def test_reference_data(client):
    customers = (await client.get("/customers")).json()
    walk_in = customers[0]
    assert {k: walk_in[k] for k in ("name", "price_list", "terms", "is_default", "credit_limit", "balance")} == {
        "name": "Walk-in Customer",
        "price_list": "Standard Selling",
        "terms": "COD",
        "is_default": True,
        "credit_limit": 0,
        "balance": 0,
    }
    assert len(customers) == 1  # demo customers removed in 0004; only the walk-in default remains
    assert len((await client.get("/pos-profiles")).json()) == 2
    assert [g["name"] for g in (await client.get("/item-groups")).json()][0] == "Power Tools"


async def test_create_item_enqueues_sync_and_rejects_duplicates(client):
    sku = (await client.get("/items/next-sku", params={"group": "Plumbing"})).json()["item_code"]
    assert sku == "HW-PL-017"

    body = {
        "item_code": sku.lower(),  # normalised to upper case
        "item_name": "PVC Elbow 1/2in",
        "item_group": "Plumbing",
        "standard_rate": "18.50",
        "opening_stock": "120",
    }
    r = await client.post("/items", json=body)
    assert r.status_code == 201, r.text
    item = r.json()
    assert item["item_code"] == sku
    assert item["erp_sync_status"] == "Queued"
    assert len(item["barcode"]) == 13

    # Newest item is listed first.
    assert (await client.get("/items")).json()[0]["item_code"] == sku

    jobs = await _jobs_for(sku)
    assert [(j.doctype, j.method, j.status) for j in jobs] == [("Item", "POST", "queued")]
    assert jobs[0].payload["standard_rate"] == 18.5

    assert (await client.post("/items", json=body)).status_code == 409
    dup_barcode = {**body, "item_code": "HW-PL-999", "barcode": item["barcode"]}
    assert (await client.post("/items", json=dup_barcode)).status_code == 409
    bad_group = {**body, "item_code": "HW-XX-001", "item_group": "Nope"}
    assert (await client.post("/items", json=bad_group)).status_code == 422
    negative = {**body, "item_code": "HW-PL-998", "standard_rate": "-1"}
    assert (await client.post("/items", json=negative)).status_code == 422


async def test_non_stock_item_gets_999(client):
    r = await client.post(
        "/items",
        json={
            "item_code": "SVC-CUT-001",
            "item_name": "Pipe Threading Service",
            "item_group": "Plumbing",
            "standard_rate": "50",
            "is_stock_item": False,
        },
    )
    assert r.json()["actual_qty"] == 999.0


async def test_update_item_enqueues_put(client):
    r = await client.patch(
        "/items/HW-FH-014",
        json={"standard_rate": "92.00", "actual_qty": "80.5", "bin_location": "  "},
    )
    assert r.status_code == 200, r.text
    item = r.json()
    assert item["standard_rate"] == 92.0
    assert item["actual_qty"] == 80.5
    assert item["bin_location"] == "Aisle A-01"  # legacy fallback for blank bin
    assert item["erp_sync_status"] == "Queued"

    jobs = await _jobs_for("HW-FH-014")
    assert jobs[-1].method == "PUT" and jobs[-1].label == "Updated Common Wire Nails 3\" (CW-3)"

    assert (await client.patch("/items/NOPE", json={"standard_rate": "1"})).status_code == 404


async def test_sync_jobs_listing(client):
    r = await client.get("/sync/jobs")
    body = r.json()
    # Earlier tests created 2 items and edited 1, each queuing one job.
    assert body["queued"] == 3 and body["failed"] == 0
    assert body["jobs"][0]["method"] == "PUT"  # newest first
    assert {j["status"] for j in (await client.get("/sync/jobs", params={"status": "synced"})).json()["jobs"]} == set()


async def test_settings_never_expose_secret(client):
    r = await client.get("/settings")
    s = r.json()
    assert s["mode"] == "demo" and s["currency_symbol"] == "₱"
    assert "api_secret" not in s and "api_secret_enc" not in s

    r = await client.put(
        "/settings",
        json={"site_url": "https://erp.example.com/", "api_key": "abcd1234", "api_secret": "s3cret"},
    )
    s = r.json()
    assert s["site_url"] == "https://erp.example.com"
    assert s["api_key_hint"] == "…1234" and s["has_api_secret"] is True
    assert "s3cret" not in r.text

    from app.db import SessionLocal
    from app.models import AppSettings
    from app.services.crypto import decrypt

    async with SessionLocal() as sess:
        row = await sess.get(AppSettings, 1)
        assert row.api_secret_enc != "s3cret" and decrypt(row.api_secret_enc) == "s3cret"


async def test_profile_switch_changes_warehouse_and_live_needs_creds(client):
    s = (await client.put("/settings", json={"pos_profile": "Contractors Depot"})).json()
    assert s["warehouse"] == "Contractors Yard - IG"

    assert (await client.put("/settings", json={"pos_profile": "Ghost"})).status_code == 422

    await client.put("/settings", json={"api_secret": ""})
    r = await client.put("/settings", json={"mode": "live"})
    assert r.status_code == 422
    assert (await client.get("/settings")).json()["mode"] == "demo"  # rejected change not saved
