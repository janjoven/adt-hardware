"""ERPNext setup script against an in-memory stand-in for the Frappe REST API."""

import argparse
import json
from urllib.parse import parse_qs, unquote, urlparse

import httpx
import pytest
from sqlalchemy import select

pytestmark = [pytest.mark.db, pytest.mark.anyio]

NAME_FIELDS = ["uom_name", "item_group_name", "brand", "price_list_name", "mode_of_payment", "customer_name", "email"]


class FakeFrappe:
    def __init__(self):
        self.docs: dict[str, dict[str, dict]] = {}
        self.inserts: list[tuple[str, str]] = []
        self.updates: list[tuple[str, str]] = []
        self.put("Company", "Test Co", abbr="TC", default_currency="PHP", default_cash_account="Cash - TC",
                 write_off_account="Write Off - TC", cost_center="Main - TC")
        self.put("Account", "Duties and Taxes - TC", account_name="Duties and Taxes", is_group=1, company="Test Co")
        self.put("Account", "Bank Accounts - TC", account_name="Bank Accounts", is_group=1, company="Test Co")
        self.put("Selling Settings", "Selling Settings")
        self.put("Item Group", "All Item Groups", is_group=1)
        self.put("Customer Group", "Individual", is_group=0)
        self.put("Territory", "Philippines", is_group=0)
        self.put("UOM", "Kg", must_be_whole_number=1)
        self.put("Mode of Payment", "Cash", type="Cash", accounts=[])
        self.put("User", "Administrator")

    def put(self, doctype, name, **fields):
        self.docs.setdefault(doctype, {})[name] = {"name": name, **fields}

    def _name_for(self, doctype, doc):
        if doc.get("name"):
            return doc["name"]
        if doctype == "Account":
            return f"{doc['account_name']} - TC"
        if doctype == "Warehouse":
            return f"{doc['warehouse_name']} - TC"
        if doctype == "Custom Field":
            return f"{doc['dt']}-{doc['fieldname']}"
        return next(doc[f] for f in NAME_FIELDS if doc.get(f))

    def handler(self, req: httpx.Request) -> httpx.Response:
        path = unquote(req.url.path)
        if path == "/api/method/login":
            return httpx.Response(200, json={"message": "Logged In"})
        if path == "/api/method/frappe.auth.get_logged_user":
            auth = req.headers.get("Authorization", "")
            return httpx.Response(200, json={"message": "pos-api@erp.test.ph" if auth else "Administrator"})
        if path == "/api/method/frappe.core.doctype.user.user.generate_keys":
            user = json.loads(req.content)["user"]
            self.docs["User"][user]["api_key"] = "key123"
            return httpx.Response(200, json={"message": {"api_secret": "secret456"}})
        parts = path.removeprefix("/api/resource/").split("/", 1)
        doctype, name = parts[0], (parts[1] if len(parts) > 1 else None)
        table = self.docs.setdefault(doctype, {})
        if req.method == "GET" and name is not None:
            return httpx.Response(200, json={"data": table[name]}) if name in table else httpx.Response(404, json={})
        if req.method == "GET":
            q = parse_qs(urlparse(str(req.url)).query)
            filters = json.loads(q.get("filters", ["[]"])[0])
            rows = [d for d in table.values() if all(d.get(f) == v for f, _, v in filters)]
            return httpx.Response(200, json={"data": [{"name": d["name"]} for d in rows]})
        body = json.loads(req.content)
        if req.method == "POST":
            new = self._name_for(doctype, body)
            if new in table:
                return httpx.Response(409, json={"exc_type": "DuplicateEntryError"})
            table[new] = {**body, "name": new}
            self.inserts.append((doctype, new))
            return httpx.Response(200, json={"data": table[new]})
        if req.method == "PUT":
            table[name].update(body)
            self.updates.append((doctype, name))
            return httpx.Response(200, json={"data": table[name]})
        return httpx.Response(405)


def _args(**kw):
    base = dict(
        site_url="https://erp.test.ph", company="Test Co", admin_user="Administrator", admin_password="pw",
        admin_api_key=None, admin_api_secret=None, api_user=None, cash_account=None, bank_account=None,
        allow_negative_stock=False, rotate_keys=False, stay_demo=False,
    )
    return argparse.Namespace(**{**base, **kw})


async def test_bootstrap_creates_erpnext_records_and_connects_pos(migrated_db):
    from app.db import SessionLocal
    from app.erpnext.bootstrap import run
    from app.models import AppSettings, Customer, PosProfile

    async with SessionLocal() as s:
        cfg = await s.get(AppSettings, 1)
        saved = {k: getattr(cfg, k) for k in ("mode", "site_url", "api_key", "api_secret_enc", "company", "warehouse", "vat_account")}
        saved_wh = {p.name: p.warehouse for p in (await s.scalars(select(PosProfile))).all()}

    fake = FakeFrappe()
    try:
        await run(_args(), httpx.MockTransport(fake.handler))

        created = set(fake.inserts)
        for expected in [
            ("Custom Field", "Item-custom_item_category"),
            ("Custom Field", "Item-custom_bin_location"),
            ("UOM", "Pc"),
            ("Item Group", "Power Tools"),
            ("Brand", "Generic"),
            ("Price List", "Contractor Rate"),
            ("Warehouse", "Main WH - TC"),
            ("Warehouse", "Contractors Yard - TC"),
            ("Account", "Output VAT 12% - TC"),
            ("Account", "GCash Wallet - TC"),
            ("Mode of Payment", "GCash"),
            ("Customer", "Walk-in Customer"),
            ("POS Profile", "Main Hardware Counter"),
            ("User", "pos-api@erp.test.ph"),
        ]:
            assert expected in created, expected
        assert fake.docs["UOM"]["Kg"]["must_be_whole_number"] == 0
        assert fake.docs["Mode of Payment"]["Cash"]["accounts"] == [{"company": "Test Co", "default_account": "Cash - TC"}]
        profile = fake.docs["POS Profile"]["Main Hardware Counter"]
        assert profile["warehouse"] == "Main WH - TC" and profile["customer"] == "Walk-in Customer"
        assert [p["mode_of_payment"] for p in profile["payments"]] == ["Cash", "GCash", "Card", "Bank Transfer"]
        assert fake.docs["Selling Settings"]["Selling Settings"]["customer_group"] == "Individual"
        assert {r["role"] for r in fake.docs["User"]["pos-api@erp.test.ph"]["roles"]} >= {"Accounts User", "Item Manager"}

        async with SessionLocal() as s:
            cfg = await s.get(AppSettings, 1)
            assert (cfg.mode, cfg.site_url, cfg.api_key) == ("live", "https://erp.test.ph", "key123")
            assert (cfg.company, cfg.vat_account) == ("Test Co", "Output VAT 12% - TC")
            # The active profile's warehouse, renamed to the ERPNext company's abbreviation.
            assert cfg.warehouse == (await s.get(PosProfile, cfg.pos_profile)).warehouse
            assert cfg.warehouse in ("Main WH - TC", "Contractors Yard - TC")
            from app.services.crypto import decrypt

            assert decrypt(cfg.api_secret_enc) == "secret456"
            assert (await s.get(PosProfile, "Contractors Depot")).warehouse == "Contractors Yard - TC"
            assert (await s.get(Customer, "Walk-in Customer")).erp_name == "Walk-in Customer"

        # Second run changes nothing and keeps the stored key.
        fake.inserts.clear()
        fake.updates.clear()
        await run(_args(), httpx.MockTransport(fake.handler))
        assert fake.inserts == [] and fake.updates == []
    finally:
        async with SessionLocal() as s, s.begin():
            cfg = await s.get(AppSettings, 1)
            for k, v in saved.items():
                setattr(cfg, k, v)
            for name, wh in saved_wh.items():
                (await s.get(PosProfile, name)).warehouse = wh
