import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Terms = Literal["COD", "NET 7", "NET 15", "NET 30", "NET 45", "NET 60"]
CustomerType = Literal["Company", "Individual"]


class CustomerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    name: str
    price_list: str
    terms: str
    is_default: bool
    customer_type: str
    phone: str
    email: str
    address: str
    credit_limit: float
    balance: float = 0  # unpaid charge-to-account amount
    available_credit: float = 0
    erp_sync_status: str


class CustomerCreate(BaseModel):
    name: str = Field(min_length=2, max_length=140)
    customer_type: CustomerType = "Company"
    price_list: str = Field(default="Standard Selling", min_length=1, max_length=80)
    terms: Terms = "COD"
    phone: str = Field(default="", max_length=40)
    email: str = Field(default="", max_length=140)
    address: str = Field(default="", max_length=500)
    credit_limit: Decimal = Field(default=Decimal("0"), ge=0, max_digits=14, decimal_places=2)


class CustomerUpdate(BaseModel):
    customer_type: CustomerType | None = None
    price_list: str | None = Field(default=None, min_length=1, max_length=80)
    terms: Terms | None = None
    phone: str | None = Field(default=None, max_length=40)
    email: str | None = Field(default=None, max_length=140)
    address: str | None = Field(default=None, max_length=500)
    credit_limit: Decimal | None = Field(default=None, ge=0, max_digits=14, decimal_places=2)


class OpenInvoiceOut(BaseModel):
    id: str
    posting_date: date
    due_date: date | None
    grand_total: float
    credit_amount: float
    outstanding_amount: float
    overdue: bool


class AllocationOut(BaseModel):
    invoice_id: str
    amount: float


class PaymentOut(BaseModel):
    id: str
    customer: str
    posting_date: date
    mode_of_payment: str
    amount: float
    reference_no: str
    erp_sync_status: str
    created_at: datetime
    allocations: list[AllocationOut]


class AccountOut(BaseModel):
    customer: CustomerOut
    open_invoices: list[OpenInvoiceOut]
    payments: list[PaymentOut]


class PaymentCreate(BaseModel):
    client_uuid: uuid.UUID
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    mode_of_payment: str = Field(min_length=1, max_length=40)
    reference_no: str = Field(default="", max_length=80)


class PaymentReceipt(BaseModel):
    payment: PaymentOut
    balance: float
    available_credit: float


class PosProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    name: str
    warehouse: str
