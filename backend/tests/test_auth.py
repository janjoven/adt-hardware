"""Cashier login, shifts with opening/closing cash counts, and role checks."""

import uuid

import pytest

pytestmark = [pytest.mark.db, pytest.mark.anyio]


def _sale(customer="Walk-in Customer", payments=None, code="HW-FH-013", qty=1):
    return {
        "client_uuid": str(uuid.uuid4()),
        "customer": customer,
        "lines": [{"item_code": code, "qty": qty}],
        "vat_mode": "vat_inc",
        "discount_type": "pct",
        "discount_val": 0,
        "ref_note": "",
        "payments": payments or [{"mode": "Cash", "amount": 1000, "reference": ""}],
    }


async def _login(c, username, password):
    r = await c.post("/auth/login", json={"username": username, "password": password})
    assert r.status_code == 200, r.text
    c.headers["Authorization"] = f"Bearer {r.json()['token']}"
    return r.json()


async def test_everything_needs_login(anon_client):
    assert (await anon_client.get("/health")).status_code == 200
    for path in ("/items", "/customers", "/settings", "/sync/jobs", "/reports/sales", "/users"):
        assert (await anon_client.get(path)).status_code == 401, path
    anon_client.headers["Authorization"] = "Bearer not-a-token"
    assert (await anon_client.get("/items")).status_code == 401


async def test_wrong_password_and_lockout(anon_client):
    for _ in range(5):
        r = await anon_client.post("/auth/login", json={"username": "lockme", "password": "x"})
        assert r.status_code == 401
    r = await anon_client.post("/auth/login", json={"username": "lockme", "password": "x"})
    assert r.status_code == 429


async def test_cashier_shift_cash_reconciliation(client, anon_client):
    r = await client.post("/users", json={"username": "Maria", "full_name": "Maria Santos", "password": "secret1", "role": "cashier"})
    assert r.status_code == 201, r.text
    assert r.json()["username"] == "maria"
    assert (await client.post("/users", json={"username": "maria", "password": "secret1"})).status_code == 409

    c = anon_client
    login = await _login(c, "MARIA", "secret1")  # usernames are case-insensitive
    assert login["user"]["role"] == "cashier" and login["shift"] is None

    # No sale before the opening cash count.
    r = await c.post("/invoices", json=_sale())
    assert r.status_code == 409 and "opening cash" in r.json()["detail"]

    r = await c.post("/shifts/open", json={"opening_cash": "2000.00"})
    assert r.status_code == 201, r.text
    assert r.json()["opening_cash"] == 2000 and r.json()["expected_cash"] == 2000
    assert (await c.post("/shifts/open", json={"opening_cash": 5})).status_code == 409

    # Cash sale 355 paid with 1000 -> 355 kept in the drawer; a GCash sale adds nothing.
    assert (await c.post("/invoices", json=_sale())).status_code == 201
    gcash = [{"mode": "GCash", "amount": 355, "reference": "GC-1"}]
    assert (await c.post("/invoices", json=_sale(payments=gcash))).status_code == 201

    cur = (await c.get("/shifts/current")).json()
    assert cur["invoice_count"] == 2 and cur["gross_total"] == 710
    assert cur["sales_by_mode"] == {"Cash": 355.0, "GCash": 355.0}
    assert cur["cash_sales"] == 355 and cur["expected_cash"] == 2355

    # Logging in again resumes the same shift without a new count.
    again = await _login(c, "maria", "secret1")
    assert again["shift"]["id"] == cur["id"]

    r = await c.post("/shifts/close", json={"closing_cash": "2350", "note": "short 5"})
    assert r.status_code == 200, r.text
    closed = r.json()
    assert closed["status"] == "closed"
    assert (closed["expected_cash"], closed["closing_cash"], closed["cash_difference"]) == (2355, 2350, -5)
    assert closed["closing_note"] == "short 5"
    assert (await c.get("/shifts/current")).status_code == 409

    # Manager sees it in the shift list.
    shifts = (await client.get("/shifts")).json()
    assert any(s["id"] == closed["id"] and s["cashier"] == "Maria Santos" and s["cash_difference"] == -5 for s in shifts)


async def test_cashier_cannot_do_manager_things(client, anon_client):
    await client.post("/users", json={"username": "pedro", "password": "secret1", "role": "cashier"})
    c = anon_client
    await _login(c, "pedro", "secret1")
    assert (await c.get("/settings")).status_code == 200  # can read
    assert (await c.put("/settings", json={"currency": "USD"})).status_code == 403
    assert (await c.post("/settings/test-connection", json={})).status_code == 403
    assert (await c.get("/users")).status_code == 403
    assert (await c.get("/shifts")).status_code == 403
    assert (await c.patch("/items/HW-FH-013", json={"standard_rate": 1})).status_code == 403
    r = await c.post("/customers", json={"name": "Cashier Credit Co", "credit_limit": 5000})
    assert r.status_code == 403


async def test_deactivated_user_is_logged_out(client, anon_client):
    r = await client.post("/users", json={"username": "temp", "password": "secret1"})
    uid = r.json()["id"]
    await _login(anon_client, "temp", "secret1")
    assert (await anon_client.get("/auth/me")).status_code == 200
    assert (await client.patch(f"/users/{uid}", json={"is_active": False})).status_code == 200
    assert (await anon_client.get("/auth/me")).status_code == 401
    r = await anon_client.post("/auth/login", json={"username": "temp", "password": "secret1"})
    assert r.status_code == 401


async def test_manager_cannot_lock_themselves_out(client):
    me = (await client.get("/auth/me")).json()["user"]
    r = await client.patch(f"/users/{me['id']}", json={"is_active": False})
    assert r.status_code == 422
