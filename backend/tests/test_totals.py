"""calculate_totals() must match the legacy JS calculateTotals().

Fixture cases were produced by running the original function from
legacy/irongrid_hardware_erpnext_pos_1.html under Node.
"""

import json
from decimal import Decimal
from pathlib import Path

import pytest

from app.services.totals import calculate_totals

CASES = json.loads((Path(__file__).parent / "fixtures" / "legacy_totals_cases.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_matches_legacy_js(case):
    t = calculate_totals(
        [(line["qty"], line["rate"]) for line in case["cart"]],
        vat_mode=case["vatMode"],
        discount_val=case["discountVal"],
        discount_type=case["discountType"],
    )
    exp = case["expected"]
    assert t.line_sum == Decimal(str(exp["lineSum"]))
    assert t.discount_amt == Decimal(str(exp["discountAmt"]))
    assert t.subtotal == Decimal(str(exp["subtotal"]))
    assert t.vat_amt == Decimal(str(exp["vatAmt"]))
    assert t.grand_total == Decimal(str(exp["grandTotal"]))
    assert t.vat_label == exp["vatLabel"]


def test_vat_inclusive_parts_sum_to_total():
    t = calculate_totals([("3", "333.33")], vat_mode="vat_inc")
    assert t.subtotal + t.vat_amt == t.grand_total


def test_unknown_vat_mode_rejected():
    with pytest.raises(ValueError):
        calculate_totals([(1, 100)], vat_mode="gst")  # type: ignore[arg-type]
