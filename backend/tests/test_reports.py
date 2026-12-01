"""Sales and credit-history reports. Runs after test_credit.py, whose sales (all dated today) it reports on."""

from datetime import timedelta

import pytest

pytestmark = [pytest.mark.db, pytest.mark.anyio]

CUSTOMER = "Rizal Builders Supply"  # from test_credit.py: charged 2000 + 2480, paid 2500


async def test_sales_report_defaults_to_today(client):
    r = (await client.get("/reports/sales")).json()
    assert r["date_from"] == r["date_to"]
    t = r["totals"]
    assert t["invoices"] >= 4
    assert t["on_credit"] == 4480
    assert t["collected"] == round(t["gross"] - t["on_credit"], 2)
    assert round(t["net"] + t["vat"], 2) == t["gross"]  # all test sales are VAT inclusive
    modes = {m["mode"]: m["amount"] for m in r["by_mode"]}
    assert modes["Charge to Account"] == 4480
    assert len(r["by_day"]) == 1 and r["by_day"][0]["gross"] == t["gross"]
    assert r["top_items"][0]["item_code"] == "HW-LC-005"
    assert {i["erp_doctype"] for i in r["invoices"]} == {"Sales Invoice"}


async def test_credit_report_for_today(client):
    r = (await client.get("/reports/credit", params={"customer": CUSTOMER})).json()
    row = r["customers"][0]
    assert (row["opening"], row["charged"], row["paid"], row["closing"]) == (0, 4480, 2500, 1980)
    assert r["totals"]["closing"] == 1980
    kinds = [e["kind"] for e in r["entries"]]
    assert kinds.count("charge") == 2 and kinds.count("payment") == 1
    pay = next(e for e in r["entries"] if e["kind"] == "payment")
    assert pay["paid"] == 2500 and "ACC-SINV-" in pay["detail"]


async def test_credit_report_carries_balance_forward(client):
    today = (await client.get("/reports/credit")).json()["date_to"]
    from datetime import date

    tomorrow = (date.fromisoformat(today) + timedelta(days=1)).isoformat()
    r = (await client.get("/reports/credit", params={"date_from": tomorrow, "customer": CUSTOMER})).json()
    row = r["customers"][0]
    assert (row["opening"], row["charged"], row["paid"], row["closing"]) == (1980, 0, 0, 1980)
    assert r["entries"] == []

    empty = (await client.get("/reports/sales", params={"date_from": tomorrow})).json()
    assert empty["totals"]["invoices"] == 0 and empty["by_day"] == []


async def test_report_range_validation(client):
    assert (await client.get("/reports/sales", params={"date_from": "2026-02-01", "date_to": "2026-01-01"})).status_code == 422
    assert (await client.get("/reports/sales", params={"date_from": "2024-01-01", "date_to": "2026-01-01"})).status_code == 422
    assert (await client.get("/reports/credit", params={"customer": "Nobody"})).status_code == 404
