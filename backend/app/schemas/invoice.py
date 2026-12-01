import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, Field


class CartLineIn(BaseModel):
    item_code: str = Field(min_length=1, max_length=40)
    qty: Decimal = Field(gt=0, max_digits=14, decimal_places=3)


class PaymentIn(BaseModel):
    mode: str = Field(min_length=1, max_length=40)
    amount: Decimal = Field(ge=0, max_digits=14, decimal_places=2)  # display currency
    reference: str = Field(default="", max_length=80)


class InvoiceCreate(BaseModel):
    client_uuid: uuid.UUID
    customer: str = Field(min_length=1, max_length=140)
    lines: list[CartLineIn] = Field(min_length=1, max_length=200)
    vat_mode: Literal["vat_inc", "vat_exc", "vat_exempt"] = "vat_inc"
    discount_type: Literal["pct", "amt"] = "pct"
    discount_val: Decimal = Field(default=Decimal("0"), ge=0, max_digits=14, decimal_places=2)
    ref_note: str = Field(default="", max_length=140)
    payments: list[PaymentIn] = Field(min_length=1, max_length=10)


class InvoiceLineOut(BaseModel):
    item_code: str
    item_name: str
    uom: str
    qty: float
    rate: float
    amount: float


class InvoicePaymentOut(BaseModel):
    mode_of_payment: str
    amount: float
    reference_no: str


class InvoiceOut(BaseModel):
    id: str
    erp_doctype: str
    posting_date: date
    due_date: date | None
    customer: str
    currency: str
    line_sum: float
    discount_amt: float
    net_total: float
    vat_amt: float
    grand_total: float
    tendered: float
    change_due: float
    credit_amount: float
    outstanding_amount: float
    erp_sync_status: str
    created_at: datetime
    lines: list[InvoiceLineOut]
    payments: list[InvoicePaymentOut]
    customer_balance: float | None = None
