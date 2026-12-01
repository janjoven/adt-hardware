"""Seed reference data from the legacy prototype.

16 Philippine hardware SKUs, 5 ERPNext customers, 2 POS profiles, 6 item groups and the
default terminal settings. Item rows were generated from legacy SEED_CATALOG so the values
match exactly.

Revision ID: 0002_seed
Revises: 0001_schema
Create Date: 2026-11-27
"""

from decimal import Decimal

import sqlalchemy as sa
from alembic import op

revision = "0002_seed"
down_revision = "0001_schema"
branch_labels = None
depends_on = None

ITEM_GROUPS = [
    ("Power Tools", "PT"),
    ("Electrical", "EL"),
    ("Plumbing", "PL"),
    ("Paints", "PN"),
    ("Lumber & Cement", "LC"),
    ("Fasteners & Hand Tools", "FH"),
]

CUSTOMERS = [
    ("Walk-in Customer", "Standard Selling", "COD"),
    ("BuildRight Contractors Inc.", "Contractor Rate", "NET 30"),
    ("Metro Builders Corp.", "Wholesale Selling", "NET 30"),
    ("Engr. Marco Villanueva", "Contractor Rate", "NET 15"),
    ("Bicol Infra & Civil Works", "Institutional Rate", "NET 45"),
]

POS_PROFILES = [
    ("Main Hardware Counter", "Main WH - IG"),
    ("Contractors Depot", "Contractors Yard - IG"),
]

SEED_ITEMS = [
    {"item_code": "HW-PT-001", "barcode": "4800100100011", "item_name": "Makita 18V Cordless Hammer Drill (DHP482)", "item_group": "Power Tools", "brand": "Makita", "stock_uom": "Pc", "standard_rate": "8650", "valuation_rate": "6950", "actual_qty": "14", "reorder_level": "5", "bin_location": "Aisle A-01", "description": "18V LXT Cordless Hammer Driver-Drill, 62Nm max torque, 2-speed (0-600/0-1,900 RPM), 13mm keyless chuck, twin LED job light, includes 2x 3.0Ah batteries & charger."},
    {"item_code": "HW-PT-002", "barcode": "4800100100028", "item_name": "Bosch 4\" Angle Grinder 750W (GWS 750)", "item_group": "Power Tools", "brand": "Bosch", "stock_uom": "Pc", "standard_rate": "3150", "valuation_rate": "2480", "actual_qty": "6", "reorder_level": "8", "bin_location": "Aisle A-02", "description": "750W heavy-duty motor, 100mm (4\") disc diameter, 11,000 RPM no-load speed, M10 spindle thread, burst-proof guard & ergonomic 56mm slim grip."},
    {"item_code": "HW-PN-003", "barcode": "4800200100035", "item_name": "Boysen Permacoat Latex White 4L", "item_group": "Paints", "brand": "Boysen", "stock_uom": "Gal", "standard_rate": "815", "valuation_rate": "655", "actual_qty": "38", "reorder_level": "12", "bin_location": "Aisle P-01", "description": "B-701 100% Acrylic Flat Latex Paint White (4 Liters). Coverage 25-30 sq.m/4L/coat. Low odor, alkali-resistant for interior & exterior concrete."},
    {"item_code": "HW-PN-004", "barcode": "4800200100042", "item_name": "Boysen Quick Drying Enamel Gloss White 4L", "item_group": "Paints", "brand": "Boysen", "stock_uom": "Gal", "standard_rate": "885", "valuation_rate": "710", "actual_qty": "24", "reorder_level": "10", "bin_location": "Aisle P-02", "description": "B-600 Alkyd-based Quick Drying Enamel Gloss White (4L). High-gloss weather-resistant finish for wood doors, steel gates, and metal trim."},
    {"item_code": "HW-LC-005", "barcode": "4800300100059", "item_name": "Holcim Excel Portland Cement 40kg", "item_group": "Lumber & Cement", "brand": "Holcim", "stock_uom": "Bag", "standard_rate": "248", "valuation_rate": "214", "actual_qty": "190", "reorder_level": "50", "bin_location": "Yard Bay 01", "description": "Type 1P Portland-Pozzolan General Purpose Cement, 40kg bag. ASTM C595 compliant for structural slabs, columns, beams, and masonry plastering."},
    {"item_code": "HW-LC-006", "barcode": "4800300100066", "item_name": "Pag-asa Steel Deformed Bar 10mm x 6m", "item_group": "Lumber & Cement", "brand": "Pag-asa Steel", "stock_uom": "Pc", "standard_rate": "172", "valuation_rate": "145", "actual_qty": "240", "reorder_level": "60", "bin_location": "Yard Bay 04", "description": "PNS 49 Grade 40 Weldable Deformed Steel Reinforcing Bar, 10mm nominal diameter x 6.0m standard length, min yield strength 275 MPa."},
    {"item_code": "HW-LC-007", "barcode": "4800300100073", "item_name": "Santa Clara Marine Plywood 3/4\" (4x8)", "item_group": "Lumber & Cement", "brand": "Santa Clara", "stock_uom": "Sheet", "standard_rate": "1420", "valuation_rate": "1185", "actual_qty": "42", "reorder_level": "15", "bin_location": "Yard Bay 07", "description": "18mm (3/4\") 4ft x 8ft WBP Phenolic Glue Marine Plywood, 9-ply hardwood core, boil-proof grade for cabinetry, roofing, and concrete formworks."},
    {"item_code": "HW-PL-008", "barcode": "4800400100080", "item_name": "Neltex PVC Pipe Blue 1/2\" x 3m (Sch 40)", "item_group": "Plumbing", "brand": "Neltex", "stock_uom": "Pc", "standard_rate": "135", "valuation_rate": "102", "actual_qty": "74", "reorder_level": "20", "bin_location": "Aisle C-01", "description": "Neltex PowerLine Potable Water uPVC Pipe, 20mm (1/2\") x 3.0m, Schedule 40, NSF-certified lead-free pressure pipe for cold water supply."},
    {"item_code": "HW-PL-009", "barcode": "4800400100097", "item_name": "Kitz Brass Gate Valve 1/2\" (Class 125)", "item_group": "Plumbing", "brand": "Kitz", "stock_uom": "Pc", "standard_rate": "325", "valuation_rate": "245", "actual_qty": "7", "reorder_level": "10", "bin_location": "Bin C-11", "description": "Forged Brass Threaded Gate Valve 1/2\" BSP female, Class 125, non-rising stem, max working pressure 200 PSI WOG / 125 PSI saturated steam."},
    {"item_code": "HW-EL-010", "barcode": "4800500100103", "item_name": "Phelps Dodge THHN Wire #12 (3.5mm²)", "item_group": "Electrical", "brand": "Phelps Dodge", "stock_uom": "Meter", "standard_rate": "34", "valuation_rate": "26.5", "actual_qty": "340", "reorder_level": "75", "bin_location": "Aisle E-01", "description": "3.5mm² (#12 AWG) Stranded Pure Copper THHN/THWN-2 Building Wire, 600V, 90°C heat & oil-resistant nylon jacket. Supports decimal Meter cutting."},
    {"item_code": "HW-EL-011", "barcode": "4800500100110", "item_name": "Firefly LED Bulb 15W Daylight E27", "item_group": "Electrical", "brand": "Firefly", "stock_uom": "Pc", "standard_rate": "165", "valuation_rate": "118", "actual_qty": "64", "reorder_level": "20", "bin_location": "Aisle E-04", "description": "15W E27 LED Bulb, 6500K Daylight, 1,500 Lumens, 220-240V AC, 20,000 hrs rated life, built-in surge protection, flicker-free driver."},
    {"item_code": "HW-EL-012", "barcode": "4800500100127", "item_name": "Schneider Easy9 Circuit Breaker 20A 2P", "item_group": "Electrical", "brand": "Schneider", "stock_uom": "Pc", "standard_rate": "485", "valuation_rate": "375", "actual_qty": "0", "reorder_level": "10", "bin_location": "Bin E-08", "description": "Easy9 2-Pole 20A Plug-in Miniature Circuit Breaker, 230/400V AC, 10kA breaking capacity, thermal-magnetic trip curve C, IEC 60898-1."},
    {"item_code": "HW-FH-013", "barcode": "4800600100134", "item_name": "Stanley PowerLock Tape Measure 5m", "item_group": "Fasteners & Hand Tools", "brand": "Stanley", "stock_uom": "Pc", "standard_rate": "355", "valuation_rate": "268", "actual_qty": "31", "reorder_level": "10", "bin_location": "Aisle B-02", "description": "Stanley PowerLock 5m / 16ft Tape Measure, 19mm Mylar-coated steel blade, chrome high-impact ABS case, Tru-Zero 3-rivet end hook."},
    {"item_code": "HW-FH-014", "barcode": "4800600100141", "item_name": "Common Wire Nails 3\" (CW-3)", "item_group": "Fasteners & Hand Tools", "brand": "Generic", "stock_uom": "Kg", "standard_rate": "88", "valuation_rate": "67", "actual_qty": "95", "reorder_level": "25", "bin_location": "Bin B-04", "description": "Polished Carbon Steel Common Wire Nails 3-inch (75mm, Gauge 9), diamond point for framing and rough carpentry. Supports decimal Kg weighing."},
    {"item_code": "HW-FH-015", "barcode": "4800600100158", "item_name": "Heavy-Duty Expansion Bolt 3/8\" x 3\"", "item_group": "Fasteners & Hand Tools", "brand": "Hilti-Spec", "stock_uom": "Pc", "standard_rate": "28", "valuation_rate": "19.5", "actual_qty": "8", "reorder_level": "25", "bin_location": "Bin B-09", "description": "Zinc-Plated Steel Shield Anchor Wedge Expansion Bolt 3/8\" x 3\" (10x75mm), high shear & pull-out load rating for structural concrete anchoring."},
    {"item_code": "HW-LC-016", "barcode": "4800300100165", "item_name": "Heavy-Duty Blue/Orange Tarpaulin 12x16ft", "item_group": "Lumber & Cement", "brand": "Sakura", "stock_uom": "Pc", "standard_rate": "695", "valuation_rate": "520", "actual_qty": "19", "reorder_level": "8", "bin_location": "Yard Bay 09", "description": "Waterproof UV-stabilized laminated PE Blue/Orange Tarpaulin 12x16ft, rope-reinforced heat-sealed hems with rust-proof aluminum eyelets every 3ft."},
]

NUMERIC_KEYS = ("standard_rate", "valuation_rate", "actual_qty", "reorder_level")


def upgrade() -> None:
    groups = sa.table("item_groups", sa.column("name"), sa.column("sku_prefix"), sa.column("sort_order"))
    op.bulk_insert(groups, [{"name": n, "sku_prefix": p, "sort_order": i} for i, (n, p) in enumerate(ITEM_GROUPS)])

    customers = sa.table(
        "customers",
        sa.column("name"),
        sa.column("price_list"),
        sa.column("terms"),
        sa.column("is_default", sa.Boolean),
        sa.column("sort_order"),
    )
    op.bulk_insert(
        customers,
        [
            {"name": n, "price_list": pl, "terms": t, "is_default": i == 0, "sort_order": i}
            for i, (n, pl, t) in enumerate(CUSTOMERS)
        ],
    )

    profiles = sa.table("pos_profiles", sa.column("name"), sa.column("warehouse"))
    op.bulk_insert(profiles, [{"name": n, "warehouse": w} for n, w in POS_PROFILES])

    items = sa.table(
        "items",
        sa.column("item_code"),
        sa.column("barcode"),
        sa.column("item_name"),
        sa.column("item_group"),
        sa.column("brand"),
        sa.column("stock_uom"),
        sa.column("standard_rate", sa.Numeric(14, 2)),
        sa.column("valuation_rate", sa.Numeric(14, 2)),
        sa.column("actual_qty", sa.Numeric(14, 3)),
        sa.column("reorder_level", sa.Numeric(14, 3)),
        sa.column("bin_location"),
        sa.column("description"),
        sa.column("is_stock_item", sa.Boolean),
        sa.column("erp_sync_status"),
    )
    # One row per insert so `seq` follows the legacy catalog order.
    for row in SEED_ITEMS:
        op.bulk_insert(
            items,
            [
                {
                    **row,
                    **{k: Decimal(row[k]) for k in NUMERIC_KEYS},
                    "is_stock_item": True,
                    "erp_sync_status": "Synced",
                }
            ],
        )

    settings = sa.table(
        "settings",
        sa.column("id"),
        sa.column("mode"),
        sa.column("company"),
        sa.column("warehouse"),
        sa.column("currency"),
        sa.column("pos_profile"),
        sa.column("pos_opening_entry"),
    )
    op.bulk_insert(
        settings,
        [
            {
                "id": 1,
                "mode": "demo",
                "company": "IRONGRID Hardware & Construction Supply",
                "warehouse": "Main WH - IG",
                "currency": "PHP",
                "pos_profile": "Main Hardware Counter",
                "pos_opening_entry": "POS-OPE-2026-HW08",
            }
        ],
    )


def downgrade() -> None:
    # Sales reference the seeded items/customers; un-seeding takes them with it.
    op.execute("DELETE FROM invoices")  # lines and payments cascade
    op.execute("DELETE FROM held_orders")
    op.execute("DELETE FROM sync_jobs")
    op.execute("DELETE FROM settings")
    op.execute("DELETE FROM items")
    op.execute("DELETE FROM pos_profiles")
    op.execute("DELETE FROM customers")
    op.execute("DELETE FROM item_groups")
