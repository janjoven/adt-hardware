from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import JsonNum

Role = Literal["cashier", "manager"]
CashAmount = Field(ge=0, le=100_000_000, max_digits=14, decimal_places=2)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    full_name: str
    role: Role
    is_active: bool


class UserCreate(BaseModel):
    username: str = Field(min_length=2, max_length=60, pattern=r"^[A-Za-z0-9._-]+$")
    full_name: str = Field(default="", max_length=140)
    password: str = Field(min_length=6, max_length=128)
    role: Role = "cashier"


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, max_length=140)
    password: str | None = Field(default=None, min_length=6, max_length=128)
    role: Role | None = None
    is_active: bool | None = None


class LoginIn(BaseModel):
    username: str = Field(min_length=1, max_length=60)
    password: str = Field(min_length=1, max_length=128)


class ShiftOut(BaseModel):
    id: int
    user_id: int | None
    cashier: str
    pos_profile: str
    status: Literal["open", "closed"]
    opened_at: datetime
    closed_at: datetime | None
    opening_cash: JsonNum
    invoice_count: int
    gross_total: JsonNum
    net_total: JsonNum
    vat_total: JsonNum
    # Sales by mode of payment (Charge to Account included) and money received on customer accounts.
    sales_by_mode: dict[str, float]
    account_payments_by_mode: dict[str, float]
    cash_sales: JsonNum
    cash_received_on_account: JsonNum
    # opening + cash sales + cash received on account
    expected_cash: JsonNum
    # Set once closed.
    closing_cash: JsonNum | None = None
    cash_difference: JsonNum | None = None
    closing_note: str = ""


class LoginOut(BaseModel):
    token: str
    user: UserOut
    shift: ShiftOut | None


class MeOut(BaseModel):
    user: UserOut
    shift: ShiftOut | None


class ShiftOpenIn(BaseModel):
    opening_cash: Decimal = CashAmount


class ShiftCloseIn(BaseModel):
    closing_cash: Decimal = CashAmount
    note: str = Field(default="", max_length=500)
