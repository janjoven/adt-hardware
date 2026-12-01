"""Customers: register, edit credit limits, view the account, receive payments on credit."""

from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db import get_session
from app.deps import get_app_settings, get_current_user, require_open_shift
from app.erpnext.mappers import build_customer_doc
from app.models import AppSettings, Customer, CustomerPayment, Invoice, Shift, User
from app.schemas.customer import (
    AccountOut,
    AllocationOut,
    CustomerCreate,
    CustomerOut,
    CustomerUpdate,
    OpenInvoiceOut,
    PaymentCreate,
    PaymentOut,
    PaymentReceipt,
)
from app.services.money import round2
from app.services.sales import balances, business_today, can_charge, customer_balance, get_payment, record_payment
from app.services.sync_queue import enqueue

router = APIRouter(prefix="/customers", tags=["customers"])


def to_out(c: Customer, balance: Decimal) -> CustomerOut:
    out = CustomerOut.model_validate(c)
    out.balance = float(balance)
    out.available_credit = float(max(round2(c.credit_limit - balance), Decimal("0"))) if can_charge(c) else 0.0
    return out


def payment_out(p: CustomerPayment) -> PaymentOut:
    return PaymentOut(
        id=p.id,
        customer=p.customer,
        posting_date=p.posting_date,
        mode_of_payment=p.mode_of_payment,
        amount=float(p.amount),
        reference_no=p.reference_no,
        erp_sync_status=p.erp_sync_status,
        created_at=p.created_at,
        allocations=[AllocationOut(invoice_id=a.invoice_id, amount=float(a.amount)) for a in p.allocations],
    )


async def _get_or_404(session: AsyncSession, name: str) -> Customer:
    c = await session.get(Customer, name)
    if c is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"Customer {name!r} not found")
    return c


def _clean(changes: dict) -> dict:
    return {k: (v.strip() if isinstance(v, str) else v) for k, v in changes.items()}


@router.get("", response_model=list[CustomerOut])
async def list_customers(session: AsyncSession = Depends(get_session)):
    stmt = select(Customer).order_by(Customer.is_default.desc(), Customer.sort_order, Customer.name)
    customers = (await session.scalars(stmt)).all()
    owed = await balances(session)
    return [to_out(c, owed.get(c.name, Decimal("0"))) for c in customers]


@router.post("", response_model=CustomerOut, status_code=status.HTTP_201_CREATED)
async def create_customer(
    body: CustomerCreate,
    session: AsyncSession = Depends(get_session),
    cfg: AppSettings = Depends(get_app_settings),
    user: User = Depends(get_current_user),
):
    data = _clean(body.model_dump())
    if data.get("credit_limit") and user.role != "manager":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only a manager can give a customer a credit limit.")
    dup = await session.scalar(select(Customer.name).where(func.lower(Customer.name) == data["name"].lower()))
    if dup:
        raise HTTPException(status.HTTP_409_CONFLICT, f"Customer {dup!r} already exists.")
    max_order = await session.scalar(select(func.coalesce(func.max(Customer.sort_order), 0)))
    c = Customer(**data, sort_order=max_order + 1, is_default=False, erp_sync_status="Queued")
    session.add(c)
    await session.flush()
    enqueue(session, doctype="Customer", method="POST", ref_id=c.name, label=f"New customer {c.name}", payload=build_customer_doc(c, cfg))
    await session.commit()
    await session.refresh(c)
    return to_out(c, Decimal("0"))


@router.patch("/{name}", response_model=CustomerOut)
async def update_customer(
    name: str,
    body: CustomerUpdate,
    session: AsyncSession = Depends(get_session),
    cfg: AppSettings = Depends(get_app_settings),
    user: User = Depends(get_current_user),
):
    c = await _get_or_404(session, name)
    changes = _clean(body.model_dump(exclude_unset=True, exclude_none=True))
    if "credit_limit" in changes and changes["credit_limit"] != c.credit_limit and user.role != "manager":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only a manager can change a credit limit.")
    if c.is_default and changes.get("credit_limit"):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The walk-in customer can't buy on credit.")
    if not changes:
        return to_out(c, await customer_balance(session, c.name))
    for key, value in changes.items():
        setattr(c, key, value)
    c.erp_sync_status = "Queued"
    await session.flush()
    enqueue(
        session,
        doctype="Customer",
        method="PUT",
        ref_id=c.erp_name or c.name,
        label=f"Updated customer {c.name}",
        payload=build_customer_doc(c, cfg),
    )
    await session.commit()
    await session.refresh(c)
    return to_out(c, await customer_balance(session, c.name))


@router.get("/{name}/account", response_model=AccountOut)
async def get_account(name: str, session: AsyncSession = Depends(get_session)):
    c = await _get_or_404(session, name)
    today = business_today()
    invoices = (
        await session.scalars(
            select(Invoice)
            .where(Invoice.customer == c.name, Invoice.outstanding_amount > 0)
            .order_by(Invoice.posting_date, Invoice.id)
        )
    ).all()
    payments = (
        await session.scalars(
            select(CustomerPayment)
            .options(selectinload(CustomerPayment.allocations))
            .where(CustomerPayment.customer == c.name)
            .order_by(CustomerPayment.created_at.desc())
            .limit(50)
        )
    ).all()
    balance = round2(sum((i.outstanding_amount for i in invoices), Decimal("0")))
    return AccountOut(
        customer=to_out(c, balance),
        open_invoices=[
            OpenInvoiceOut(
                id=i.id,
                posting_date=i.posting_date,
                due_date=i.due_date,
                grand_total=float(i.grand_total),
                credit_amount=float(i.credit_amount),
                outstanding_amount=float(i.outstanding_amount),
                overdue=bool(i.due_date and i.due_date < today),
            )
            for i in invoices
        ],
        payments=[payment_out(p) for p in payments],
    )


@router.post("/{name}/payments", response_model=PaymentReceipt, status_code=status.HTTP_201_CREATED)
async def receive_payment(
    name: str,
    body: PaymentCreate,
    response: Response,
    session: AsyncSession = Depends(get_session),
    cfg: AppSettings = Depends(get_app_settings),
    shift: Shift = Depends(require_open_shift),
):
    pay, created = await record_payment(session, name, body, cfg, shift)
    if created:
        await session.commit()
    else:
        response.status_code = status.HTTP_200_OK
    pay = await get_payment(session, payment_id=pay.id)
    c = await _get_or_404(session, pay.customer)
    out = to_out(c, await customer_balance(session, c.name))
    return PaymentReceipt(payment=payment_out(pay), balance=out.balance, available_credit=out.available_credit)
