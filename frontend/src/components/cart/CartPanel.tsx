import { useEffect, useState } from 'react';
import { usePosActions } from '../../hooks/actions';
import { useCart, useCurrency, useCustomers, useSelectedCustomer } from '../../hooks/data';
import { CURRENCY, fmtQty, formatMoney, qtyStep, round2 } from '../../lib/money';
import type { DiscountType, VatMode } from '../../lib/totals';
import { usePos } from '../../store/pos';
import { CartIcon, EyeIcon } from '../ui/icons';

export function CartPanel() {
  return (
    <aside className="w-full lg:w-[38%] h-[46%] lg:h-full flex flex-col surface overflow-hidden">
      <CustomerBar />
      <CartList />
      <TotalsBox />
      <CartActions />
    </aside>
  );
}

function CustomerBar() {
  const { data: customers = [] } = useCustomers();
  const customer = useSelectedCustomer();
  const refNote = usePos((s) => s.orderRefNote);
  const set = usePos((s) => s.set);
  return (
    <div className="px-3.5 py-2.5 border-b border-crisp shrink-0">
      <div className="flex items-center justify-between mb-1">
        <span className="text-[10px] uppercase tracking-wider font-bold ink-muted">Customer (ERPNext DocType)</span>
        <div className="flex items-center gap-1.5 font-mono-num text-[10px]">
          {customer && customer.credit_limit > 0 && (
            <span
              className="px-1.5 py-0.5 rounded font-bold"
              title={`Balance ${formatMoney(customer.balance, 'PHP')} of ${formatMoney(customer.credit_limit, 'PHP')} limit`}
              style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}
            >
              Credit {formatMoney(customer.available_credit, 'PHP')}
            </span>
          )}
          <span className="px-1.5 py-0.5 rounded surface-2 border border-crisp ink-secondary font-semibold">
            {customer?.price_list ?? '—'}
          </span>
          <span className="px-1.5 py-0.5 rounded bg-hdr-kbd text-[#FACC15] font-bold">{customer?.terms ?? '—'}</span>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <select
          aria-label="Select Customer"
          value={customer?.name ?? ''}
          onChange={(e) => set({ customerName: e.target.value })}
          className="flex-1 min-w-0 surface-2 border border-crisp rounded px-2.5 py-1.5 text-xs font-bold ink-primary cursor-pointer"
        >
          {customers.map((c) => (
            <option key={c.name} value={c.name}>
              {c.name}
              {c.balance > 0 ? ` (owes ${formatMoney(c.balance, 'PHP')})` : ''}
            </option>
          ))}
        </select>
        <button
          type="button"
          title="Register new customer"
          aria-label="Register new customer"
          onClick={() => set({ editCustomerName: null, modal: 'customer' })}
          className="tactile shrink-0 whitespace-nowrap px-2 py-1.5 rounded border border-crisp surface-2 text-xs font-bold ink-primary cursor-pointer"
        >
          + New
        </button>
        {customer && !customer.is_default && (
          <button
            type="button"
            title="Credit account, balance and payments"
            onClick={() => set({ editCustomerName: customer.name, modal: 'account' })}
            className="tactile shrink-0 whitespace-nowrap px-2 py-1.5 rounded border border-crisp surface-2 text-xs font-bold ink-primary cursor-pointer"
          >
            Account
          </button>
        )}
        <input
          type="text"
          aria-label="PO number or site reference"
          placeholder="PO # / Site Ref..."
          value={refNote}
          onChange={(e) => set({ orderRefNote: e.target.value })}
          className="w-28 sm:w-32 shrink-0 surface border border-crisp rounded px-2 py-1.5 text-[11px] ink-primary placeholder:text-[var(--ink-muted)]"
        />
      </div>
    </div>
  );
}

function CartList() {
  const { lines, units } = useCart();
  const cur = useCurrency();
  const { adjustCartQty, setCartQty, removeLine, openItemDetail } = usePosActions();

  return (
    <>
      <div className="px-3.5 py-1.5 border-b border-crisp surface-2 flex items-center justify-between text-[10px] uppercase tracking-wider font-bold ink-secondary shrink-0">
        <span>
          Active Cart (<span className="font-mono-num ink-primary">{fmtQty(units)}</span> units)
        </span>
        <span className="font-mono-num">Qty / Line Total</span>
      </div>

      <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-crisp)]">
        {lines.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 ink-muted">
            <div className="w-10 h-10 rounded-full surface-2 flex items-center justify-center mb-2 text-brand">
              <CartIcon size={19} />
            </div>
            <div className="text-xs font-bold ink-primary">Cart is Empty</div>
            <p className="text-[11px] mt-0.5 max-w-[230px]">
              Press <span className="font-mono-num font-bold">F2</span> to search/scan, click{' '}
              <span className="font-mono-num font-bold">+ Add</span>, or press{' '}
              <span className="font-mono-num font-bold">Enter</span> on a highlighted item.
            </p>
          </div>
        ) : (
          lines.map((line) => (
            <div key={line.item_code} className="px-3.5 py-2.5 flex flex-col gap-1.5 hover:bg-[var(--bg-hover)]">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-xs truncate ink-primary">{line.item_name}</span>
                    <button
                      type="button"
                      title="View Full Item Details"
                      aria-label={`View ${line.item_name}`}
                      onClick={() => openItemDetail(line.item_code)}
                      className="p-0.5 rounded hover:bg-brand-soft text-accent cursor-pointer shrink-0"
                    >
                      <EyeIcon size={12} />
                    </button>
                  </div>
                  <div className="font-mono-num text-[10px] ink-muted">
                    {line.item_code} &middot; {formatMoney(line.rate, cur)} / {line.uom}
                  </div>
                </div>
                <span className="font-mono-num text-xs font-bold ink-primary shrink-0">
                  {formatMoney(round2(line.qty * line.rate), cur)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <div className="flex items-center border border-crisp rounded surface-2">
                    <button
                      type="button"
                      aria-label="Decrease quantity"
                      onClick={() => adjustCartQty(line.item_code, -1)}
                      className="px-2 py-0.5 text-xs font-bold ink-primary cursor-pointer"
                    >
                      &minus;
                    </button>
                    <QtyInput
                      qty={line.qty}
                      step={qtyStep(line.uom)}
                      label={`Quantity of ${line.item_name}`}
                      onChange={(q) => setCartQty(line.item_code, q)}
                    />
                    <button
                      type="button"
                      aria-label="Increase quantity"
                      onClick={() => adjustCartQty(line.item_code, 1)}
                      className="px-2 py-0.5 text-xs font-bold ink-primary cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => adjustCartQty(line.item_code, 5)}
                    className="tactile px-1.5 py-0.5 rounded border border-strong surface-2 font-mono-num text-[10px] font-bold text-accent cursor-pointer"
                  >
                    +5
                  </button>
                </div>
                <button
                  type="button"
                  title="Remove Item"
                  aria-label={`Remove ${line.item_name}`}
                  onClick={() => removeLine(line.item_code)}
                  className="px-1.5 text-sm font-bold ink-muted hover:text-[#DC2626] cursor-pointer"
                >
                  &times;
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </>
  );
}

/** Keeps a draft string so partial input ("7.") isn't clobbered; resyncs on blur or external change. */
function QtyInput({ qty, step, label, onChange }: { qty: number; step: number; label: string; onChange: (q: number) => void }) {
  const [draft, setDraft] = useState(fmtQty(qty));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(fmtQty(qty));
  }, [qty, focused]);
  return (
    <input
      type="number"
      min={0.1}
      step={step}
      aria-label={label}
      value={draft}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        setDraft(fmtQty(qty));
      }}
      onChange={(e) => {
        setDraft(e.target.value);
        const v = Number(e.target.value);
        if (e.target.value !== '' && v > 0) onChange(v);
      }}
      className="w-12 bg-transparent text-center font-mono-num text-xs font-bold ink-primary py-0.5"
    />
  );
}

function TotalsBox() {
  const { totals: t } = useCart();
  const cur = useCurrency();
  const vatMode = usePos((s) => s.vatMode);
  const discountVal = usePos((s) => s.discountVal);
  const discountType = usePos((s) => s.discountType);
  const set = usePos((s) => s.set);

  return (
    <div className="border-t border-crisp px-3.5 py-2.5 surface-2 shrink-0 space-y-2">
      <div className="grid grid-cols-12 gap-2 items-end">
        <div className="col-span-7">
          <label htmlFor="vatModeSelect" className="block text-[10px] uppercase tracking-wider font-bold ink-muted mb-0.5">
            VAT Tax Mode
          </label>
          <select
            id="vatModeSelect"
            value={vatMode}
            onChange={(e) => set({ vatMode: e.target.value as VatMode })}
            className="w-full surface border border-crisp rounded px-2 py-1.5 text-[11px] font-semibold ink-primary cursor-pointer"
          >
            <option value="vat_inc">12% VAT Inclusive</option>
            <option value="vat_exc">12% VAT Exclusive</option>
            <option value="vat_exempt">VAT Exempt (0%)</option>
          </select>
        </div>
        <div className="col-span-5">
          <label htmlFor="discountValInput" className="block text-[10px] uppercase tracking-wider font-bold ink-muted mb-0.5">
            Order Discount
          </label>
          <div className="flex items-center">
            <input
              id="discountValInput"
              type="number"
              min={0}
              step={0.5}
              value={discountVal}
              onChange={(e) => set({ discountVal: Math.max(0, Number(e.target.value) || 0) })}
              className="w-full surface border border-crisp rounded-l px-2 py-1.5 font-mono-num text-[11px] font-bold ink-primary text-right"
            />
            <select
              aria-label="Discount Type"
              value={discountType}
              onChange={(e) => set({ discountType: e.target.value as DiscountType })}
              className="surface border border-l-0 border-crisp rounded-r px-1.5 py-1.5 font-mono-num text-[11px] font-bold ink-primary cursor-pointer"
            >
              <option value="pct">%</option>
              <option value="amt">{CURRENCY[cur].sym}</option>
            </select>
          </div>
        </div>
      </div>

      <div className="space-y-1 pt-1.5 border-t border-crisp text-xs">
        <Row label="Subtotal (Net of VAT)" value={formatMoney(t.subtotal, cur)} />
        {t.discountAmt > 0 && (
          <div className="flex justify-between font-semibold" style={{ color: 'var(--amber)' }}>
            <span>Order Discount</span>
            <span className="font-mono-num">-{formatMoney(t.discountAmt, cur)}</span>
          </div>
        )}
        <Row label={t.vatLabel} value={formatMoney(t.vatAmt, cur)} />
        <div className="flex justify-between items-baseline pt-1.5 border-t border-strong">
          <span className="text-sm font-bold uppercase tracking-tight ink-primary">Grand Total</span>
          <span className="font-mono-num text-2xl font-bold tracking-tight ink-primary">{formatMoney(t.grandTotal, cur)}</span>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between ink-secondary">
      <span>{label}</span>
      <span className="font-mono-num font-semibold">{value}</span>
    </div>
  );
}

function CartActions() {
  const empty = usePos((s) => s.cart.length === 0);
  const { holdCurrentCart, clearCart, openPayment } = usePosActions();
  return (
    <div className="p-3 border-t border-crisp surface flex items-center gap-2 shrink-0">
      <button
        type="button"
        disabled={empty}
        onClick={holdCurrentCart}
        className="tactile px-3 py-2.5 rounded border border-strong surface hover:bg-[var(--bg-surface-2)] text-xs font-bold flex items-center gap-1 cursor-pointer ink-primary disabled:opacity-45 disabled:cursor-not-allowed"
      >
        <span>Hold</span>
        <kbd className="font-mono-num text-[10px] px-1 rounded surface-2 ink-secondary">F6</kbd>
      </button>
      <button
        type="button"
        onClick={clearCart}
        className="tactile px-3 py-2.5 rounded border border-crisp surface hover:border-[#DC2626] text-xs font-bold ink-secondary hover:text-[#DC2626] cursor-pointer"
      >
        Clear
      </button>
      <button
        type="button"
        disabled={empty}
        onClick={openPayment}
        className="tactile btn-yellow flex-1 py-2.5 px-4 rounded font-bold text-sm flex items-center justify-between cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shadow-sm"
      >
        <span>CHECKOUT / PAY</span>
        <kbd className="font-mono-num text-[11px] px-1.5 py-0.5 rounded bg-hdr-kbd text-[#FACC15]">F9</kbd>
      </button>
    </div>
  );
}
