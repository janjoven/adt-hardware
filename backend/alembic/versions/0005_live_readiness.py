"""Go-live: cashier shifts with cash counts, cash sales as Sales Invoice, demo items removed.

- shifts: one open shift per cashier (was per POS profile), with opening / counted / expected cash.
- customer_payments.shift_id: cash received on account goes into the cashier's drawer.
- Cash sales now go to ERPNext as submitted Sales Invoices (is_pos). Unsent POS Invoice jobs are converted.
- The 16 demo SKUs seeded by 0002 are removed when nothing refers to them.

Revision ID: 0005_live_readiness
Revises: 0004_remove_demo_customers
Create Date: 2026-11-30
"""

import sqlalchemy as sa
from alembic import op

revision = "0005_live_readiness"
down_revision = "0004_remove_demo_customers"
branch_labels = None
depends_on = None

DEMO_ITEM_CODES = [f"HW-{g}-{n:03d}" for g, n in [
    ("PT", 1), ("PT", 2), ("PN", 3), ("PN", 4), ("LC", 5), ("LC", 6), ("LC", 7), ("PL", 8),
    ("PL", 9), ("EL", 10), ("EL", 11), ("EL", 12), ("FH", 13), ("FH", 14), ("FH", 15), ("LC", 16),
]]


def _money(name: str, nullable: bool = False) -> sa.Column:
    return sa.Column(name, sa.Numeric(14, 2), nullable=nullable, server_default=None if nullable else "0")


def upgrade() -> None:
    # --- shifts: per cashier, with cash counts ---
    op.drop_index("ux_shifts_one_open_per_profile", table_name="shifts")
    op.add_column("shifts", sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id"), index=True))
    op.add_column("shifts", _money("opening_cash"))
    op.add_column("shifts", _money("closing_cash", nullable=True))
    op.add_column("shifts", _money("expected_cash", nullable=True))
    op.add_column("shifts", _money("cash_difference", nullable=True))
    op.add_column("shifts", sa.Column("closing_note", sa.Text, nullable=False, server_default=""))
    op.create_index(
        "ux_shifts_one_open_per_user", "shifts", ["user_id"], unique=True, postgresql_where=sa.text("status = 'open'")
    )
    op.add_column("customer_payments", sa.Column("shift_id", sa.Integer, sa.ForeignKey("shifts.id"), index=True))

    # --- cash sales: POS Invoice -> submitted Sales Invoice ---
    op.alter_column("invoices", "erp_doctype", server_default="Sales Invoice")
    op.execute(
        """
        UPDATE sync_jobs
        SET doctype = 'Sales Invoice',
            payload = payload || '{"doctype": "Sales Invoice", "docstatus": 1, "disable_rounded_total": 1}'::jsonb
        WHERE doctype = 'POS Invoice' AND status <> 'synced'
        """
    )
    op.execute(
        """
        UPDATE invoices SET erp_doctype = 'Sales Invoice'
        WHERE erp_doctype = 'POS Invoice'
          AND NOT EXISTS (SELECT 1 FROM sync_jobs j WHERE j.ref_id = invoices.id AND j.status = 'synced')
        """
    )

    # --- demo catalog ---
    codes = ", ".join(f"'{c}'" for c in DEMO_ITEM_CODES)
    op.execute(
        f"""
        DELETE FROM sync_jobs j
        WHERE j.doctype = 'Item' AND j.ref_id IN ({codes})
          AND NOT EXISTS (SELECT 1 FROM invoice_lines l WHERE l.item_code = j.ref_id)
        """
    )
    op.execute(
        f"""
        DELETE FROM items i
        WHERE i.item_code IN ({codes})
          AND NOT EXISTS (SELECT 1 FROM invoice_lines l WHERE l.item_code = i.item_code)
        """
    )


def downgrade() -> None:
    # Demo items are not restored (the test suite inserts its own fixtures).
    op.alter_column("invoices", "erp_doctype", server_default="POS Invoice")
    op.drop_column("customer_payments", "shift_id")
    op.drop_index("ux_shifts_one_open_per_user", table_name="shifts")
    for col in ("closing_note", "cash_difference", "expected_cash", "closing_cash", "opening_cash", "user_id"):
        op.drop_column("shifts", col)
    # Fails if several cashiers have a shift open on the same profile; close them first.
    op.create_index(
        "ux_shifts_one_open_per_profile", "shifts", ["pos_profile"], unique=True, postgresql_where=sa.text("status = 'open'")
    )
