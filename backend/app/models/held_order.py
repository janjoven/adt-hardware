from sqlalchemy import Integer, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models.types import CreatedAt, Money


class HeldOrder(Base):
    __tablename__ = "held_orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    customer: Mapped[str] = mapped_column(String(140), nullable=False)
    ref_note: Mapped[str] = mapped_column(Text, nullable=False, default="")
    # Snapshot of the cart: lines, vat_mode, discount settings.
    cart: Mapped[dict] = mapped_column(JSONB, nullable=False)
    grand_total: Mapped[Money]
    created_at: Mapped[CreatedAt]
