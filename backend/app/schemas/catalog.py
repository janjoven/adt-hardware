from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.common import JsonNum

NonNegMoney = Annotated[Decimal, Field(ge=0, max_digits=14, decimal_places=2)]
NonNegQty = Annotated[Decimal, Field(ge=0, max_digits=14, decimal_places=3)]

ItemSort = Literal["default", "name_asc", "price_asc", "price_desc", "stock_asc"]


class ItemGroupOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    name: str
    sku_prefix: str


class ItemOut(BaseModel):
    """Rates are in base currency (PHP); the client converts for display."""

    model_config = ConfigDict(from_attributes=True)

    item_code: str
    barcode: str | None
    item_name: str
    item_group: str
    brand: str
    stock_uom: str
    standard_rate: JsonNum
    valuation_rate: JsonNum
    actual_qty: JsonNum
    reorder_level: JsonNum
    bin_location: str
    is_stock_item: bool
    description: str
    erp_sync_status: str
    updated_at: datetime


class ItemCreate(BaseModel):
    item_code: str = Field(min_length=1, max_length=40)
    item_name: str = Field(min_length=1, max_length=200)
    item_group: str
    brand: str = Field(default="Generic", max_length=80)
    stock_uom: str = Field(default="Pc", min_length=1, max_length=20)
    standard_rate: NonNegMoney
    valuation_rate: NonNegMoney = Decimal("0")
    opening_stock: NonNegQty = Decimal("0")
    reorder_level: NonNegQty = Decimal("10")
    bin_location: str = Field(default="Aisle A-05", max_length=40)
    is_stock_item: bool = True
    description: str = ""
    barcode: str | None = Field(default=None, max_length=32)

    @field_validator("item_code")
    @classmethod
    def _upper_code(cls, v: str) -> str:
        return v.strip().upper()

    @field_validator("item_name", "brand", "bin_location", "description", "stock_uom")
    @classmethod
    def _strip(cls, v: str) -> str:
        return v.strip()

    @field_validator("barcode")
    @classmethod
    def _blank_barcode(cls, v: str | None) -> str | None:
        v = (v or "").strip()
        return v or None


class ItemUpdate(BaseModel):
    """Fields editable from the item detail modal (plus a few extras for back-office use)."""

    item_name: str | None = Field(default=None, min_length=1, max_length=200)
    item_group: str | None = None
    brand: str | None = Field(default=None, max_length=80)
    stock_uom: str | None = Field(default=None, min_length=1, max_length=20)
    standard_rate: NonNegMoney | None = None
    valuation_rate: NonNegMoney | None = None
    actual_qty: NonNegQty | None = None
    reorder_level: NonNegQty | None = None
    bin_location: str | None = Field(default=None, max_length=40)
    description: str | None = None
    barcode: str | None = Field(default=None, max_length=32)


class NextSkuOut(BaseModel):
    item_code: str


class BarcodeOut(BaseModel):
    barcode: str
