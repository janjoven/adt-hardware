"""Server-side port of the legacy calculateTotals() (Philippine 12% VAT).

The server always recomputes totals from cart lines; client-sent totals are never trusted.
Parity with the legacy JS is checked in tests/test_totals.py.
"""

from collections.abc import Iterable
from dataclasses import asdict, dataclass
from decimal import Decimal
from typing import Literal

from app.services.money import D, round2

VAT_RATE = Decimal("0.12")
VAT_DIVISOR = Decimal("1.12")

VatMode = Literal["vat_inc", "vat_exc", "vat_exempt"]
DiscountType = Literal["pct", "amt"]

VAT_LABELS: dict[str, str] = {
    "vat_inc": "PH 12% VAT (Inclusive)",
    "vat_exc": "PH 12% VAT (Exclusive)",
    "vat_exempt": "VAT Exempt (0%)",
}


@dataclass(frozen=True)
class Totals:
    line_sum: Decimal
    discount_amt: Decimal
    subtotal: Decimal  # net of VAT
    vat_amt: Decimal
    grand_total: Decimal
    vat_label: str

    def as_dict(self) -> dict:
        return asdict(self)


def calculate_totals(
    lines: Iterable[tuple[object, object]],
    vat_mode: VatMode = "vat_inc",
    discount_val: object = 0,
    discount_type: DiscountType = "pct",
) -> Totals:
    """`lines` is an iterable of (qty, rate) pairs, rates already in the display currency."""
    line_sum = round2(sum((round2(D(qty) * D(rate)) for qty, rate in lines), Decimal("0")))

    disc_in = max(Decimal("0"), D(discount_val))
    if discount_type == "pct":
        discount_amt = round2(line_sum * (min(Decimal("100"), disc_in) / Decimal("100")))
    else:
        discount_amt = round2(min(line_sum, disc_in))

    after_disc = round2(max(Decimal("0"), line_sum - discount_amt))

    if vat_mode == "vat_inc":
        subtotal = round2(after_disc / VAT_DIVISOR)
        vat_amt = round2(after_disc - subtotal)
        grand_total = after_disc
    elif vat_mode == "vat_exc":
        subtotal = after_disc
        vat_amt = round2(after_disc * VAT_RATE)
        grand_total = round2(after_disc + vat_amt)
    elif vat_mode == "vat_exempt":
        subtotal = after_disc
        vat_amt = Decimal("0.00")
        grand_total = after_disc
    else:
        raise ValueError(f"unknown vat_mode {vat_mode!r}")

    return Totals(
        line_sum=line_sum,
        discount_amt=discount_amt,
        subtotal=subtotal,
        vat_amt=vat_amt,
        grand_total=grand_total,
        vat_label=VAT_LABELS[vat_mode],
    )
