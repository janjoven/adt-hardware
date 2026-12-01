from sqlalchemy import Boolean, ForeignKey, Identity, Index, Integer, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db import Base
from app.models.types import CreatedAt, Money, Qty, UpdatedAt


class ItemGroup(Base):
    __tablename__ = "item_groups"

    name: Mapped[str] = mapped_column(String(80), primary_key=True)
    sku_prefix: Mapped[str] = mapped_column(String(8), nullable=False, default="HW")
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)


class Item(Base):
    __tablename__ = "items"
    # Item codes are unique case-insensitively (legacy duplicate check lower-cased both sides).
    __table_args__ = (Index("ix_items_item_code_lower", text("lower(item_code)"), unique=True),)

    item_code: Mapped[str] = mapped_column(String(40), primary_key=True)
    # Insertion order; default catalog order is newest first, then seed order.
    seq: Mapped[int] = mapped_column(Integer, Identity(), nullable=False, unique=True)
    barcode: Mapped[str | None] = mapped_column(String(32), unique=True)
    item_name: Mapped[str] = mapped_column(String(200), nullable=False)
    item_group: Mapped[str] = mapped_column(ForeignKey("item_groups.name", onupdate="CASCADE"), nullable=False, index=True)
    brand: Mapped[str] = mapped_column(String(80), nullable=False, default="Generic")
    stock_uom: Mapped[str] = mapped_column(String(20), nullable=False, default="Pc")
    standard_rate: Mapped[Money]
    valuation_rate: Mapped[Money]
    actual_qty: Mapped[Qty]
    reorder_level: Mapped[Qty]
    bin_location: Mapped[str] = mapped_column(String(40), nullable=False, default="Aisle A-01")
    is_stock_item: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    description: Mapped[str] = mapped_column(Text, nullable=False, default="")
    # Synced | Queued | Failed
    erp_sync_status: Mapped[str] = mapped_column(String(16), nullable=False, default="Queued")
    created_at: Mapped[CreatedAt]
    updated_at: Mapped[UpdatedAt]
