from app.services.codes import ean13_check_digit, generate_ean13, is_valid_ean13, next_sku
from app.services.money import from_display_rate, to_display_rate


def test_generated_ean13_is_valid_and_ph_prefixed():
    for _ in range(200):
        code = generate_ean13()
        assert len(code) == 13 and code.startswith("480")
        assert is_valid_ean13(code)


def test_known_check_digit():
    # 4006381333931 is the textbook EAN-13 example.
    assert ean13_check_digit("400638133393") == 1


def test_next_sku_uses_highest_suffix_not_count():
    codes = ["HW-PT-001", "HW-PN-003", "HW-LC-016", "CUSTOM-9"]
    assert next_sku("EL", codes) == "HW-EL-017"


def test_next_sku_empty_catalog():
    assert next_sku("PT", []) == "HW-PT-001"


def test_display_rate_round_trip():
    assert str(to_display_rate("8650", "USD")) == "155.70"
    assert str(to_display_rate("8650", "PHP")) == "8650.00"
    assert str(from_display_rate("155.70", "USD")) == "8650.00"
