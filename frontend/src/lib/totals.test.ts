import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { calculateTotals, type DiscountType, type VatMode } from './totals';

interface Case {
  name: string;
  cart: { qty: number; rate: number }[];
  vatMode: VatMode;
  discountVal: number;
  discountType: DiscountType;
  expected: Record<string, number | string>;
}

// Shared with the Python parity test; generated from the legacy page's calculateTotals().
const cases: Case[] = JSON.parse(
  readFileSync(resolve(__dirname, '../../../backend/tests/fixtures/legacy_totals_cases.json'), 'utf-8'),
);

describe('calculateTotals matches the legacy page', () => {
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    expect(
      calculateTotals({ lines: c.cart, vatMode: c.vatMode, discountVal: c.discountVal, discountType: c.discountType }),
    ).toEqual(c.expected);
  });
});
