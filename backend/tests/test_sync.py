"""Outbox sync against the throwaway Postgres DB with ERPNext stubbed. See conftest.py."""

import json

import httpx
import pytest
from sqlalchemy import update

pytestmark = [pytest.mark.db, pytest.mark.anyio]


async def _set_settings(**values):
    from app.db import SessionLocal
    from app.models import AppSettings

    async with SessionLocal() as s:
        await s.execute(update(AppSettings).where(AppSettings.id == 1).values(**values))
        await s.commit()


async def _set_live():
    from app.services.crypto import encrypt

    await _set_settings(mode="live", site_url="https://erp.example.com", api_key="k", api_secret_enc=encrypt("s"))


async def _create(client, code: str) -> dict:
    r = await client.post(
        "/items",
        json={
            "item_code": code,
            "item_name": f"Sync test {code}",
            "item_group": "Electrical",
            "stock_uom": "Pc",
            "standard_rate": 10,
            "is_stock_item": True,
        },
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _run(transport):
    from app.db import SessionLocal
    from app.erpnext.sync import run_pending

    return await run_pending(SessionLocal, transport=transport)


async def _jobs(client) -> list[dict]:
    return (await client.get("/sync/jobs", params={"limit": 500})).json()["jobs"]


def _one(jobs: list[dict], ref: str) -> dict:
    return next(j for j in jobs if j["ref_id"] == ref)


async def test_demo_mode_run_endpoint_marks_synced(client):
    await _set_settings(mode="demo")
    await _create(client, "SYNC-DEMO-1")
    r = await client.post("/sync/run")
    assert r.status_code == 200 and r.json()["synced"] >= 1
    assert _one(await _jobs(client), "SYNC-DEMO-1")["status"] == "synced"
    assert (await client.get("/items/SYNC-DEMO-1")).json()["erp_sync_status"] == "Synced"


async def test_live_sync_success_failure_backoff_and_retry(client):
    await _create(client, "SYNC-OK-1")
    await _create(client, "SYNC-BAD-1")
    await _create(client, "SYNC-DOWN-1")
    await client.patch("/items/SYNC-OK-1", json={"item_name": "Renamed"})  # PUT must wait for the POST
    await _set_live()

    sent = []

    def handler(req: httpx.Request):
        code = json.loads(req.content).get("item_code", "") if req.content else ""
        sent.append((req.method, code))
        if code == "SYNC-BAD-1":
            return httpx.Response(417, json={"exception": "frappe.exceptions.ValidationError: UOM Pc not found"})
        if code == "SYNC-DOWN-1":
            return httpx.Response(503, text="maintenance")
        return httpx.Response(200, json={"data": {"name": code}})

    try:
        await _run(httpx.MockTransport(handler))
        jobs = await _jobs(client)

        ok_jobs = [j for j in jobs if j["ref_id"] == "SYNC-OK-1"]
        assert len(ok_jobs) == 2 and {j["status"] for j in ok_jobs} == {"synced"}
        assert [m for m, c in sent if c == "SYNC-OK-1"] == ["POST", "PUT"]
        assert (await client.get("/items/SYNC-OK-1")).json()["erp_sync_status"] == "Synced"

        bad = _one(jobs, "SYNC-BAD-1")
        assert bad["status"] == "failed" and "UOM Pc not found" in bad["last_error"]
        assert (await client.get("/items/SYNC-BAD-1")).json()["erp_sync_status"] == "Failed"

        down = _one(jobs, "SYNC-DOWN-1")
        assert down["status"] == "queued" and down["attempts"] == 1 and "503" in down["last_error"]

        # Backed off: an immediate second run does not resend it.
        sent.clear()
        await _run(httpx.MockTransport(handler))
        assert ("POST", "SYNC-DOWN-1") not in sent

        r = await client.post(f"/sync/jobs/{bad['id']}/retry")
        assert r.json()["status"] == "queued" and r.json()["attempts"] == 0
        assert (await client.get("/items/SYNC-BAD-1")).json()["erp_sync_status"] == "Queued"
        assert (await client.post(f"/sync/jobs/{ok_jobs[0]['id']}/retry")).status_code == 409
    finally:
        await _set_settings(mode="demo")


async def test_live_without_credentials_does_nothing(client):
    await _set_settings(mode="live", api_secret_enc="")
    try:
        r = await client.post("/sync/run")
        assert r.json()["processed"] == 0 and "missing" in r.json()["skipped_reason"]
    finally:
        await _set_settings(mode="demo")
