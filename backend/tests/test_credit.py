"""Checkout, customer credit accounts and payments, plus their ERPNext sync. See conftest.py."""

import json
import uuid

import httpx
import pytest
from sqlalchemy import update

pytestmark = [pytest.mark.db, pytest.mark.anyio]

CUSTOMER = "Rizal Builders Supply"


def _uuid() -> str:
    return str(uuid.uuid4())


async def _set_settings(**values):
    from app.db import SessionLocal
    from app.models import AppSettings

    async with SessionLocal() as s:
        await s.execute(update(AppSettings).where(AppSettings.id == 1).values(**values))
        await s.commit()


async def _sell(client, customer, payments, lines=None, **extra):
    body = {
        "client_uuid": _uuid(),
        "customer": customer,
        # HW-LC-005 cement: PHP 248 / bag, VAT inclusive.
        "lines": lines or [{"item_code": "HW-LC-005", "qty": 10}],
        "payments": payments,
        **extra,
    }
    return await client.post("/invoices", json=body)


async def _item_qty(client, code="HW-LC-005") -> float:
    return (await client.get(f"/items/{code}")).json()["actual_qty"]


async def test_cash_checkout_saves_invoice_deducts_stock_and_queues_submitted_sales_invoice(client):
    before = await _item_qty(client)
    r = await _sell(client, "Walk-in Customer", [{"mode": "Cash", "amount": 3000}])
    assert r.status_code == 201, r.text
    inv = r.json()
    assert inv["erp_doctype"] == "Sales Invoice" and inv["id"].startswith("ACC-PSINV-")
    assert inv["grand_total"] == 2480 and inv["change_due"] == 520 and inv["credit_amount"] == 0
    assert inv["payments"] == [{"mode_of_payment": "Cash", "amount": 2480, "reference_no": ""}]  # net of change
    assert await _item_qty(client) == before - 10

    jobs = (await client.get("/sync/jobs")).json()["jobs"]
    job = next(j for j in jobs if j["ref_id"] == inv["id"])
    assert job["doctype"] == "Sales Invoice" and job["payload"]["customer"] == "Walk-in Customer"
    # Submitted at once so stock and the ledger update without a POS Closing Entry.
    assert job["payload"]["docstatus"] == 1 and job["payload"]["is_pos"] == 1
    assert job["payload"]["disable_rounded_total"] == 1
    assert job["payload"]["payments"] == [{"mode_of_payment": "Cash", "amount": 2480.0}]


async def test_checkout_validation(client):
    r = await _sell(client, "Walk-in Customer", [{"mode": "Cash", "amount": 100}])
    assert r.status_code == 422 and "less than the total" in r.json()["detail"]

    r = await _sell(client, "Walk-in Customer", [{"mode": "GCash", "amount": 3000, "reference": "x1"}])
    assert r.status_code == 422 and "Change can only be given from cash" in r.json()["detail"]

    r = await _sell(client, "Walk-in Customer", [{"mode": "GCash", "amount": 2480}])
    assert r.status_code == 422 and "reference" in r.json()["detail"]

    r = await _sell(client, "Walk-in Customer", [{"mode": "Charge to Account", "amount": 2480}])
    assert r.status_code == 422 and "no credit line" in r.json()["detail"]

    r = await _sell(client, "Walk-in Customer", [{"mode": "Cash", "amount": 99999}], lines=[{"item_code": "HW-EL-012", "qty": 1}])
    assert r.status_code == 409 and "in stock" in r.json()["detail"]  # seeded with 0 stock


async def test_checkout_is_idempotent(client):
    body = {"client_uuid": _uuid(), "customer": "Walk-in Customer", "lines": [{"item_code": "HW-LC-005", "qty": 1}], "payments": [{"mode": "Cash", "amount": 248}]}
    before = await _item_qty(client)
    first = await client.post("/invoices", json=body)
    again = await client.post("/invoices", json=body)
    assert first.status_code == 201 and again.status_code == 200
    assert first.json()["id"] == again.json()["id"]
    assert await _item_qty(client) == before - 1


async def test_register_credit_customer_sell_on_account_and_pay(client):
    r = await client.post(
        "/customers",
        json={"name": CUSTOMER, "terms": "NET 30", "phone": "0917 555 0101", "credit_limit": 5000, "price_list": "Contractor Rate"},
    )
    assert r.status_code == 201, r.text
    c = r.json()
    assert c["credit_limit"] == 5000 and c["available_credit"] == 5000 and c["erp_sync_status"] == "Queued"
    assert (await client.post("/customers", json={"name": CUSTOMER.lower()})).status_code == 409

    # Part cash, part on account.
    r = await _sell(client, CUSTOMER, [{"mode": "Cash", "amount": 480}, {"mode": "Charge to Account", "amount": 2000}])
    assert r.status_code == 201, r.text
    inv1 = r.json()
    assert inv1["erp_doctype"] == "Sales Invoice" and inv1["id"].startswith("ACC-SINV-")
    assert inv1["credit_amount"] == 2000 and inv1["outstanding_amount"] == 2000 and inv1["customer_balance"] == 2000
    assert inv1["due_date"] > inv1["posting_date"]

    # Fully on account.
    inv2 = (await _sell(client, CUSTOMER, [{"mode": "Charge to Account", "amount": 2480}])).json()
    assert inv2["customer_balance"] == 4480

    # Over the limit: only 520 left.
    r = await _sell(client, CUSTOMER, [{"mode": "Charge to Account", "amount": 2480}])
    assert r.status_code == 422 and "Credit limit exceeded" in r.json()["detail"] and "520" in r.json()["detail"]

    acct = (await client.get(f"/customers/{CUSTOMER}/account")).json()
    assert acct["customer"]["balance"] == 4480 and acct["customer"]["available_credit"] == 520
    assert [i["id"] for i in acct["open_invoices"]] == [inv1["id"], inv2["id"]]

    # Payment is applied oldest first.
    pay_body = {"client_uuid": _uuid(), "amount": 2500, "mode_of_payment": "Cash"}
    r = await client.post(f"/customers/{CUSTOMER}/payments", json=pay_body)
    assert r.status_code == 201, r.text
    receipt = r.json()
    assert receipt["balance"] == 1980 and receipt["available_credit"] == 3020
    assert receipt["payment"]["allocations"] == [
        {"invoice_id": inv1["id"], "amount": 2000},
        {"invoice_id": inv2["id"], "amount": 500},
    ]
    again = await client.post(f"/customers/{CUSTOMER}/payments", json=pay_body)
    assert again.status_code == 200 and again.json()["payment"]["id"] == receipt["payment"]["id"]

    r = await client.post(f"/customers/{CUSTOMER}/payments", json={"client_uuid": _uuid(), "amount": 5000, "mode_of_payment": "Cash"})
    assert r.status_code == 422 and "more than the outstanding" in r.json()["detail"]
    r = await client.post(f"/customers/{CUSTOMER}/payments", json={"client_uuid": _uuid(), "amount": 10, "mode_of_payment": "GCash"})
    assert r.status_code == 422 and "reference" in r.json()["detail"]

    acct = (await client.get(f"/customers/{CUSTOMER}/account")).json()
    assert [(i["id"], i["outstanding_amount"]) for i in acct["open_invoices"]] == [(inv2["id"], 1980)]

    # Raising the limit queues a Customer update.
    r = await client.patch(f"/customers/{CUSTOMER}", json={"credit_limit": 20000})
    assert r.json()["available_credit"] == 18020
    assert (await client.patch("/customers/Walk-in Customer", json={"credit_limit": 100})).status_code == 422


async def test_credit_documents_sync_to_erpnext_in_dependency_order(client):
    """Customer -> Sales Invoice -> Payment Entry, with ERPNext names substituted in."""
    from app.services.crypto import encrypt

    jobs = (await client.get("/sync/jobs", params={"limit": 500})).json()["jobs"]
    mine = sorted((j for j in jobs if CUSTOMER in j["label"] or j["ref_id"] == CUSTOMER), key=lambda j: j["id"])
    pay_job = next(j for j in mine if j["doctype"] == "Payment Entry")
    assert pay_job["payload"]["party"] == {"$erp": mine[0]["id"]}  # placeholder for the new Customer
    assert all("$erp" in ref["reference_name"] for ref in pay_job["payload"]["references"])

    await _set_settings(mode="live", site_url="https://erp.example.com", api_key="k", api_secret_enc=encrypt("s"))
    sent = []

    def handler(req: httpx.Request):
        path = req.url.path
        if path.endswith("get_bank_cash_account"):
            assert req.url.params["mode_of_payment"] == "Cash"
            return httpx.Response(200, json={"message": {"account": "Cash - ADTB"}})
        body = json.loads(req.content) if req.content else {}
        sent.append((req.method, path, body))
        if body.get("doctype") == "Customer":
            return httpx.Response(200, json={"data": {"name": "CUST-00042"}})
        if body.get("doctype") == "Sales Invoice":
            return httpx.Response(200, json={"data": {"name": f"SINV-{len(sent)}"}})
        return httpx.Response(200, json={"data": {"name": body.get("item_code") or f"DOC-{len(sent)}"}})

    from app.db import SessionLocal
    from app.erpnext.sync import run_pending

    try:
        for _ in range(3):  # dependants wait for their dependencies; make them due again and re-run
            await run_pending(SessionLocal, transport=httpx.MockTransport(handler))
            from app.models import SyncJob

            async with SessionLocal() as s:
                await s.execute(update(SyncJob).where(SyncJob.status == "queued").values(next_attempt_at=SyncJob.created_at))
                await s.commit()
    finally:
        await _set_settings(mode="demo")

    docs = [b for m, p, b in sent if b.get("doctype") in ("Customer", "Sales Invoice", "Payment Entry") and (b.get("customer_name") == CUSTOMER or b.get("customer") == "CUST-00042" or b.get("party") == "CUST-00042")]
    kinds = [d["doctype"] for d in docs]
    assert kinds.index("Customer") < kinds.index("Sales Invoice") < kinds.index("Payment Entry")

    first_customer = next(d for d in docs if d["doctype"] == "Customer")
    assert first_customer["credit_limits"][0]["credit_limit"] == 5000 and first_customer["mobile_no"] == "0917 555 0101"

    sinv = [d for d in docs if d["doctype"] == "Sales Invoice"]
    assert all(d["customer"] == "CUST-00042" and d["docstatus"] == 1 for d in sinv)
    assert sinv[0]["is_pos"] == 1 and sinv[0]["payments"] == [{"mode_of_payment": "Cash", "amount": 480.0}]
    assert sinv[1]["is_pos"] == 0 and sinv[1]["payments"] == []

    pe = next(d for d in docs if d["doctype"] == "Payment Entry")
    assert pe["party"] == "CUST-00042" and pe["paid_to"] == "Cash - ADTB" and pe["paid_amount"] == 2500.0
    assert len(pe["references"]) == 2 and all(r["reference_name"].startswith("SINV-") for r in pe["references"])

    acct = (await client.get(f"/customers/{CUSTOMER}/account")).json()
    assert acct["customer"]["erp_sync_status"] == "Synced"
    assert acct["payments"][0]["erp_sync_status"] == "Synced"
