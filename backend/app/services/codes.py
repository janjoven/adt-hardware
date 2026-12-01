"""SKU and EAN-13 helpers ported from generateAutoSku() / generateEAN13()."""

import re
import secrets

DEFAULT_SKU_PREFIX = "HW"
EAN_COUNTRY_PREFIX = "480"  # Philippines GS1 prefix used by the legacy page


def ean13_check_digit(first12: str) -> int:
    total = sum(int(d) * (1 if i % 2 == 0 else 3) for i, d in enumerate(first12))
    return (10 - total % 10) % 10


def is_valid_ean13(code: str) -> bool:
    return bool(re.fullmatch(r"\d{13}", code)) and ean13_check_digit(code[:12]) == int(code[12])


def generate_ean13() -> str:
    base = EAN_COUNTRY_PREFIX + "".join(str(secrets.randbelow(10)) for _ in range(9))
    return base + str(ean13_check_digit(base))


def next_sku(prefix: str, existing_codes: list[str]) -> str:
    """Next HW-<prefix>-### code.

    The legacy version used catalog length + 1, which can collide. Instead this takes the
    highest numeric suffix across all HW-*-### codes and adds 1, matching the seed
    numbering (001–016 run across groups).
    """
    highest = 0
    for code in existing_codes:
        m = re.fullmatch(r"HW-[A-Z]+-(\d+)", code.upper())
        if m:
            highest = max(highest, int(m.group(1)))
    return f"HW-{prefix or DEFAULT_SKU_PREFIX}-{highest + 1:03d}"
