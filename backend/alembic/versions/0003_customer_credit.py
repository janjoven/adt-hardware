"""Customer credit accounts: contact details + credit limit, invoice credit/outstanding,
customer payments allocated to credit invoices.

Revision ID: 0003_customer_credit
Revises: 0002_seed
Create Date: 2026-11-29
"""

import sqlalchemy as sa
from alembic import op

revision = "0003_customer_credit"
down_revision = "0002_seed"
branch_labels = None
depends_on = None


def _money(name: str) -> sa.Column:
    return sa.Column(name, sa.Numeric(14, 2), nullable=False, server_default="0")


def _ts(name: str) -> sa.Column:
    return sa.Column(name, sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now())


# Demo credit limits for the seeded account customers (Walk-in stays cash only).
SEED_LIMITS = {
    "BuildRight Contractors Inc.": 150000,
    "Metro Builders Corp.": 250000,
    "Engr. Marco Villanueva": 50000,
    "Bicol Infra & Civil Works": 300000,
}


def upgrade() -> None:
    op.add_column("customers", sa.Column("customer_type", sa.String(12), nullable=False, server_default="Company"))
    op.add_column("customers", sa.Column("phone", sa.String(40), nullable=False, server_default=""))
    op.add_column("customers", sa.Column("email", sa.String(140), nullable=False, server_default=""))
    op.add_column("customers", sa.Column("address", sa.Text, nullable=False, server_default=""))
    op.add_column("customers", _money("credit_limit"))
    op.add_column("customers", sa.Column("erp_name", sa.String(140), nullable=False, server_default=""))
    # Seeded customers already exist in ERPNext.
    op.add_column("customers", sa.Column("erp_sync_status", sa.String(16), nullable=False, server_default="Synced"))
    op.add_column("customers", _ts("created_at"))
    op.create_index("ux_customers_name_lower", "customers", [sa.text("lower(name)")], unique=True)

    op.add_column("invoices", _money("credit_amount"))
    op.add_column("invoices", _money("outstanding_amount"))
    op.add_column("invoices", sa.Column("due_date", sa.Date))
    op.add_column("invoices", sa.Column("erp_doctype", sa.String(20), nullable=False, server_default="POS Invoice"))
    op.create_index("ix_invoices_customer", "invoices", ["customer"])

    op.execute("CREATE SEQUENCE customer_payment_seq START 1")
    op.create_table(
        "customer_payments",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("client_uuid", sa.Uuid, nullable=False, unique=True),
        sa.Column(
            "customer", sa.String(140), sa.ForeignKey("customers.name", onupdate="CASCADE"), nullable=False, index=True
        ),
        sa.Column("posting_date", sa.Date, nullable=False),
        sa.Column("mode_of_payment", sa.String(40), nullable=False),
        _money("amount"),
        sa.Column("reference_no", sa.String(80), nullable=False, server_default=""),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("erp_sync_status", sa.String(16), nullable=False, server_default="Queued"),
        _ts("created_at"),
    )
    op.create_table(
        "customer_payment_allocations",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column(
            "payment_id",
            sa.String(40),
            sa.ForeignKey("customer_payments.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("invoice_id", sa.String(40), sa.ForeignKey("invoices.id"), nullable=False, index=True),
        _money("amount"),
    )

    customers = sa.table("customers", sa.column("name", sa.String), sa.column("credit_limit", sa.Numeric))
    for name, limit in SEED_LIMITS.items():
        op.execute(customers.update().where(customers.c.name == name).values(credit_limit=limit))
    op.execute("UPDATE customers SET customer_type = 'Individual' WHERE name IN ('Walk-in Customer', 'Engr. Marco Villanueva')")


def downgrade() -> None:
    op.drop_table("customer_payment_allocations")
    op.drop_table("customer_payments")
    op.execute("DROP SEQUENCE IF EXISTS customer_payment_seq")
    op.drop_index("ix_invoices_customer", table_name="invoices")
    for col in ("erp_doctype", "due_date", "outstanding_amount", "credit_amount"):
        op.drop_column("invoices", col)
    op.drop_index("ux_customers_name_lower", table_name="customers")
    for col in ("created_at", "erp_sync_status", "erp_name", "credit_limit", "address", "email", "phone", "customer_type"):
        op.drop_column("customers", col)
