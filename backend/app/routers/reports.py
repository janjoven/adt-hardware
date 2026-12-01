"""Daily / date-range reports: sales and customer credit history. Dates are business-local posting dates."""

from collections import defaultdict
from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.deps import get_app_settings
from app.models import AppSettings, Customer, CustomerPayment, Invoice, InvoiceLine, InvoicePayment, PaymentAllocation
from app.schemas.report import (
    CreditCustomerRow,
    CreditEntry,
    CreditReport,
    ItemTotal,
    ModeTotal,
    SalesDay,
    SalesInvoiceRow,
    SalesReport,
    SalesTotals,
)
from app.services.money import round2
from app.services.sales import business_today

router = APIRouter(prefix="/reports", tags=["reports"])
ZERO = Decimal("0")
MAX_DAYS = 366


def _range(date_from: date | None, date_to: date | None) -> tuple[date, date]:
    today = business_today()
    d_from, d_to = date_from or date_to or today, date_to or date_from or today
    if d_from > d_to:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "date_from is after date_to.")
    if (d_to - d_from).days >= MAX_DAYS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Pick a range of at most {MAX_DAYS} days.")
    return d_from, d_to


f = float


@router.get("/sales", response_model=SalesReport)
async def sales_report(
    date_from: date | None = None,
    date_to: date | None = None,
    session: AsyncSession = Depends(get_session),
    cfg: AppSettings = Depends(get_app_settings),
):
    d_from, d_to = _range(date_from, date_to)
    in_range = (Invoice.posting_date >= d_from, Invoice.posting_date <= d_to)

    invoices = (await session.scalars(select(Invoice).where(*in_range).order_by(Invoice.posting_date, Invoice.id))).all()

    modes = (
        await session.execute(
            select(InvoicePayment.mode_of_payment, func.sum(InvoicePayment.amount), func.count())
            .join(Invoice, Invoice.id == InvoicePayment.invoice_id)
            .where(*in_range)
            .group_by(InvoicePayment.mode_of_payment)
            .order_by(func.sum(InvoicePayment.amount).desc())
        )
    ).all()

    items = (
        await session.execute(
            select(
                InvoiceLine.item_code,
                func.max(InvoiceLine.item_name),
                func.max(InvoiceLine.uom),
                func.sum(InvoiceLine.qty),
                func.sum(InvoiceLine.amount),
            )
            .join(Invoice, Invoice.id == InvoiceLine.invoice_id)
            .where(*in_range)
            .group_by(InvoiceLine.item_code)
            .order_by(func.sum(InvoiceLine.amount).desc())
            .limit(15)
        )
    ).all()

    days: dict[date, dict] = defaultdict(lambda: {"invoices": 0, "gross": ZERO, "on_credit": ZERO})
    for inv in invoices:
        d = days[inv.posting_date]
        d["invoices"] += 1
        d["gross"] += inv.grand_total
        d["on_credit"] += inv.credit_amount

    gross = sum((i.grand_total for i in invoices), ZERO)
    on_credit = sum((i.credit_amount for i in invoices), ZERO)
    return SalesReport(
        date_from=d_from,
        date_to=d_to,
        currency=cfg.currency,
        totals=SalesTotals(
            invoices=len(invoices),
            gross=f(round2(gross)),
            net=f(round2(sum((i.net_total for i in invoices), ZERO))),
            vat=f(round2(sum((i.vat_amt for i in invoices), ZERO))),
            discount=f(round2(sum((i.discount_amt for i in invoices), ZERO))),
            collected=f(round2(gross - on_credit)),
            on_credit=f(round2(on_credit)),
        ),
        by_day=[
            SalesDay(
                day=day,
                invoices=v["invoices"],
                gross=f(round2(v["gross"])),
                collected=f(round2(v["gross"] - v["on_credit"])),
                on_credit=f(round2(v["on_credit"])),
            )
            for day, v in sorted(days.items())
        ],
        by_mode=[ModeTotal(mode=m, amount=f(round2(a)), count=c) for m, a, c in modes],
        top_items=[
            ItemTotal(item_code=code, item_name=name, uom=uom, qty=f(qty), amount=f(round2(amt)))
            for code, name, uom, qty, amt in items
        ],
        invoices=[
            SalesInvoiceRow(
                id=i.id,
                posting_date=i.posting_date,
                customer=i.customer,
                erp_doctype=i.erp_doctype,
                grand_total=f(i.grand_total),
                credit_amount=f(i.credit_amount),
                erp_sync_status=i.erp_sync_status,
            )
            for i in invoices
        ],
    )


@router.get("/credit", response_model=CreditReport)
async def credit_report(
    date_from: date | None = None,
    date_to: date | None = None,
    customer: str | None = Query(None, max_length=140),
    session: AsyncSession = Depends(get_session),
):
    """Per-customer credit movement: opening balance, charged, paid, closing balance, and every entry."""
    d_from, d_to = _range(date_from, date_to)
    inv_filter = [Invoice.credit_amount > 0]
    pay_filter = []
    if customer:
        if await session.get(Customer, customer) is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, f"Customer {customer!r} not found")
        inv_filter.append(Invoice.customer == customer)
        pay_filter.append(CustomerPayment.customer == customer)

    async def charged_by_customer(*where) -> dict[str, Decimal]:
        rows = await session.execute(
            select(Invoice.customer, func.sum(Invoice.credit_amount)).where(*inv_filter, *where).group_by(Invoice.customer)
        )
        return {c: a for c, a in rows.all()}

    async def paid_by_customer(*where) -> dict[str, Decimal]:
        rows = await session.execute(
            select(CustomerPayment.customer, func.sum(CustomerPayment.amount))
            .where(*pay_filter, *where)
            .group_by(CustomerPayment.customer)
        )
        return {c: a for c, a in rows.all()}

    # Balance before the range = everything charged before it minus everything paid before it.
    charged_before = await charged_by_customer(Invoice.posting_date < d_from)
    paid_before = await paid_by_customer(CustomerPayment.posting_date < d_from)
    charged_in = await charged_by_customer(Invoice.posting_date >= d_from, Invoice.posting_date <= d_to)
    paid_in = await paid_by_customer(CustomerPayment.posting_date >= d_from, CustomerPayment.posting_date <= d_to)

    names = sorted(set(charged_before) | set(paid_before) | set(charged_in) | set(paid_in))
    limits = dict(
        (await session.execute(select(Customer.name, Customer.credit_limit).where(Customer.name.in_(names)))).all()
    ) if names else {}

    rows: list[CreditCustomerRow] = []
    for name in names:
        opening = round2(charged_before.get(name, ZERO) - paid_before.get(name, ZERO))
        charged = round2(charged_in.get(name, ZERO))
        paid = round2(paid_in.get(name, ZERO))
        closing = round2(opening + charged - paid)
        if not (opening or charged or paid or closing):
            continue
        rows.append(
            CreditCustomerRow(
                customer=name,
                credit_limit=f(limits.get(name, ZERO)),
                opening=f(opening),
                charged=f(charged),
                paid=f(paid),
                closing=f(closing),
            )
        )
    rows.sort(key=lambda r: (-r.closing, r.customer))

    entries: list[CreditEntry] = []
    for inv in (
        await session.scalars(
            select(Invoice).where(*inv_filter, Invoice.posting_date >= d_from, Invoice.posting_date <= d_to)
        )
    ).all():
        entries.append(
            CreditEntry(
                posting_date=inv.posting_date,
                customer=inv.customer,
                kind="charge",
                ref=inv.id,
                detail=f"Sale {f(inv.grand_total):,.2f}; {f(inv.outstanding_amount):,.2f} still unpaid",
                charged=f(inv.credit_amount),
                paid=0,
                due_date=inv.due_date,
            )
        )
    pays = (
        await session.execute(
            select(CustomerPayment, func.string_agg(PaymentAllocation.invoice_id, ", "))
            .outerjoin(PaymentAllocation, PaymentAllocation.payment_id == CustomerPayment.id)
            .where(*pay_filter, CustomerPayment.posting_date >= d_from, CustomerPayment.posting_date <= d_to)
            .group_by(CustomerPayment.id)
        )
    ).all()
    for p, applied in pays:
        ref = f" #{p.reference_no}" if p.reference_no else ""
        entries.append(
            CreditEntry(
                posting_date=p.posting_date,
                customer=p.customer,
                kind="payment",
                ref=p.id,
                detail=f"{p.mode_of_payment}{ref} → {applied or '—'}",
                charged=0,
                paid=f(p.amount),
            )
        )
    entries.sort(key=lambda e: (e.posting_date, e.customer, e.kind, e.ref))

    def total(attr: str) -> float:
        return f(round2(sum((Decimal(str(getattr(r, attr))) for r in rows), ZERO)))

    return CreditReport(
        date_from=d_from,
        date_to=d_to,
        customer=customer,
        totals=CreditCustomerRow(
            customer="All",
            credit_limit=total("credit_limit"),
            opening=total("opening"),
            charged=total("charged"),
            paid=total("paid"),
            closing=total("closing"),
        ),
        customers=rows,
        entries=entries,
    )
