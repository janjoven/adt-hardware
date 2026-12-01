"""Cashier shifts: open with a cash count, close with another, and reconcile the drawer.

Expected cash in the drawer = opening cash + cash kept from sales (payments are stored net of
change) + cash received on customer accounts during the shift.
"""

from datetime import datetime, timezone
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AppSettings, CustomerPayment, Invoice, InvoicePayment, Shift, User
from app.schemas.auth import ShiftOut
from app.services.money import round2

ZERO = Decimal("0.00")


async def _totals(session: AsyncSession, shift: Shift) -> dict:
    count, gross, net, vat = (
        await session.execute(
            select(
                func.count(Invoice.id),
                func.coalesce(func.sum(Invoice.grand_total), 0),
                func.coalesce(func.sum(Invoice.net_total), 0),
                func.coalesce(func.sum(Invoice.vat_amt), 0),
            ).where(Invoice.shift_id == shift.id)
        )
    ).one()
    sales_by_mode = dict(
        (
            await session.execute(
                select(InvoicePayment.mode_of_payment, func.sum(InvoicePayment.amount))
                .join(Invoice, Invoice.id == InvoicePayment.invoice_id)
                .where(Invoice.shift_id == shift.id)
                .group_by(InvoicePayment.mode_of_payment)
            )
        ).all()
    )
    account_by_mode = dict(
        (
            await session.execute(
                select(CustomerPayment.mode_of_payment, func.sum(CustomerPayment.amount))
                .where(CustomerPayment.shift_id == shift.id)
                .group_by(CustomerPayment.mode_of_payment)
            )
        ).all()
    )
    cash_sales = round2(sales_by_mode.get("Cash", ZERO))
    cash_account = round2(account_by_mode.get("Cash", ZERO))
    return {
        "invoice_count": int(count),
        "gross_total": round2(gross),
        "net_total": round2(net),
        "vat_total": round2(vat),
        "sales_by_mode": {k: float(round2(v)) for k, v in sales_by_mode.items()},
        "account_payments_by_mode": {k: float(round2(v)) for k, v in account_by_mode.items()},
        "cash_sales": cash_sales,
        "cash_received_on_account": cash_account,
        "expected_cash": round2(shift.opening_cash + cash_sales + cash_account),
    }


async def shift_out(session: AsyncSession, shift: Shift, cashier: str | None = None) -> ShiftOut:
    if cashier is None:
        user = await session.get(User, shift.user_id) if shift.user_id else None
        cashier = (user.full_name or user.username) if user else "—"
    t = await _totals(session, shift)
    if shift.status == "closed" and shift.expected_cash is not None:
        t["expected_cash"] = shift.expected_cash  # frozen at close
    return ShiftOut(
        id=shift.id,
        user_id=shift.user_id,
        cashier=cashier,
        pos_profile=shift.pos_profile,
        status=shift.status,
        opened_at=shift.opened_at,
        closed_at=shift.closed_at,
        opening_cash=shift.opening_cash,
        closing_cash=shift.closing_cash,
        cash_difference=shift.cash_difference,
        closing_note=shift.closing_note,
        **t,
    )


async def open_shift(session: AsyncSession, user: User, cfg: AppSettings, opening_cash: Decimal) -> Shift:
    shift = Shift(user_id=user.id, pos_profile=cfg.pos_profile, status="open", opening_cash=round2(opening_cash))
    session.add(shift)
    try:
        await session.flush()
    except IntegrityError as e:  # ux_shifts_one_open_per_user
        await session.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "You already have an open shift.") from e
    await session.refresh(shift)
    return shift


async def close_shift(session: AsyncSession, shift_id: int, closing_cash: Decimal, note: str) -> Shift:
    shift = await session.scalar(select(Shift).where(Shift.id == shift_id).with_for_update())
    if shift is None or shift.status != "open":
        raise HTTPException(status.HTTP_409_CONFLICT, "This shift is already closed.")
    t = await _totals(session, shift)
    shift.status = "closed"
    shift.closed_at = datetime.now(timezone.utc)
    shift.closing_cash = round2(closing_cash)
    shift.expected_cash = t["expected_cash"]
    shift.cash_difference = round2(shift.closing_cash - t["expected_cash"])
    shift.closing_note = note.strip()
    shift.invoice_count = t["invoice_count"]
    shift.gross_total = t["gross_total"]
    shift.net_total = t["net_total"]
    shift.vat_total = t["vat_total"]
    shift.by_mode = {"sales": t["sales_by_mode"], "account_payments": t["account_payments_by_mode"]}
    await session.flush()
    return shift
