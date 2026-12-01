from decimal import Decimal

from app.erpnext.mappers import build_item_doc
from app.models import AppSettings, Item


def _cfg(currency="PHP") -> AppSettings:
    return AppSettings(company="IRONGRID Hardware & Construction Supply", warehouse="Main WH - IG", currency=currency)


def _item(**kw) -> Item:
    base = dict(
        item_code="HW-EL-010",
        barcode="4800500100103",
        item_name="Phelps Dodge THHN Wire #12",
        item_group="Electrical",
        brand="Phelps Dodge",
        stock_uom="Meter",
        standard_rate=Decimal("34.00"),
        valuation_rate=Decimal("26.50"),
        actual_qty=Decimal("340.000"),
        bin_location="Aisle E-01",
        is_stock_item=True,
        description="",
    )
    base.update(kw)
    return Item(**base)


def test_item_doc_matches_legacy_shape():
    doc = build_item_doc(_item(), _cfg())
    assert doc == {
        "doctype": "Item",
        "item_code": "HW-EL-010",
        "item_name": "Phelps Dodge THHN Wire #12",
        "item_group": "Electrical",
        "brand": "Phelps Dodge",
        "stock_uom": "Meter",
        "is_stock_item": 1,
        "standard_rate": 34.0,
        "valuation_rate": 26.5,
        "opening_stock": 340.0,
        "custom_bin_location": "Aisle E-01",
        "custom_item_category": "Hardware",
        "description": "",
        "item_defaults": [{"company": "IRONGRID Hardware & Construction Supply", "default_warehouse": "Main WH - IG"}],
        "barcodes": [{"barcode": "4800500100103", "barcode_type": "EAN"}],
    }


def test_item_doc_converts_currency_and_omits_empty_barcode():
    doc = build_item_doc(_item(barcode=None, standard_rate=Decimal("8650")), _cfg("USD"))
    assert doc["standard_rate"] == 155.7
    assert "barcodes" not in doc
