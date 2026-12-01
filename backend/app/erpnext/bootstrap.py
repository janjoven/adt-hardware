"""One-time ERPNext setup: create everything the POS sends to, then connect the POS to it.

Run inside the api container, with an ERPNext administrator login:

  docker compose exec api python -m app.erpnext.bootstrap \\
      --site-url https://erp.example.com --company "Your Company Name"

(prompts for the Administrator password; or pass --admin-api-key/--admin-api-secret)

Safe to run again: existing records are kept and only missing pieces are added. It creates:
custom Item fields, UOMs, item groups, brand, selling price lists, warehouses, the output VAT
account, deposit accounts + Modes of Payment, Selling Settings defaults, Walk-in Customer, the
POS Profiles, and an API user with its keys. Last, it stores the URL, keys, company, warehouse
and VAT account in the POS settings and switches the POS to live mode.
"""

import argparse
import asyncio
import getpass
import os
import re
import sys
from urllib.parse import urlparse

from sqlalchemy import select, update

from app.db import SessionLocal
from app.erpnext.client import ErpClient, ErpCredentials, ErpError
from app.erpnext.mappers import ITEM_CATEGORY, ITEM_CATEGORY_FIELD
from app.models import AppSettings, Customer, ItemGroup, PosProfile
from app.services.crypto import encrypt

UOMS = ["Pc", "Bag", "Sheet", "Gal", "Meter", "Kg", "Box", "Roll", "Set"]
DECIMAL_UOMS = {"Meter", "Kg"}  # sold by length / weight
PRICE_LISTS = ["Standard Selling", "Contractor Rate", "Wholesale Selling", "Institutional Rate"]
API_ROLES = ["Sales User", "Sales Manager", "Accounts User", "Stock User", "Item Manager"]
VAT_ACCOUNT_NAME = "Output VAT 12%"
# Mode of Payment -> (type, deposit ledger created under "Bank Accounts" when no --bank-account is given)
MODES = {
    "Cash": ("Cash", None),
    "GCash": ("Bank", "GCash Wallet"),
    "Card": ("Bank", "Card Settlement"),
    "Bank Transfer": ("Bank", "Bank Transfer Receipts"),
}


def say(status: str, what: str) -> None:
    print(f"  [{status:^7}] {what}")


class Setup:
    def __init__(self, erp: ErpClient, company: str):
        self.erp = erp
        self.company = company
        self.co: dict = {}
        self.abbr = ""

    async def ensure(self, doctype: str, name: str, doc: dict) -> str:
        if await self.erp.exists(doctype, name):
            say("ok", f"{doctype} {name}")
            return name
        created = await self.erp.insert(doctype, {"doctype": doctype, **doc})
        say("created", f"{doctype} {created.get('name', name)}")
        return created.get("name", name)

    async def find_account(self, account_name: str, is_group: int = 0) -> str | None:
        rows = await self.erp.get_list(
            "Account",
            [["company", "=", self.company], ["account_name", "=", account_name], ["is_group", "=", is_group]],
            limit=1,
        )
        return rows[0]["name"] if rows else None

    async def ensure_account(self, account_name: str, parent: str, account_type: str, **extra) -> str:
        found = await self.find_account(account_name)
        if found:
            say("ok", f"Account {found}")
            return found
        doc = await self.erp.insert(
            "Account",
            {
                "doctype": "Account",
                "account_name": account_name,
                "parent_account": parent,
                "company": self.company,
                "account_type": account_type,
                "is_group": 0,
                **extra,
            },
        )
        say("created", f"Account {doc['name']}")
        return doc["name"]

    async def first_leaf(self, doctype: str, preferred: list[str]) -> str:
        for name in preferred:
            if await self.erp.exists(doctype, name):
                return name
        rows = await self.erp.get_list(doctype, [["is_group", "=", 0]], limit=1)
        if not rows:
            sys.exit(f"ERPNext has no {doctype} to use; create one first.")
        return rows[0]["name"]

    # ---------------------------------------------------------------- steps

    async def company_info(self) -> None:
        try:
            self.co = await self.erp.get_doc("Company", self.company)
        except ErpError as e:
            names = [r["name"] for r in await self.erp.get_list("Company")]
            sys.exit(f"Company {self.company!r} not found ({e}). Companies in ERPNext: {', '.join(names) or 'none'}")
        self.abbr = self.co["abbr"]
        print(f"Company {self.company} (abbr {self.abbr}, currency {self.co['default_currency']})")

    async def custom_fields(self) -> None:
        print("Item custom fields")
        await self.ensure(
            "Custom Field",
            f"Item-{ITEM_CATEGORY_FIELD}",
            {
                "dt": "Item",
                "fieldname": ITEM_CATEGORY_FIELD,
                "label": "Item Category",
                "fieldtype": "Select",
                "options": f"\n{ITEM_CATEGORY}\nOther",
                "insert_after": "item_group",
            },
        )
        await self.ensure(
            "Custom Field",
            "Item-custom_bin_location",
            {"dt": "Item", "fieldname": "custom_bin_location", "label": "Bin Location", "fieldtype": "Data", "insert_after": ITEM_CATEGORY_FIELD},
        )

    async def stock_masters(self, item_groups: list[str]) -> None:
        print("UOMs, item groups, brand")
        for uom in UOMS:
            whole = 0 if uom in DECIMAL_UOMS else 1
            if await self.erp.exists("UOM", uom):
                doc = await self.erp.get_doc("UOM", uom)
                if uom in DECIMAL_UOMS and doc.get("must_be_whole_number"):
                    await self.erp.update("UOM", uom, {"must_be_whole_number": 0})
                    say("updated", f"UOM {uom}: decimals allowed")
                else:
                    say("ok", f"UOM {uom}")
            else:
                await self.ensure("UOM", uom, {"uom_name": uom, "must_be_whole_number": whole})
        root = await self.first_leaf_group("Item Group", "All Item Groups")
        for g in item_groups:
            await self.ensure("Item Group", g, {"item_group_name": g, "parent_item_group": root, "is_group": 0})
        await self.ensure("Brand", "Generic", {"brand": "Generic"})

    async def first_leaf_group(self, doctype: str, preferred: str) -> str:
        if await self.erp.exists(doctype, preferred):
            return preferred
        rows = await self.erp.get_list(doctype, [["is_group", "=", 1]], limit=1)
        return rows[0]["name"] if rows else preferred

    async def price_lists(self, extra: list[str]) -> None:
        print("Selling price lists")
        for pl in dict.fromkeys(PRICE_LISTS + extra):
            await self.ensure(
                "Price List", pl, {"price_list_name": pl, "selling": 1, "currency": self.co["default_currency"], "enabled": 1}
            )

    async def warehouses(self, local_names: list[str]) -> dict[str, str]:
        """Returns local warehouse name -> ERPNext warehouse name."""
        print("Warehouses")
        mapping = {}
        for local in local_names:
            base = re.sub(r"\s+-\s+[^-]+$", "", local).strip() or local
            erp_name = f"{base} - {self.abbr}"
            await self.ensure("Warehouse", erp_name, {"warehouse_name": base, "company": self.company, "is_group": 0})
            mapping[local] = erp_name
        return mapping

    async def accounts(self, bank_account: str | None, cash_account: str | None) -> tuple[str, dict[str, str]]:
        """Returns (VAT account, mode of payment -> deposit account)."""
        print("Accounts")
        tax_parent = await self.find_account("Duties and Taxes", is_group=1) or await self.find_account(
            "Current Liabilities", is_group=1
        )
        if not tax_parent:
            sys.exit("No 'Duties and Taxes' or 'Current Liabilities' group account found for the company.")
        vat = await self.ensure_account(VAT_ACCOUNT_NAME, tax_parent, "Tax", tax_rate=12)

        cash = cash_account or self.co.get("default_cash_account") or await self.find_account("Cash")
        if not cash:
            sys.exit("The company has no cash account. Pass --cash-account '<Account name>'.")
        say("ok", f"Cash account {cash}")

        deposits = {"Cash": cash}
        bank_parent = None
        for mode, (_, ledger) in MODES.items():
            if ledger is None:
                continue
            if bank_account:
                deposits[mode] = bank_account
                continue
            if bank_parent is None:
                bank_parent = await self.find_account("Bank Accounts", is_group=1)
                if not bank_parent:
                    sys.exit("No 'Bank Accounts' group account found. Pass --bank-account '<Account name>'.")
            deposits[mode] = await self.ensure_account(ledger, bank_parent, "Bank")
        return vat, deposits

    async def modes_of_payment(self, deposits: dict[str, str]) -> None:
        print("Modes of payment")
        for mode, (kind, _) in MODES.items():
            row = {"company": self.company, "default_account": deposits[mode]}
            if not await self.erp.exists("Mode of Payment", mode):
                await self.ensure("Mode of Payment", mode, {"mode_of_payment": mode, "type": kind, "enabled": 1, "accounts": [row]})
                continue
            doc = await self.erp.get_doc("Mode of Payment", mode)
            rows = doc.get("accounts") or []
            if any(r.get("company") == self.company and r.get("default_account") for r in rows):
                say("ok", f"Mode of Payment {mode}")
                continue
            rows = [r for r in rows if r.get("company") != self.company] + [row]
            await self.erp.update("Mode of Payment", mode, {"enabled": 1, "accounts": rows})
            say("updated", f"Mode of Payment {mode} -> {deposits[mode]}")

    async def selling_defaults(self) -> tuple[str, str]:
        print("Selling Settings")
        ss = await self.erp.get_doc("Selling Settings", "Selling Settings")
        group = ss.get("customer_group") or await self.first_leaf("Customer Group", ["Individual", "Commercial"])
        territory = ss.get("territory") or await self.first_leaf("Territory", ["Philippines", "All Territories"])
        if not (ss.get("customer_group") and ss.get("territory")):
            await self.erp.update("Selling Settings", "Selling Settings", {"customer_group": group, "territory": territory})
            say("updated", f"default customer group {group}, territory {territory}")
        else:
            say("ok", f"default customer group {group}, territory {territory}")
        return group, territory

    async def walk_in_customer(self, name: str, group: str, territory: str) -> str:
        print("Walk-in customer")
        rows = await self.erp.get_list("Customer", [["customer_name", "=", name]], limit=1)
        if rows:
            say("ok", f"Customer {rows[0]['name']}")
            return rows[0]["name"]
        doc = await self.erp.insert(
            "Customer",
            {
                "doctype": "Customer",
                "customer_name": name,
                "customer_type": "Individual",
                "customer_group": group,
                "territory": territory,
                "default_price_list": "Standard Selling",
            },
        )
        say("created", f"Customer {doc['name']}")
        return doc["name"]

    async def pos_profiles(self, profiles: list[tuple[str, str]], customer: str, cash_account: str) -> None:
        print("POS profiles")
        payments = [{"mode_of_payment": m, "default": 1 if m == "Cash" else 0} for m in MODES]
        write_off = self.co.get("write_off_account") or self.co.get("round_off_account")
        cost_center = self.co.get("cost_center") or self.co.get("round_off_cost_center")
        if not (write_off and cost_center):
            sys.exit("Set the company's Write Off (or Round Off) Account and default Cost Center in ERPNext first.")
        for name, warehouse in profiles:
            if await self.erp.exists("POS Profile", name):
                doc = await self.erp.get_doc("POS Profile", name)
                have = {p.get("mode_of_payment") for p in doc.get("payments") or []}
                missing = [p for p in payments if p["mode_of_payment"] not in have]
                if missing:
                    for p in missing:
                        p["default"] = 0 if have else p["default"]
                    await self.erp.update("POS Profile", name, {"payments": (doc.get("payments") or []) + missing})
                    say("updated", f"POS Profile {name}: added {', '.join(p['mode_of_payment'] for p in missing)}")
                else:
                    say("ok", f"POS Profile {name}")
                continue
            await self.ensure(
                "POS Profile",
                name,
                {
                    "name": name,
                    "__newname": name,
                    "company": self.company,
                    "warehouse": warehouse,
                    "currency": self.co["default_currency"],
                    "selling_price_list": "Standard Selling",
                    "customer": customer,
                    "update_stock": 1,
                    "write_off_account": write_off,
                    "write_off_cost_center": cost_center,
                    "cost_center": cost_center,
                    "account_for_change_amount": cash_account,
                    "payments": payments,
                },
            )

    async def stock_settings(self, allow_negative: bool) -> None:
        if not allow_negative:
            return
        await self.erp.update("Stock Settings", "Stock Settings", {"allow_negative_stock": 1})
        say("updated", "Stock Settings: allow negative stock")

    async def api_user(self, email: str, keep_key: str) -> tuple[str, str | None]:
        """Returns (api_key, api_secret or None when the existing key is kept)."""
        print("API user")
        if not await self.erp.exists("User", email):
            await self.ensure(
                "User",
                email,
                {
                    "email": email,
                    "first_name": "POS Integration",
                    "user_type": "System User",
                    "send_welcome_email": 0,
                    "enabled": 1,
                    "roles": [{"role": r} for r in API_ROLES],
                },
            )
        else:
            doc = await self.erp.get_doc("User", email)
            have = {r.get("role") for r in doc.get("roles") or []}
            missing = [r for r in API_ROLES if r not in have]
            if missing or not doc.get("enabled"):
                await self.erp.update("User", email, {"enabled": 1, "roles": (doc.get("roles") or []) + [{"role": r} for r in missing]})
                say("updated", f"User {email}: roles {', '.join(missing) or 'ok'}, enabled")
            else:
                say("ok", f"User {email}")
            if keep_key and doc.get("api_key") == keep_key:
                say("ok", "API key already stored in the POS; keeping it (use --rotate-keys for new ones)")
                return keep_key, None
        res = await self.erp.post_method("frappe.core.doctype.user.user.generate_keys", user=email)
        secret = res.get("api_secret") if isinstance(res, dict) else None
        key = (res.get("api_key") if isinstance(res, dict) else None) or (await self.erp.get_doc("User", email)).get("api_key")
        if not (key and secret):
            sys.exit("ERPNext did not return API keys for the user.")
        say("created", f"API key …{key[-4:]}")
        return key, secret


async def run(a: argparse.Namespace, transport=None) -> None:
    """`transport` lets tests stand in for ERPNext."""
    site_url = a.site_url.rstrip("/")
    async with SessionLocal() as s:
        cfg = await s.get(AppSettings, 1)
        groups = [g.name for g in (await s.scalars(select(ItemGroup).order_by(ItemGroup.sort_order))).all()]
        profiles = [(p.name, p.warehouse) for p in (await s.scalars(select(PosProfile).order_by(PosProfile.name))).all()]
        price_lists = list((await s.scalars(select(Customer.price_list).distinct())).all())
        walk_in = await s.scalar(select(Customer).where(Customer.is_default.is_(True)))
        stored_key = cfg.api_key if (cfg.site_url.rstrip("/") == site_url and cfg.api_secret_enc and not a.rotate_keys) else ""

    if a.admin_api_key:
        creds = ErpCredentials(site_url, a.admin_api_key, a.admin_api_secret or "")
    else:
        creds = ErpCredentials(site_url, "", "")
    async with ErpClient(creds, transport) as erp:
        if not a.admin_api_key:
            password = a.admin_password or os.environ.get("ERP_ADMIN_PASSWORD") or getpass.getpass(f"ERPNext password for {a.admin_user}: ")
            await erp.login(a.admin_user, password)
        print(f"Connected to {site_url} as {await erp.logged_user()}")

        st = Setup(erp, a.company)
        await st.company_info()
        await st.custom_fields()
        await st.stock_masters(groups)
        await st.price_lists(price_lists)
        wh_map = await st.warehouses([w for _, w in profiles] + [cfg.warehouse])
        vat, deposits = await st.accounts(a.bank_account, a.cash_account)
        await st.modes_of_payment(deposits)
        group, territory = await st.selling_defaults()
        walk_in_erp = await st.walk_in_customer(walk_in.name if walk_in else "Walk-in Customer", group, territory)
        await st.pos_profiles([(n, wh_map[w]) for n, w in profiles], walk_in_erp, deposits["Cash"])
        await st.stock_settings(a.allow_negative_stock)
        host = urlparse(site_url).hostname or ""
        api_user = a.api_user or f"pos-api@{host if re.search('[a-z]', host) and '.' in host else 'pos.local'}"
        key, secret = await st.api_user(api_user, stored_key)

    # Check the new token before saving it.
    async with ErpClient(ErpCredentials(site_url, key, secret or ""), transport) as erp:
        if secret:
            print(f"Token login OK as {await erp.logged_user()}")

    async with SessionLocal() as s, s.begin():
        cfg = await s.get(AppSettings, 1)
        for local, erp_name in wh_map.items():
            await s.execute(update(PosProfile).where(PosProfile.warehouse == local).values(warehouse=erp_name))
        cfg.warehouse = wh_map.get(cfg.warehouse, cfg.warehouse)
        cfg.company = a.company
        cfg.vat_account = vat
        cfg.site_url = site_url
        cfg.api_key = key
        if secret:
            cfg.api_secret_enc = encrypt(secret)
        if walk_in:
            await s.execute(update(Customer).where(Customer.name == walk_in.name).values(erp_name=walk_in_erp, erp_sync_status="Synced"))
        if not a.stay_demo:
            cfg.mode = "live"
    print(f"\nPOS connected: company {a.company}, warehouse {cfg.warehouse}, VAT {vat}, mode {'demo' if a.stay_demo else 'live'}.")
    print("Next: create the first manager login with  python -m app.cli create-user <name> --role manager")


def main() -> None:
    p = argparse.ArgumentParser(prog="python -m app.erpnext.bootstrap", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--site-url", required=True, help="ERPNext URL as reached from this server, e.g. https://erp.example.com")
    p.add_argument("--company", required=True, help="exact ERPNext Company name")
    p.add_argument("--admin-user", default="Administrator")
    p.add_argument("--admin-password", help="omit to be prompted (or set ERP_ADMIN_PASSWORD)")
    p.add_argument("--admin-api-key", help="use an admin API key instead of a password")
    p.add_argument("--admin-api-secret")
    p.add_argument("--api-user", help="email of the integration user to create (default pos-api@<site host>)")
    p.add_argument("--cash-account", help="ERPNext account for Cash (default: the company's default cash account)")
    p.add_argument("--bank-account", help="one ERPNext bank account for GCash/Card/Bank Transfer instead of creating ledgers")
    p.add_argument("--allow-negative-stock", action="store_true", help="let sales post even if ERPNext stock is short")
    p.add_argument("--rotate-keys", action="store_true", help="generate new API keys even if the POS already has some")
    p.add_argument("--stay-demo", action="store_true", help="set everything up but keep the POS in demo mode")
    try:
        asyncio.run(run(p.parse_args()))
    except ErpError as e:
        sys.exit(f"ERPNext error: {e}")


if __name__ == "__main__":
    main()
