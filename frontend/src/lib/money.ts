/** Ported from the legacy CURRENCY / round2 / toDisplayRate / formatMoney helpers. */

export type Currency = 'PHP' | 'USD';

export const CURRENCY: Record<Currency, { sym: string; mult: number; denoms: number[] }> = {
  PHP: { sym: '₱', mult: 1, denoms: [500, 1000, 2000, 5000] },
  USD: { sym: '$', mult: 0.018, denoms: [20, 50, 100, 200] },
};

export const round2 = (n: unknown): number => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;

/** Base currency (PHP) → display currency. */
export const toDisplayRate = (php: unknown, cur: Currency): number => round2(Number(php || 0) * CURRENCY[cur].mult);

/** Display currency → base currency (PHP). */
export const fromDisplayRate = (disp: unknown, cur: Currency): number => round2(Number(disp || 0) / CURRENCY[cur].mult);

export const formatMoney = (amt: unknown, cur: Currency): string =>
  `${CURRENCY[cur].sym}${Number(amt || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Decimal-UOM items step by 0.5 (wire by the meter, nails by the kg). */
export const qtyStep = (uom: string): number => (['Kg', 'Meter'].includes(uom) ? 0.5 : 1);

/** Trim float noise for display of quantities (e.g. 7.35 not 7.3500000001). */
export const fmtQty = (q: number): string => String(Math.round(q * 1000) / 1000);
