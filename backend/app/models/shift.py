from datetime import datetime
from decimal import Decimal

from sqlalchemy import DateTime, ForeignKey, Index, Integer, Numeric, String, Text, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models.types import CreatedAt, Money


class Shift(Base):
    """A cashier's drawer session: opened at login with a cash count, closed at logout with another."""

    __tablename__ = "shifts"
    __table_args__ = (
        Index(
            "ux_shifts_one_open_per_user",
            "user_id",
            unique=True,
            postgresql_where=text("status = 'open'"),
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    user_id: Mapped[int | None] = mapped_column(ForeignKey("users.id"), index=True)
    pos_profile: Mapped[str] = mapped_column(String(140), nullable=False)
    opened_at: Mapped[CreatedAt]
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(8), nullable=False, default="open")  # open | closed
    opening_cash: Mapped[Money]
    # Filled when the shift closes.
    closing_cash: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))
    expected_cash: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))
    cash_difference: Mapped[Decimal | None] = mapped_column(Numeric(14, 2))  # counted - expected
    closing_note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    gross_total: Mapped[Money]
    net_total: Mapped[Money]
    vat_total: Mapped[Money]
    invoice_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    by_mode: Mapped[dict] = mapped_column(JSONB, nullable=False, default=dict)
