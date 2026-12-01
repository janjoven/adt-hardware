import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { usePosActions } from '../../hooks/actions';
import { qk, useCurrency, useItems, useSettings } from '../../hooks/data';
import { useIsManager } from '../../hooks/session';
import { api, type Item, type Settings } from '../../lib/api';
import { CURRENCY, type Currency, fmtQty, formatMoney, fromDisplayRate, qtyStep, round2, toDisplayRate } from '../../lib/money';
import { buildItemDocPayload } from '../../lib/payloads';
import { usePos } from '../../store/pos';
import { Barcode, JsonPre } from '../ui/bits';
import { CloseX, Modal } from '../ui/Modal';
import { copyToClipboard, showToast } from '../ui/toast';

export function ItemDetailModal() {
  const { data: items = [] } = useItems();
  const { data: settings } = useSettings();
  const code = usePos((s) => s.detailItemCode);
  const item = items.find((i) => i.item_code === code);
  if (!item || !settings) return null;
  // Keyed so qty / edit state resets when a different item opens.
  return <ItemDetail key={item.item_code} item={item} settings={settings} />;
}

function ItemDetail({ item, settings }: { item: Item; settings: Settings }) {
  const cur = useCurrency();
  const closeModal = usePos((s) => s.closeModal);
  const { addItemToCart } = usePosActions();
  const [editing, setEditing] = useState(false);
  const isManager = useIsManager();
  const [showJson, setShowJson] = useState(false);
  const step = qtyStep(item.stock_uom);
  const [qty, setQty] = useState('1');

  const sell = toDisplayRate(item.standard_rate, cur);
  const cost = toDisplayRate(item.valuation_rate || 0, cur);
  const profit = round2(sell - cost);
  const pct = sell > 0 ? round2((profit / sell) * 100) : 0;
  const vatNet = round2(sell / 1.12);
  const vatAmt = round2(sell - vatNet);

  const reorder = item.reorder_level ?? 10;
  const fillPct = Math.min(100, Math.max(0, Math.round((item.actual_qty / Math.max(reorder * 4, 40)) * 100)));
  const stock =
    item.actual_qty <= 0
      ? { label: 'OUT OF STOCK', badge: '#DC2626', bar: 'var(--crimson)', width: 0 }
      : item.actual_qty <= reorder
        ? { label: 'LOW STOCK', badge: '#D97706', bar: 'var(--amber)', width: Math.max(14, fillPct) }
        : { label: 'IN STOCK', badge: '#059669', bar: 'var(--emerald)', width: Math.max(28, fillPct) };

  const payload = buildItemDocPayload(item, settings);
  const isOos = item.actual_qty <= 0;
  const bump = (d: number) => setQty(String(round2((Number(qty) || 0) + d)));

  function addToCart() {
    addItemToCart(item.item_code, Number(qty) || 1);
    closeModal();
  }

  return (
    <Modal size="4xl" label={`Item details: ${item.item_name}`}>
      <div className="px-5 py-3.5 text-white border-b border-hdr-line flex items-start justify-between gap-3 bg-brand-header">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-mono-num text-xs font-bold px-2 py-0.5 rounded bg-hdr-field text-[#FACC15] border border-hdr-border">
              {item.item_code}
            </span>
            <span className="text-xs font-bold px-2 py-0.5 rounded bg-brand text-white">{item.brand || 'Generic'}</span>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-brand-deep text-hdr-muted">{item.item_group}</span>
            <span className="font-mono-num text-[10px] font-bold px-2 py-0.5 rounded text-white" style={{ backgroundColor: stock.badge }}>
              {stock.label}
            </span>
          </div>
          <h2 className="font-bold text-base sm:text-lg tracking-tight text-white mt-1.5 truncate">{item.item_name}</h2>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isManager && (
            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className="tactile btn-brand px-3 py-1.5 rounded text-xs font-bold cursor-pointer"
            >
              Edit Item
            </button>
          )}
          <CloseX />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-5 space-y-4 blueprint-canvas">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-7 surface border border-crisp rounded-md p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-wider font-bold ink-muted">Pricing, Margin &amp; 12% VAT Breakdown</span>
              <span className="font-mono-num text-[10px] font-bold px-2 py-0.5 rounded surface-2 border border-crisp ink-primary">
                Per {item.stock_uom}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div className="p-2.5 rounded surface-2 border border-crisp">
                <div className="text-[10px] uppercase font-bold ink-muted">Selling Rate</div>
                <div className="font-mono-num text-lg font-bold ink-primary mt-0.5">{formatMoney(sell, cur)}</div>
              </div>
              <div className="p-2.5 rounded surface-2 border border-crisp">
                <div className="text-[10px] uppercase font-bold ink-muted">Valuation Cost</div>
                <div className="font-mono-num text-base font-bold ink-secondary mt-0.5">{formatMoney(cost, cur)}</div>
              </div>
              <div className="p-2.5 rounded border border-[#059669]/30" style={{ backgroundColor: 'var(--emerald-soft)' }}>
                <div className="text-[10px] uppercase font-bold" style={{ color: 'var(--emerald)' }}>
                  Gross Profit
                </div>
                <div className="font-mono-num text-sm font-bold mt-0.5" style={{ color: 'var(--emerald)' }}>
                  {formatMoney(profit, cur)} ({pct}%)
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-2 border-t border-crisp text-xs">
              <div className="flex justify-between px-2.5 py-1.5 rounded surface-2 border border-crisp">
                <span className="ink-muted">VATable Net (Excl. 12%)</span>
                <span className="font-mono-num font-bold ink-primary">{formatMoney(vatNet, cur)}</span>
              </div>
              <div className="flex justify-between px-2.5 py-1.5 rounded surface-2 border border-crisp">
                <span className="ink-muted">12% VAT Component</span>
                <span className="font-mono-num font-bold ink-primary">{formatMoney(vatAmt, cur)}</span>
              </div>
            </div>
          </div>

          <div className="md:col-span-5 surface border border-crisp rounded-md p-4 flex flex-col justify-between gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-wider font-bold ink-muted">EAN-13 Barcode</span>
              <span
                className="font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded"
                style={
                  item.erp_sync_status === 'Synced'
                    ? { background: 'var(--emerald-soft)', color: 'var(--emerald)' }
                    : { background: 'var(--amber-soft)', color: 'var(--amber)' }
                }
              >
                {item.erp_sync_status}
              </span>
            </div>
            <div className="bg-white border border-crisp rounded p-2.5 flex flex-col items-center justify-center">
              <div className="w-full flex justify-center overflow-hidden">
                <Barcode code={item.barcode} />
              </div>
              <div className="font-mono-num text-xs font-bold tracking-[0.2em] text-on-yellow mt-1">{item.barcode ?? '—'}</div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => copyToClipboard(item.item_code)}
                className="tactile px-2.5 py-1.5 rounded border border-strong surface-2 hover:border-brand font-mono-num text-[11px] font-bold ink-primary cursor-pointer"
              >
                Copy SKU
              </button>
              <button
                type="button"
                disabled={!item.barcode}
                onClick={() => item.barcode && copyToClipboard(item.barcode)}
                className="tactile px-2.5 py-1.5 rounded border border-strong surface-2 hover:border-brand font-mono-num text-[11px] font-bold ink-primary cursor-pointer disabled:opacity-45"
              >
                Copy Barcode
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-6 surface border border-crisp rounded-md p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-wider font-bold ink-muted">Inventory &amp; Warehouse Bin</span>
              <span className="font-mono-num text-[10px] font-semibold ink-muted">
                Reorder Level:{' '}
                <strong className="ink-primary">
                  {fmtQty(reorder)} {item.stock_uom}
                </strong>
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <div>
                <span className="font-mono-num text-2xl font-bold ink-primary">{fmtQty(item.actual_qty)}</span>
                <span className="font-mono-num text-xs font-bold ink-muted ml-1">{item.stock_uom}</span>
              </div>
              <div className="text-right">
                <div className="text-[10px] uppercase font-bold ink-muted">Warehouse / Rack Bin</div>
                <div className="font-mono-num text-xs font-bold text-accent">
                  {settings.warehouse} / {item.bin_location || 'Aisle A-01'}
                </div>
              </div>
            </div>
            <div
              className="w-full h-2.5 rounded-full surface-2 border border-crisp overflow-hidden"
              role="progressbar"
              aria-label="Stock level"
              aria-valuenow={stock.width}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div className="h-full rounded-full transition-all duration-300" style={{ width: `${stock.width}%`, backgroundColor: stock.bar }} />
            </div>
          </div>

          <div className="md:col-span-6 surface border border-crisp rounded-md p-4 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-wider font-bold ink-muted">Technical Specifications &amp; Description</span>
              <button
                type="button"
                onClick={() => setShowJson((v) => !v)}
                className="font-mono-num text-[11px] font-bold text-accent hover:underline cursor-pointer"
              >
                {'{ }'} ERPNext JSON
              </button>
            </div>
            <p className="text-xs leading-relaxed ink-primary flex-1">{item.description || 'Standard hardware specification.'}</p>
          </div>
        </div>

        {editing && <EditForm item={item} cur={cur} settings={settings} onDone={() => setEditing(false)} />}

        {showJson && (
          <div className="surface border border-crisp rounded-md overflow-hidden">
            <div className="px-3.5 py-2 border-b border-crisp surface-2 flex items-center justify-between text-xs">
              <span className="font-mono-num font-bold ink-primary">ERPNext Item DocType JSON</span>
              <button
                type="button"
                onClick={() => copyToClipboard(JSON.stringify(payload, null, 2))}
                className="tactile px-2.5 py-1 rounded border border-strong surface font-mono-num text-[11px] font-bold ink-primary cursor-pointer"
              >
                Copy JSON
              </button>
            </div>
            <JsonPre value={payload} className="p-3.5 text-[11px] overflow-auto max-h-52 blueprint-canvas" />
          </div>
        )}
      </div>

      <div className="px-5 py-3 border-t border-crisp surface-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-bold ink-secondary mr-1">Qty:</span>
          <div className="flex items-center border border-strong rounded surface">
            <button
              type="button"
              aria-label="Decrease quantity"
              onClick={() => setQty(String(Math.max(step, round2((Number(qty) || 1) - step))))}
              className="px-2.5 py-1.5 text-sm font-bold ink-primary cursor-pointer"
            >
              &minus;
            </button>
            <input
              id="dtQtyInput"
              type="number"
              aria-label="Quantity to add"
              min={0.5}
              step={step}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="w-16 bg-transparent text-center font-mono-num text-sm font-bold ink-primary py-1"
            />
            <button type="button" aria-label="Increase quantity" onClick={() => bump(step)} className="px-2.5 py-1.5 text-sm font-bold ink-primary cursor-pointer">
              +
            </button>
          </div>
          {[1, 5, 10].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => bump(n)}
              className="tactile px-2 py-1.5 rounded border border-crisp surface font-mono-num text-xs font-bold text-accent cursor-pointer"
            >
              +{n}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={closeModal} className="px-3.5 py-2 rounded border border-crisp surface text-xs font-bold ink-secondary cursor-pointer">
            Close (Esc)
          </button>
          <button
            id="dtAddToCartBtn"
            type="button"
            disabled={isOos}
            onClick={addToCart}
            className="tactile btn-yellow px-5 py-2 rounded text-xs font-bold flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shadow-sm"
          >
            <span>Add to Cart</span>
            <kbd className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-hdr-kbd text-[#FACC15]">Enter</kbd>
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Inline edit → PATCH /api/v1/items/{code}; the server queues the ERPNext PUT. */
function EditForm({ item, cur, settings, onDone }: { item: Item; cur: Currency; settings: Settings; onDone: () => void }) {
  const qc = useQueryClient();
  const set = usePos((s) => s.set);
  const [f, setF] = useState({
    rate: String(toDisplayRate(item.standard_rate, cur)),
    cost: String(toDisplayRate(item.valuation_rate || 0, cur)),
    stock: fmtQty(item.actual_qty),
    bin: item.bin_location || '',
    desc: item.description || '',
  });
  const save = useMutation({
    mutationFn: () =>
      api.updateItem(item.item_code, {
        standard_rate: fromDisplayRate(f.rate, cur),
        valuation_rate: fromDisplayRate(f.cost, cur),
        actual_qty: Number(f.stock) || 0,
        bin_location: f.bin.trim(),
        description: f.desc.trim(),
      }),
    onSuccess: (updated) => {
      qc.setQueryData<Item[]>(qk.items, (old) => old?.map((i) => (i.item_code === updated.item_code ? updated : i)));
      qc.invalidateQueries({ queryKey: qk.syncJobs });
      set({ lastItemPayload: buildItemDocPayload(updated, settings) });
      onDone();
      showToast(`Saved ${updated.item_code} · ERPNext update queued.`, 'success');
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const input = 'w-full surface-2 border border-crisp rounded px-2.5 py-1.5 font-mono-num ink-primary';
  const sym = CURRENCY[cur].sym;
  return (
    <form
      id="dtEditForm"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
      className="surface border-2 border-brand rounded-md p-4 space-y-3 text-xs"
    >
      <div className="flex items-center justify-between border-b border-crisp pb-2">
        <span className="font-bold ink-primary">
          Edit Item &amp; Sync (<span className="font-mono-num text-accent">PUT /api/resource/Item/{'{item_code}'}</span>)
        </span>
        <button type="button" onClick={onDone} className="text-xs font-bold ink-muted cursor-pointer">
          Cancel
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        <Field label={`Selling Rate (${sym})`}>
          <input type="number" step="0.01" min="0.01" required value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} className={`${input} font-bold text-right`} />
        </Field>
        <Field label={`Valuation Cost (${sym})`}>
          <input type="number" step="0.01" min="0" value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} className={`${input} text-right`} />
        </Field>
        <Field label="Stock Qty">
          <input type="number" step="0.5" min="0" required value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value })} className={`${input} font-bold text-right`} />
        </Field>
        <Field label="Rack / Bin Location">
          <input type="text" maxLength={40} value={f.bin} onChange={(e) => setF({ ...f, bin: e.target.value })} className={input} />
        </Field>
        <div className="sm:col-span-4">
          <Field label="Technical Description">
            <textarea rows={2} value={f.desc} onChange={(e) => setF({ ...f, desc: e.target.value })} className="w-full surface-2 border border-crisp rounded px-2.5 py-1.5 ink-primary resize-none" />
          </Field>
        </div>
      </div>
      <div className="flex justify-end">
        <button type="submit" disabled={save.isPending} className="tactile btn-yellow px-4 py-2 rounded text-xs font-bold cursor-pointer disabled:opacity-45">
          {save.isPending ? 'Saving…' : 'Save & Queue PUT to ERPNext'}
        </button>
      </div>
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block font-bold mb-1 ink-secondary">{label}</span>
      {children}
    </label>
  );
}
