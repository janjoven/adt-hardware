/**
 * ERPNext doc previews shown in the UI (item JSON panel, Add Item preview, inspector).
 * Ported from legacy build*Payload(). The server builds the payloads it actually sends.
 */
import type { Customer, Item, Settings } from './api';
import { round2, toDisplayRate } from './money';
import type { DiscountType, Totals, VatMode } from './totals';

/** Custom Item field in ERPNext; keep in sync with backend/app/erpnext/mappers.py. */
export const ITEM_CATEGORY_FIELD = 'custom_item_category';
export const ITEM_CATEGORY = 'Hardware';

export function buildItemDocPayload(item: Item, s: Settings) {
  return {
    doctype: 'Item',
    item_code: item.item_code,
    item_name: item.item_name,
    item_group: item.item_group,
    brand: item.brand || 'Generic',
    stock_uom: item.stock_uom,
    is_stock_item: item.is_stock_item ? 1 : 0,
    standard_rate: toDisplayRate(item.standard_rate, s.currency),
    valuation_rate: toDisplayRate(item.valuation_rate || 0, s.currency),
    opening_stock: item.actual_qty,
    custom_bin_location: item.bin_location || 'Aisle A-01',
    [ITEM_CATEGORY_FIELD]: ITEM_CATEGORY,
    description: item.description || '',
    ...(item.barcode ? { barcodes: [{ barcode: item.barcode, barcode_type: 'EAN' }] } : {}),
    item_defaults: [{ company: s.company, default_warehouse: s.warehouse }],
  };
}

export interface NewItemForm {
  item_code: string;
  item_group: string;
  item_name: string;
  brand: string;
  stock_uom: string;
  rate: string; // display currency, as typed
  cost: string;
  opening_stock: string;
  bin_location: string;
  barcode: string;
  description: string;
  is_stock_item: boolean;
}

export function buildNewItemPayload(f: NewItemForm, s: Settings) {
  const bc = f.barcode.trim();
  return {
    doctype: 'Item',
    item_code: (f.item_code || 'HW-NEW-001').trim().toUpperCase(),
    item_name: (f.item_name || 'New Hardware Item').trim(),
    item_group: f.item_group,
    brand: (f.brand || 'Generic').trim(),
    stock_uom: f.stock_uom,
    is_stock_item: f.is_stock_item ? 1 : 0,
    standard_rate: round2(f.rate),
    valuation_rate: round2(f.cost),
    ...(f.is_stock_item ? { opening_stock: Number(f.opening_stock) || 0 } : {}),
    custom_bin_location: (f.bin_location || 'Aisle A-05').trim(),
    [ITEM_CATEGORY_FIELD]: ITEM_CATEGORY,
    description: f.description.trim(),
    ...(bc ? { barcodes: [{ barcode: bc, barcode_type: 'EAN' }] } : {}),
    item_defaults: [{ company: s.company, default_warehouse: s.warehouse }],
  };
}

/** Puts (part of) a sale on the customer's account; only offered to customers with a credit limit. */
export const CREDIT_MODE = 'Charge to Account';
/** Ways money is actually received (also used for account payments). Must match ERPNext Mode of Payment names. */
export const MONEY_MODES = ['Cash', 'GCash', 'Card', 'Bank Transfer'];
export const PAYMENT_MODES = [...MONEY_MODES, CREDIT_MODE];

export interface ResolvedLine {
  item_code: string;
  item_name: string;
  uom: string;
  qty: number;
  rate: number; // display currency
}

export interface PaymentRow {
  mode: string;
  amount: number;
  reference: string;
}

export function buildPosInvoicePayload(ctx: {
  s: Settings;
  customer: Customer | undefined;
  lines: ResolvedLine[];
  totals: Totals;
  vatMode: VatMode;
  discountVal: number;
  discountType: DiscountType;
  refNote: string;
  payments?: PaymentRow[];
}) {
  const { s, customer, lines, totals: t, vatMode, discountVal, discountType, refNote } = ctx;
  const payList = (ctx.payments ?? [{ mode: 'Cash', amount: t.grandTotal, reference: '' }])
    .filter((p) => Number(p.amount) > 0)
    .map((p) => ({ mode_of_payment: p.mode, amount: round2(p.amount), ...(p.reference ? { reference_no: p.reference } : {}) }));

  return {
    doctype: 'Sales Invoice',
    is_pos: 1,
    docstatus: 1,
    disable_rounded_total: 1,
    pos_profile: s.pos_profile,
    company: s.company,
    customer: customer?.name ?? 'Walk-in Customer',
    posting_date: new Date().toISOString().split('T')[0],
    currency: s.currency,
    selling_price_list: customer?.price_list ?? 'Standard Selling',
    set_warehouse: s.warehouse,
    update_stock: 1,
    ...(refNote ? { po_no: refNote } : {}),
    items: lines.map((l) => ({
      item_code: l.item_code,
      item_name: l.item_name,
      qty: Number(l.qty),
      uom: l.uom,
      rate: round2(l.rate),
      amount: round2(l.qty * l.rate),
      warehouse: s.warehouse,
    })),
    additional_discount_percentage: discountType === 'pct' ? Number(discountVal) || 0 : 0,
    discount_amount: t.discountAmt,
    taxes:
      vatMode === 'vat_exempt'
        ? []
        : [
            {
              charge_type: 'On Net Total',
              account_head: s.vat_account,
              description: t.vatLabel,
              rate: 12,
              included_in_print_rate: vatMode === 'vat_inc' ? 1 : 0,
              tax_amount: t.vatAmt,
            },
          ],
    net_total: t.subtotal,
    total_taxes_and_charges: t.vatAmt,
    grand_total: t.grandTotal,
    payments: payList,
  };
}
