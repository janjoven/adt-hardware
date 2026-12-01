"""Checkout: POST a cart + payments, get back the saved invoice (a Sales Invoice in ERPNext)."""

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_session
from app.deps import get_app_settings, require_open_shift
from app.models import AppSettings, Invoice, Shift
from app.schemas.invoice import InvoiceCreate, InvoiceLineOut, InvoiceOut, InvoicePaymentOut
from app.services.sales import create_invoice, customer_balance, get_invoice

router = APIRouter(prefix="/invoices", tags=["invoices"])


def invoice_out(inv: Invoice) -> InvoiceOut:
    f = float
    return InvoiceOut(
        id=inv.id,
        erp_doctype=inv.erp_doctype,
        posting_date=inv.posting_date,
        due_date=inv.due_date,
        customer=inv.customer,
        currency=inv.currency,
        line_sum=f(inv.line_sum),
        discount_amt=f(inv.discount_amt),
        net_total=f(inv.net_total),
        vat_amt=f(inv.vat_amt),
        grand_total=f(inv.grand_total),
        tendered=f(inv.tendered),
        change_due=f(inv.change_due),
        credit_amount=f(inv.credit_amount),
        outstanding_amount=f(inv.outstanding_amount),
        erp_sync_status=inv.erp_sync_status,
        created_at=inv.created_at,
        lines=[
            InvoiceLineOut(item_code=l.item_code, item_name=l.item_name, uom=l.uom, qty=f(l.qty), rate=f(l.rate), amount=f(l.amount))
            for l in inv.lines
        ],
        payments=[InvoicePaymentOut(mode_of_payment=p.mode_of_payment, amount=f(p.amount), reference_no=p.reference_no) for p in inv.payments],
    )


@router.post("", response_model=InvoiceOut, status_code=status.HTTP_201_CREATED)
async def checkout(
    body: InvoiceCreate,
    response: Response,
    session: AsyncSession = Depends(get_session),
    cfg: AppSettings = Depends(get_app_settings),
    shift: Shift = Depends(require_open_shift),
):
    inv, created = await create_invoice(session, body, cfg, shift)
    if created:
        await session.commit()
    else:
        response.status_code = status.HTTP_200_OK  # replay of an already-saved sale
    inv = await get_invoice(session, invoice_id=inv.id)
    out = invoice_out(inv)
    if inv.credit_amount > 0:
        out.customer_balance = float(await customer_balance(session, inv.customer))
    return out


@router.get("/{invoice_id}", response_model=InvoiceOut)
async def read_invoice(invoice_id: str, session: AsyncSession = Depends(get_session)):
    inv = await get_invoice(session, invoice_id=invoice_id)
    if inv is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, f"Invoice {invoice_id} not found")
    return invoice_out(inv)
