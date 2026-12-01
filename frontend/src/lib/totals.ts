/**
 * Port of the legacy calculateTotals() (PH 12% VAT). Parity with the original is tested
 * against backend/tests/fixtures/legacy_totals_cases.json, the same fixture the Python port uses.
 * The server recomputes totals on submit; this is for live display.
 */
import { round2 } from './money';

export type VatMode = 'vat_inc' | 'vat_exc' | 'vat_exempt';
export type DiscountType = 'pct' | 'amt';

export interface Totals {
  lineSum: number;
  discountAmt: number;
  subtotal: number;
  vatAmt: number;
  grandTotal: number;
  vatLabel: string;
}

export interface TotalsInput {
  lines: { qty: number; rate: number }[];
  vatMode: VatMode;
  discountVal: number;
  discountType: DiscountType;
}

export function calculateTotals({ lines, vatMode, discountVal, discountType }: TotalsInput): Totals {
  const lineSum = lines.reduce((s, l) => s + round2(l.qty * l.rate), 0);
  const discIn = Math.max(0, Number(discountVal) || 0);
  const discountAmt =
    discountType === 'pct' ? round2(lineSum * (Math.min(100, discIn) / 100)) : round2(Math.min(lineSum, discIn));
  const afterDisc = round2(Math.max(0, lineSum - discountAmt));

  let subtotal = afterDisc;
  let vatAmt = 0;
  let grandTotal = afterDisc;
  let vatLabel = 'VAT Exempt (0%)';

  if (vatMode === 'vat_inc') {
    subtotal = round2(afterDisc / 1.12);
    vatAmt = round2(afterDisc - subtotal);
    grandTotal = afterDisc;
    vatLabel = 'PH 12% VAT (Inclusive)';
  } else if (vatMode === 'vat_exc') {
    subtotal = afterDisc;
    vatAmt = round2(afterDisc * 0.12);
    grandTotal = round2(afterDisc + vatAmt);
    vatLabel = 'PH 12% VAT (Exclusive)';
  }

  return { lineSum: round2(lineSum), discountAmt, subtotal, vatAmt, grandTotal, vatLabel };
}
