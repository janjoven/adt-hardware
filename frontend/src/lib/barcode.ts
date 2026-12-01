/** Decorative barcode bars, ported from legacy buildBarcodeSVG(). Not a scannable symbology. */
export interface Bars {
  width: number;
  rects: { x: number; w: number }[];
}

export function barcodeBars(code: string | null | undefined): Bars {
  const clean = String(code || '4800000000000');
  let x = 4;
  const rects: Bars['rects'] = [];
  for (let i = 0; i < clean.length; i++) {
    const d = clean.charCodeAt(i) % 10;
    const w1 = (d % 3) + 1;
    const g1 = ((d + 1) % 2) + 1;
    const w2 = ((d + 2) % 2) + 1;
    const g2 = ((d + 3) % 2) + 1.5;
    rects.push({ x, w: w1 });
    x += w1 + g1;
    rects.push({ x, w: w2 });
    x += w2 + g2;
  }
  return { width: Math.max(168, Math.ceil(x + 4)), rects };
}
