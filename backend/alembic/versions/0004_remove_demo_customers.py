"""Remove the demo customers seeded from the legacy prototype; keep Walk-in Customer (cash-sale default).

Only rows nothing refers to are deleted, so a demo customer that was actually used for a sale stays.

Revision ID: 0004_remove_demo_customers
Revises: 0003_customer_credit
Create Date: 2026-11-29
"""

from alembic import op

revision = "0004_remove_demo_customers"
down_revision = "0003_customer_credit"
branch_labels = None
depends_on = None

# (name, price_list, terms, sort_order, customer_type, credit_limit) as left by 0002 + 0003.
DEMO = [
    ("BuildRight Contractors Inc.", "Contractor Rate", "NET 30", 1, "Company", 150000),
    ("Metro Builders Corp.", "Wholesale Selling", "NET 30", 2, "Company", 250000),
    ("Engr. Marco Villanueva", "Contractor Rate", "NET 15", 3, "Individual", 50000),
    ("Bicol Infra & Civil Works", "Institutional Rate", "NET 45", 4, "Company", 300000),
]


def _quote(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def upgrade() -> None:
    names = ", ".join(_quote(d[0]) for d in DEMO)
    op.execute(
        f"""
        DELETE FROM customers c
        WHERE c.name IN ({names})
          AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer = c.name)
          AND NOT EXISTS (SELECT 1 FROM customer_payments p WHERE p.customer = c.name)
          AND NOT EXISTS (SELECT 1 FROM held_orders h WHERE h.customer = c.name)
        """
    )


def downgrade() -> None:
    for name, price_list, terms, order, ctype, limit in DEMO:
        op.execute(
            "INSERT INTO customers (name, price_list, terms, is_default, sort_order, customer_type, credit_limit) "
            f"VALUES ({_quote(name)}, {_quote(price_list)}, {_quote(terms)}, false, {order}, {_quote(ctype)}, {limit}) "
            "ON CONFLICT (name) DO NOTHING"
        )
