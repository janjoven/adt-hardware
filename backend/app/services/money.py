"""Currency helpers ported from the legacy CURRENCY / round2 / toDisplayRate code."""

from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")

# Base currency is PHP; `mult` converts a PHP amount to the display currency.
CURRENCY: dict[str, dict] = {
    "PHP": {"sym": "₱", "mult": Decimal("1"), "denoms": [500, 1000, 2000, 5000]},
    "USD": {"sym": "$", "mult": Decimal("0.018"), "denoms": [20, 50, 100, 200]},
}


def D(value) -> Decimal:
    """Coerce int/float/str/None to Decimal without float noise."""
    if value is None or value == "":
        return Decimal("0")
    if isinstance(value, Decimal):
        return value
    return Decimal(str(value))


def round2(value) -> Decimal:
    return D(value).quantize(CENT, rounding=ROUND_HALF_UP)


def to_display_rate(php_amount, currency: str) -> Decimal:
    return round2(D(php_amount) * CURRENCY[currency]["mult"])


def from_display_rate(display_amount, currency: str) -> Decimal:
    return round2(D(display_amount) / CURRENCY[currency]["mult"])
