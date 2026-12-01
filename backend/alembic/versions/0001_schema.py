"""Initial schema.

Revision ID: 0001_schema
Revises:
Create Date: 2026-11-27
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0001_schema"
down_revision = None
branch_labels = None
depends_on = None

MONEY = sa.Numeric(14, 2)
QTY = sa.Numeric(14, 3)
TS = sa.DateTime(timezone=True)


def _money(name: str) -> sa.Column:
    return sa.Column(name, MONEY, nullable=False, server_default="0")


def _qty(name: str) -> sa.Column:
    return sa.Column(name, QTY, nullable=False, server_default="0")


def _ts(name: str) -> sa.Column:
    return sa.Column(name, TS, nullable=False, server_default=sa.func.now())


def upgrade() -> None:
    op.create_table(
        "item_groups",
        sa.Column("name", sa.String(80), primary_key=True),
        sa.Column("sku_prefix", sa.String(8), nullable=False, server_default="HW"),
        sa.Column("sort_order", sa.Integer, nullable=False, server_default="0"),
    )

    op.create_table(
        "items",
        sa.Column("item_code", sa.String(40), primary_key=True),
        sa.Column("seq", sa.Integer, sa.Identity(), nullable=False, unique=True),
        sa.Column("barcode", sa.String(32), unique=True),
        sa.Column("item_name", sa.String(200), nullable=False),
        sa.Column(
            "item_group",
            sa.String(80),
            sa.ForeignKey("item_groups.name", onupdate="CASCADE"),
            nullable=False,
            index=True,
        ),
        sa.Column("brand", sa.String(80), nullable=False, server_default="Generic"),
        sa.Column("stock_uom", sa.String(20), nullable=False, server_default="Pc"),
        _money("standard_rate"),
        _money("valuation_rate"),
        _qty("actual_qty"),
        _qty("reorder_level"),
        sa.Column("bin_location", sa.String(40), nullable=False, server_default="Aisle A-01"),
        sa.Column("is_stock_item", sa.Boolean, nullable=False, server_default=sa.true()),
        sa.Column("description", sa.Text, nullable=False, server_default=""),
        sa.Column("erp_sync_status", sa.String(16), nullable=False, server_default="Queued"),
        _ts("created_at"),
        _ts("updated_at"),
    )
    op.create_index("ix_items_item_code_lower", "items", [sa.text("lower(item_code)")], unique=True)

    op.create_table(
        "customers",
        sa.Column("name", sa.String(140), primary_key=True),
        sa.Column("price_list", sa.String(80), nullable=False, server_default="Standard Selling"),
        sa.Column("terms", sa.String(20), nullable=False, server_default="COD"),
        sa.Column("is_default", sa.Boolean, nullable=False, server_default=sa.false()),
        sa.Column("sort_order", sa.Integer, nullable=False, server_default="0"),
    )

    op.create_table(
        "pos_profiles",
        sa.Column("name", sa.String(140), primary_key=True),
        sa.Column("warehouse", sa.String(140), nullable=False),
    )

    op.create_table(
        "settings",
        sa.Column("id", sa.Integer, primary_key=True, server_default="1"),
        sa.Column("mode", sa.String(8), nullable=False, server_default="demo"),
        sa.Column("site_url", sa.String(255), nullable=False, server_default=""),
        sa.Column("api_key", sa.String(255), nullable=False, server_default=""),
        sa.Column("api_secret_enc", sa.Text, nullable=False, server_default=""),
        sa.Column("company", sa.String(140), nullable=False),
        sa.Column("warehouse", sa.String(140), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False, server_default="PHP"),
        sa.Column("pos_profile", sa.String(140), nullable=False),
        sa.Column("pos_opening_entry", sa.String(80), nullable=False, server_default=""),
        sa.Column("vat_account", sa.String(140), nullable=False, server_default="Output VAT 12% - IG"),
        sa.Column("sync_paused", sa.Boolean, nullable=False, server_default=sa.false()),
        _ts("updated_at"),
        sa.CheckConstraint("id = 1", name="settings_singleton"),
    )

    op.create_table(
        "shifts",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("pos_profile", sa.String(140), nullable=False),
        _ts("opened_at"),
        sa.Column("closed_at", TS),
        sa.Column("status", sa.String(8), nullable=False, server_default="open"),
        _money("gross_total"),
        _money("net_total"),
        _money("vat_total"),
        sa.Column("invoice_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("by_mode", postgresql.JSONB, nullable=False, server_default=sa.text("'{}'::jsonb")),
    )
    # At most one open shift per POS profile.
    op.create_index(
        "ux_shifts_one_open_per_profile",
        "shifts",
        ["pos_profile"],
        unique=True,
        postgresql_where=sa.text("status = 'open'"),
    )

    op.execute("CREATE SEQUENCE invoice_number_seq START 1")

    op.create_table(
        "invoices",
        sa.Column("id", sa.String(40), primary_key=True),
        sa.Column("client_uuid", sa.Uuid, nullable=False, unique=True),
        sa.Column("posting_date", sa.Date, nullable=False),
        sa.Column("customer", sa.String(140), sa.ForeignKey("customers.name", onupdate="CASCADE"), nullable=False),
        sa.Column("price_list", sa.String(80), nullable=False),
        sa.Column("pos_profile", sa.String(140), nullable=False),
        sa.Column("warehouse", sa.String(140), nullable=False),
        sa.Column("currency", sa.String(3), nullable=False),
        sa.Column("ref_note", sa.Text, nullable=False, server_default=""),
        sa.Column("vat_mode", sa.String(12), nullable=False),
        sa.Column("discount_type", sa.String(4), nullable=False),
        _money("discount_val"),
        _money("line_sum"),
        _money("discount_amt"),
        _money("net_total"),
        _money("vat_amt"),
        _money("grand_total"),
        _money("tendered"),
        _money("change_due"),
        sa.Column("shift_id", sa.Integer, sa.ForeignKey("shifts.id"), index=True),
        sa.Column("erp_sync_status", sa.String(16), nullable=False, server_default="Queued"),
        sa.Column("erp_payload", postgresql.JSONB),
        _ts("created_at"),
    )

    op.create_table(
        "invoice_lines",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column(
            "invoice_id", sa.String(40), sa.ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False, index=True
        ),
        sa.Column("idx", sa.Integer, nullable=False),
        sa.Column("item_code", sa.String(40), sa.ForeignKey("items.item_code", onupdate="CASCADE"), nullable=False),
        sa.Column("item_name", sa.String(200), nullable=False),
        sa.Column("uom", sa.String(20), nullable=False),
        _qty("qty"),
        _money("rate"),
        _money("amount"),
    )

    op.create_table(
        "invoice_payments",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column(
            "invoice_id", sa.String(40), sa.ForeignKey("invoices.id", ondelete="CASCADE"), nullable=False, index=True
        ),
        sa.Column("idx", sa.Integer, nullable=False),
        sa.Column("mode_of_payment", sa.String(40), nullable=False),
        _money("amount"),
        sa.Column("reference_no", sa.String(80), nullable=False, server_default=""),
    )

    op.create_table(
        "held_orders",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("customer", sa.String(140), nullable=False),
        sa.Column("ref_note", sa.Text, nullable=False, server_default=""),
        sa.Column("cart", postgresql.JSONB, nullable=False),
        _money("grand_total"),
        _ts("created_at"),
    )

    op.create_table(
        "sync_jobs",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("doctype", sa.String(40), nullable=False),
        sa.Column("method", sa.String(6), nullable=False),
        sa.Column("ref_id", sa.String(80), nullable=False, index=True),
        sa.Column("label", sa.String(255), nullable=False, server_default=""),
        sa.Column("payload", postgresql.JSONB, nullable=False),
        sa.Column("status", sa.String(10), nullable=False, server_default="queued"),
        sa.Column("attempts", sa.Integer, nullable=False, server_default="0"),
        _ts("next_attempt_at"),
        sa.Column("last_error", sa.Text, nullable=False, server_default=""),
        sa.Column("erp_name", sa.String(140), nullable=False, server_default=""),
        sa.Column("synced_at", TS),
        _ts("created_at"),
        _ts("updated_at"),
    )
    op.create_index("ix_sync_jobs_status_next", "sync_jobs", ["status", "next_attempt_at"])

    op.create_table(
        "users",
        sa.Column("id", sa.Integer, primary_key=True),
        sa.Column("username", sa.String(60), nullable=False, unique=True),
        sa.Column("full_name", sa.String(140), nullable=False, server_default=""),
        sa.Column("password_hash", sa.String(255), nullable=False),
        sa.Column("role", sa.String(12), nullable=False, server_default="cashier"),
        sa.Column("is_active", sa.Boolean, nullable=False, server_default=sa.true()),
        _ts("created_at"),
    )


def downgrade() -> None:
    for table in (
        "users",
        "sync_jobs",
        "held_orders",
        "invoice_payments",
        "invoice_lines",
        "invoices",
        "shifts",
        "settings",
        "pos_profiles",
        "customers",
        "items",
        "item_groups",
    ):
        op.drop_table(table)
    op.execute("DROP SEQUENCE IF EXISTS invoice_number_seq")
