import type { Item } from '../../lib/api';
import { barcodeBars } from '../../lib/barcode';
import { highlightJson } from '../../lib/json';
import { fmtQty } from '../../lib/money';

export function JsonPre({ value, className = '' }: { value: unknown; className?: string }) {
  // highlightJson HTML-escapes the JSON before adding <span> tags, so this is safe.
  return <pre className={`font-mono-num ${className}`} dangerouslySetInnerHTML={{ __html: highlightJson(value) }} />;
}

export function Barcode({ code }: { code: string | null }) {
  const { width, rects } = barcodeBars(code);
  return (
    <svg width={width} height={42} viewBox={`0 0 ${width} 42`} role="img" aria-label={`Barcode ${code ?? ''}`}>
      {rects.map((r, i) => (
        <rect key={i} x={r.x} y={0} width={r.w} height={40} fill="#0A2540" />
      ))}
    </svg>
  );
}

/** Legacy getStockBadge(): OUT / amber at or below reorder level / green. */
export function StockBadge({ item }: { item: Item }) {
  const base = 'font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded';
  if (item.actual_qty <= 0)
    return (
      <span className={base} style={{ background: 'var(--crimson-soft)', color: 'var(--crimson)' }}>
        OUT
      </span>
    );
  const low = item.actual_qty <= (item.reorder_level ?? 10);
  return (
    <span
      className={base}
      style={
        low
          ? { background: 'var(--amber-soft)', color: 'var(--amber)' }
          : { background: 'var(--emerald-soft)', color: 'var(--emerald)' }
      }
    >
      {fmtQty(item.actual_qty)} {item.stock_uom}
    </span>
  );
}

export function Kbd({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <kbd className={`font-mono-num ${className}`}>{children}</kbd>;
}
