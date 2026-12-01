"""DB rows -> ERPNext doc payloads (ported from the legacy build*Payload functions).

A payload value of `{"$erp": <sync job id>}` is a placeholder for the ERPNext name that job
gets once synced (e.g. a new Customer, or the Sales Invoice a payment pays). The worker
waits for those jobs and substitutes the names just before sending.
"""

from app.models import AppSettings, Customer, CustomerPayment, Invoice, Item
from app.services.money import to_display_rate

# Custom Item field in the ERPNext site; every item from this POS is in the Hardware category.
ITEM_CATEGORY_FIELD = "custom_item_category"
ITEM_CATEGORY = "Hardware"

# Payment mode that puts (part of) a sale on the customer's account instead of collecting money.
CREDIT_MODE = "Charge to Account"


def _num(value) -> float:
    # JSONB / ERPNext want plain JSON numbers.
    return float(value)


def build_item_doc(item: Item, cfg: AppSettings) -> dict:
    doc = {
        "doctype": "Item",
        "item_code": item.item_code,
        "item_name": item.item_name,
        "item_group": item.item_group,
        "brand": item.brand or "Generic",
        "stock_uom": item.stock_uom,
        "is_stock_item": 1 if item.is_stock_item else 0,
        "standard_rate": _num(to_display_rate(item.standard_rate, cfg.currency)),
        "valuation_rate": _num(to_display_rate(item.valuation_rate or 0, cfg.currency)),
        "opening_stock": _num(item.actual_qty),
        "custom_bin_location": item.bin_location or "Aisle A-01",
        ITEM_CATEGORY_FIELD: ITEM_CATEGORY,
        "description": item.description or "",
        "item_defaults": [{"company": cfg.company, "default_warehouse": cfg.warehouse}],
    }
    if item.barcode:
        doc["barcodes"] = [{"barcode": item.barcode, "barcode_type": "EAN"}]
    return doc


def erp_ref(job_id: int) -> dict:
    return {"$erp": job_id}


def build_customer_doc(c: Customer, cfg: AppSettings) -> dict:
    doc = {
        "doctype": "Customer",
        "customer_name": c.name,
        "customer_type": c.customer_type,
        "default_price_list": c.price_list,
        "credit_limits": (
            [{"company": cfg.company, "credit_limit": _num(c.credit_limit), "bypass_credit_limit_check": 0}]
            if c.credit_limit > 0
            else []
        ),
    }
    # ERPNext turns these into the customer's primary Contact / Address on insert.
    if c.phone:
        doc["mobile_no"] = c.phone
    if c.email:
        doc["email_id"] = c.email
    return doc


def build_invoice_doc(inv: Invoice, cfg: AppSettings, customer_ref) -> dict:
    """A submitted Sales Invoice: posts stock and the ledger at once, no POS Opening/Closing Entry needed.

    `is_pos` with payment rows when money was collected; the part charged to account stays outstanding.
    `customer_ref` is the ERPNext customer name or an erp_ref() placeholder.
    """
    is_credit = inv.credit_amount > 0
    paid = [p for p in inv.payments if p.mode_of_payment != CREDIT_MODE and p.amount > 0]
    taxes = (
        []
        if inv.vat_mode == "vat_exempt"
        else [
            {
                "charge_type": "On Net Total",
                "account_head": cfg.vat_account,
                "description": {"vat_inc": "PH 12% VAT (Inclusive)", "vat_exc": "PH 12% VAT (Exclusive)"}[inv.vat_mode],
                "rate": 12,
                "included_in_print_rate": 1 if inv.vat_mode == "vat_inc" else 0,
                "tax_amount": _num(inv.vat_amt),
            }
        ]
    )
    doc = {
        "doctype": inv.erp_doctype,
        # A Sales Invoice with is_pos needs at least one payment row; a fully-charged sale is a plain credit invoice.
        "is_pos": 1 if (paid or not is_credit) else 0,
        "pos_profile": inv.pos_profile,
        "company": cfg.company,
        "customer": customer_ref,
        "posting_date": inv.posting_date.isoformat(),
        "currency": inv.currency,
        "selling_price_list": inv.price_list,
        "set_warehouse": inv.warehouse,
        "update_stock": 1,
        "items": [
            {
                "item_code": ln.item_code,
                "item_name": ln.item_name,
                "qty": _num(ln.qty),
                "uom": ln.uom,
                "rate": _num(ln.rate),
                "amount": _num(ln.amount),
                "warehouse": inv.warehouse,
            }
            for ln in inv.lines
        ],
        "additional_discount_percentage": _num(inv.discount_val) if inv.discount_type == "pct" else 0,
        "discount_amount": _num(inv.discount_amt),
        "taxes": taxes,
        "net_total": _num(inv.net_total),
        "total_taxes_and_charges": _num(inv.vat_amt),
        "grand_total": _num(inv.grand_total),
        # Keep ERPNext's total equal to the POS total; rounding would leave a few centavos outstanding.
        "disable_rounded_total": 1,
        "docstatus": 1,
        "payments": [
            {
                "mode_of_payment": p.mode_of_payment,
                "amount": _num(p.amount),
                **({"reference_no": p.reference_no} if p.reference_no else {}),
            }
            for p in paid
        ],
    }
    if inv.ref_note:
        doc["po_no"] = inv.ref_note
    if is_credit:
        doc["due_date"] = (inv.due_date or inv.posting_date).isoformat()
    return doc


def build_payment_entry_doc(pay: CustomerPayment, cfg: AppSettings, customer_ref, invoice_refs: dict[str, dict]) -> dict:
    """`invoice_refs` maps local invoice id -> ERPNext name or erp_ref() placeholder."""
    amount = _num(pay.amount)
    doc = {
        "doctype": "Payment Entry",
        "payment_type": "Receive",
        "party_type": "Customer",
        "party": customer_ref,
        "company": cfg.company,
        "posting_date": pay.posting_date.isoformat(),
        "mode_of_payment": pay.mode_of_payment,
        "paid_amount": amount,
        "received_amount": amount,
        "reference_no": pay.reference_no or pay.id,
        "reference_date": pay.posting_date.isoformat(),
        "remarks": f"POS payment {pay.id}",
        "references": [
            {
                "reference_doctype": "Sales Invoice",
                "reference_name": invoice_refs[a.invoice_id],
                "allocated_amount": _num(a.amount),
            }
            for a in pay.allocations
        ],
        "docstatus": 1,
    }
    return doc

