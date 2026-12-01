from datetime import date

from pydantic import BaseModel


class SalesTotals(BaseModel):
    invoices: int
    gross: float  # grand totals incl. VAT
    net: float  # net of VAT
    vat: float
    discount: float
    collected: float  # money received (all modes except Charge to Account)
    on_credit: float  # charged to customer accounts


class SalesDay(BaseModel):
    day: date
    invoices: int
    gross: float
    collected: float
    on_credit: float


class ModeTotal(BaseModel):
    mode: str
    amount: float
    count: int


class ItemTotal(BaseModel):
    item_code: str
    item_name: str
    uom: str
    qty: float
    amount: float


class SalesInvoiceRow(BaseModel):
    id: str
    posting_date: date
    customer: str
    erp_doctype: str
    grand_total: float
    credit_amount: float
    erp_sync_status: str


class SalesReport(BaseModel):
    date_from: date
    date_to: date
    currency: str
    totals: SalesTotals
    by_day: list[SalesDay]
    by_mode: list[ModeTotal]
    top_items: list[ItemTotal]
    invoices: list[SalesInvoiceRow]


class CreditCustomerRow(BaseModel):
    customer: str
    credit_limit: float
    opening: float  # owed at the start of date_from
    charged: float
    paid: float
    closing: float  # owed at the end of date_to


class CreditEntry(BaseModel):
    posting_date: date
    customer: str
    kind: str  # charge | payment
    ref: str  # invoice id or payment id
    detail: str
    charged: float
    paid: float
    due_date: date | None = None


class CreditReport(BaseModel):
    date_from: date
    date_to: date
    customer: str | None
    totals: CreditCustomerRow  # summed over customers; customer = "All"
    customers: list[CreditCustomerRow]
    entries: list[CreditEntry]
