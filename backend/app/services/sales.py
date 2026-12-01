"""Checkout (POS / credit invoices) and customer credit payments.

All money is recomputed here from DB prices; the client only sends item codes, quantities and
how the customer paid. Rows are locked in a fixed order (customer, then items by code, then
invoices by date) so concurrent checkouts can't oversell stock or overspend a credit limit.
"""

import re
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.config import settings
from app.erpnext.mappers import CREDIT_MODE, build_invoice_doc, build_payment_entry_doc, erp_ref
from app.models import (
    AppSettings,
    Customer,
    CustomerPayment,
    Invoice,
    InvoiceLine,
    InvoicePayment,
    Item,
    PaymentAllocation,
    Shift,
    SyncJob,
)
from app.schemas.customer import PaymentCreate
from app.schemas.invoice import InvoiceCreate
from app.services.money import round2, to_display_rate
from app.services.sync_queue import enqueue
from app.services.totals import calculate_totals

ZERO = Decimal("0.00")
# Credit balances and limits are kept in the base currency.
CREDIT_CURRENCY = "PHP"


def _err(code: int, msg: str) -> HTTPException:
    return HTTPException(code, msg)


def business_today() -> date:
    try:
        from zoneinfo import ZoneInfo

        tz = ZoneInfo(settings.business_tz)
    except Exception:  # no tzdata in the image: Philippines has no DST, so a fixed offset is exact
        tz = timezone(timedelta(hours=8))
    return datetime.now(tz).date()


def due_date_for(terms: str, posting: date) -> date:
    m = re.search(r"(\d+)", terms or "")
    return posting + timedelta(days=int(m.group(1))) if m else posting


def can_charge(c: Customer) -> bool:
    return c.credit_limit > 0 and not c.is_default


async def customer_balance(session: AsyncSession, name: str) -> Decimal:
    total = await session.scalar(
        select(func.coalesce(func.sum(Invoice.outstanding_amount), 0)).where(Invoice.customer == name)
    )
    return round2(total)


async def balances(session: AsyncSession) -> dict[str, Decimal]:
    rows = await session.execute(
        select(Invoice.customer, func.sum(Invoice.outstanding_amount))
        .where(Invoice.outstanding_amount > 0)
        .group_by(Invoice.customer)
    )
    return {name: round2(total) for name, total in rows.all()}


async def customer_erp_ref(session: AsyncSession, c: Customer):
    """ERPNext name of the customer, or a placeholder for its pending create job."""
    if c.erp_name:
        return c.erp_name
    job_id = await session.scalar(
        select(SyncJob.id)
        .where(SyncJob.doctype == "Customer", SyncJob.ref_id == c.name, SyncJob.method == "POST")
        .order_by(SyncJob.id.desc())
        .limit(1)
    )
    return erp_ref(job_id) if job_id else c.name  # seeded customers already exist in ERPNext


async def _next_id(session: AsyncSession, seq: str, prefix: str, today: date) -> str:
    n = await session.scalar(text(f"SELECT nextval('{seq}')"))
    return f"{prefix}-{today.year}-{n:05d}"


async def _lock_customer(session: AsyncSession, name: str) -> Customer:
    c = await session.scalar(select(Customer).where(Customer.name == name).with_for_update())
    if c is None:
        raise _err(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Unknown customer {name!r}")
    return c


async def create_invoice(
    session: AsyncSession, body: InvoiceCreate, cfg: AppSettings, shift: Shift | None = None
) -> tuple[Invoice, bool]:
    """Returns (invoice, created). A replay of the same client_uuid returns the original invoice.

    `shift` is the cashier's open shift; the sale counts toward its drawer.
    """
    existing = await get_invoice(session, client_uuid=body.client_uuid)
    if existing:
        return existing, False

    customer = await _lock_customer(session, body.customer)
    cur = cfg.currency

    # Merge duplicate lines, lock items in code order.
    qty_by_code: dict[str, Decimal] = {}
    for ln in body.lines:
        qty_by_code[ln.item_code] = qty_by_code.get(ln.item_code, Decimal("0")) + ln.qty
    items = {
        i.item_code: i
        for i in (
            await session.scalars(
                select(Item).where(Item.item_code.in_(qty_by_code)).order_by(Item.item_code).with_for_update()
            )
        ).all()
    }
    missing = [code for code in qty_by_code if code not in items]
    if missing:
        raise _err(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Unknown item(s): {', '.join(missing)}")
    for code, qty in qty_by_code.items():
        item = items[code]
        if item.is_stock_item and qty > item.actual_qty:
            raise _err(
                status.HTTP_409_CONFLICT,
                f"Only {item.actual_qty.normalize():f} {item.stock_uom} of {item.item_name} in stock.",
            )

    order = [ln.item_code for ln in body.lines]
    codes = list(dict.fromkeys(order))  # keep cart order, de-duplicated
    rates = {code: to_display_rate(items[code].standard_rate, cur) for code in codes}
    totals = calculate_totals(
        [(qty_by_code[c], rates[c]) for c in codes], body.vat_mode, body.discount_val, body.discount_type
    )
    grand = totals.grand_total

    pays = [p for p in body.payments if p.amount > 0]
    credit = round2(sum((p.amount for p in pays if p.mode == CREDIT_MODE), ZERO))
    cash = round2(sum((p.amount for p in pays if p.mode == "Cash"), ZERO))
    tendered = round2(sum((p.amount for p in pays), ZERO))
    change = round2(tendered - grand)

    if tendered < grand:
        raise _err(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Payments ({tendered}) are less than the total due ({grand}).")
    if change > cash:
        raise _err(status.HTTP_422_UNPROCESSABLE_ENTITY, "Change can only be given from cash. Reduce the non-cash amounts.")
    if credit > 0:
        if not can_charge(customer):
            raise _err(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{customer.name} has no credit line. Set a credit limit first.")
        if cur != CREDIT_CURRENCY:
            raise _err(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Charge to Account is only available in {CREDIT_CURRENCY}.")
        if credit > grand:
            raise _err(status.HTTP_422_UNPROCESSABLE_ENTITY, "Charged amount is more than the invoice total.")
        balance = await customer_balance(session, customer.name)
        available = round2(customer.credit_limit - balance)
        if credit > available:
            raise _err(
                status.HTTP_422_UNPROCESSABLE_ENTITY,
                f"Credit limit exceeded: {customer.name} has {max(available, ZERO)} available "
                f"(limit {customer.credit_limit}, balance {balance}). Collect the difference another way.",
            )
    for p in pays:
        if p.mode != "Cash" and p.mode != CREDIT_MODE and not p.reference.strip():
            raise _err(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{p.mode} payment needs a reference number.")

    today = business_today()
    is_credit = credit > 0
    inv = Invoice(
        id=await _next_id(session, "invoice_number_seq", "ACC-SINV" if is_credit else "ACC-PSINV", today),
        client_uuid=body.client_uuid,
        posting_date=today,
        customer=customer.name,
        price_list=customer.price_list,
        pos_profile=cfg.pos_profile,
        warehouse=cfg.warehouse,
        currency=cur,
        ref_note=body.ref_note.strip(),
        vat_mode=body.vat_mode,
        discount_type=body.discount_type,
        discount_val=body.discount_val,
        line_sum=totals.line_sum,
        discount_amt=totals.discount_amt,
        net_total=totals.subtotal,
        vat_amt=totals.vat_amt,
        grand_total=grand,
        tendered=tendered,
        change_due=change,
        credit_amount=credit,
        outstanding_amount=credit,
        due_date=due_date_for(customer.terms, today) if is_credit else None,
        erp_doctype="Sales Invoice",
        shift_id=shift.id if shift else None,
        erp_sync_status="Queued",
    )
    inv.lines = [
        InvoiceLine(
            idx=i,
            item_code=c,
            item_name=items[c].item_name,
            uom=items[c].stock_uom,
            qty=qty_by_code[c],
            rate=rates[c],
            amount=round2(qty_by_code[c] * rates[c]),
        )
        for i, c in enumerate(codes, start=1)
    ]
    # Record what was kept: cash net of change, so the drawer reconciles.
    rows = []
    change_left = change
    for p in pays:
        amount = p.amount
        if p.mode == "Cash" and change_left > 0:
            given = min(amount, change_left)
            amount, change_left = round2(amount - given), round2(change_left - given)
        if amount > 0:
            rows.append((p.mode, amount, p.reference.strip()))
    inv.payments = [
        InvoicePayment(idx=i, mode_of_payment=m, amount=a, reference_no=r) for i, (m, a, r) in enumerate(rows, start=1)
    ]

    for c in codes:
        if items[c].is_stock_item:
            items[c].actual_qty -= qty_by_code[c]

    session.add(inv)
    await session.flush()
    payload = build_invoice_doc(inv, cfg, await customer_erp_ref(session, customer))
    inv.erp_payload = payload
    enqueue(
        session,
        doctype=inv.erp_doctype,
        method="POST",
        ref_id=inv.id,
        label=f"{inv.id} · {customer.name}" + (f" · {credit} on account" if is_credit else ""),
        payload=payload,
    )
    return inv, True


async def get_invoice(session: AsyncSession, *, invoice_id: str | None = None, client_uuid=None) -> Invoice | None:
    stmt = select(Invoice).options(selectinload(Invoice.lines), selectinload(Invoice.payments))
    stmt = stmt.where(Invoice.id == invoice_id) if invoice_id else stmt.where(Invoice.client_uuid == client_uuid)
    return await session.scalar(stmt)


async def record_payment(
    session: AsyncSession, customer_name: str, body: PaymentCreate, cfg: AppSettings, shift: Shift | None = None
) -> tuple[CustomerPayment, bool]:
    """Apply a payment to the customer's open credit invoices, oldest first."""
    existing = await get_payment(session, client_uuid=body.client_uuid)
    if existing:
        return existing, False

    customer = await _lock_customer(session, customer_name)
    if body.mode_of_payment == CREDIT_MODE:
        raise _err(status.HTTP_422_UNPROCESSABLE_ENTITY, "Choose how the customer is paying (Cash, GCash, ...).")
    if body.mode_of_payment != "Cash" and not body.reference_no.strip():
        raise _err(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{body.mode_of_payment} payment needs a reference number.")
    if cfg.currency != CREDIT_CURRENCY:
        raise _err(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Account payments are recorded in {CREDIT_CURRENCY}.")

    open_invoices = (
        await session.scalars(
            select(Invoice)
            .where(Invoice.customer == customer.name, Invoice.outstanding_amount > 0)
            .order_by(Invoice.posting_date, Invoice.id)
            .with_for_update()
        )
    ).all()
    balance = round2(sum((i.outstanding_amount for i in open_invoices), ZERO))
    amount = round2(body.amount)
    if balance <= 0:
        raise _err(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{customer.name} has no outstanding balance.")
    if amount > balance:
        raise _err(status.HTTP_422_UNPROCESSABLE_ENTITY, f"Payment is more than the outstanding balance ({balance}).")

    today = business_today()
    pay = CustomerPayment(
        id=await _next_id(session, "customer_payment_seq", "PAY", today),
        client_uuid=body.client_uuid,
        customer=customer.name,
        posting_date=today,
        mode_of_payment=body.mode_of_payment,
        amount=amount,
        reference_no=body.reference_no.strip(),
        currency=cfg.currency,
        shift_id=shift.id if shift else None,
        erp_sync_status="Queued",
    )
    left = amount
    for inv in open_invoices:
        if left <= 0:
            break
        part = min(left, inv.outstanding_amount)
        inv.outstanding_amount = round2(inv.outstanding_amount - part)
        pay.allocations.append(PaymentAllocation(invoice_id=inv.id, amount=part))
        left = round2(left - part)

    session.add(pay)
    await session.flush()

    inv_jobs = dict(
        (
            await session.execute(
                select(SyncJob.ref_id, func.max(SyncJob.id))
                .where(SyncJob.doctype == "Sales Invoice", SyncJob.ref_id.in_([a.invoice_id for a in pay.allocations]))
                .group_by(SyncJob.ref_id)
            )
        ).all()
    )
    refs = {a.invoice_id: erp_ref(inv_jobs[a.invoice_id]) if a.invoice_id in inv_jobs else a.invoice_id for a in pay.allocations}
    enqueue(
        session,
        doctype="Payment Entry",
        method="POST",
        ref_id=pay.id,
        label=f"{pay.id} · {customer.name} paid {amount} ({pay.mode_of_payment})",
        payload=build_payment_entry_doc(pay, cfg, await customer_erp_ref(session, customer), refs),
    )
    return pay, True


async def get_payment(session: AsyncSession, *, payment_id: str | None = None, client_uuid=None) -> CustomerPayment | None:
    stmt = select(CustomerPayment).options(selectinload(CustomerPayment.allocations))
    stmt = stmt.where(CustomerPayment.id == payment_id) if payment_id else stmt.where(CustomerPayment.client_uuid == client_uuid)
    return await session.scalar(stmt)
