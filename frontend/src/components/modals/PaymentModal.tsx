import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { qk, useCart, useCurrency, useSelectedCustomer } from '../../hooks/data';
import { api } from '../../lib/api';
import { CURRENCY, formatMoney, round2 } from '../../lib/money';
import { CREDIT_MODE, MONEY_MODES, type PaymentRow } from '../../lib/payloads';
import { uuid4 } from '../../lib/uuid';
import { usePos } from '../../store/pos';
import { Modal, ModalHeader } from '../ui/Modal';
import { showToast } from '../ui/toast';

export function PaymentModal() {
  const { totals, lines } = useCart();
  const cur = useCurrency();
  const customer = useSelectedCustomer();
  const qc = useQueryClient();
  // One id per checkout attempt: resubmitting after a network error can't create a second sale.
  const [clientUuid] = useState(uuid4);
  const canCharge = !!customer && customer.credit_limit > 0 && !customer.is_default && cur === 'PHP';
  const modes = canCharge ? [...MONEY_MODES, CREDIT_MODE] : MONEY_MODES;
  const rows = usePos((s) => s.paymentRows);
  const set = usePos((s) => s.set);
  const close = usePos((s) => s.closeModal);
  const due = totals.grandTotal;

  // Legacy openPaymentModal(): start with one Cash row for the exact amount due.
  useEffect(() => {
    usePos.getState().set({ paymentRows: [{ mode: 'Cash', amount: due, reference: '' }] });
    // Only on open; later total changes are not possible while the modal is up.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setRows = (next: PaymentRow[]) => set({ paymentRows: next });
  const patchRow = (idx: number, patch: Partial<PaymentRow>) => setRows(rows.map((r, i) => (i === idx ? { ...r, ...patch } : r)));

  const tendered = round2(rows.reduce((s, r) => s + (Number(r.amount) || 0), 0));
  const diff = round2(tendered - due);
  const c = CURRENCY[cur];
  const charged = round2(rows.filter((r) => r.mode === CREDIT_MODE).reduce((s, r) => s + (Number(r.amount) || 0), 0));
  const overLimit = canCharge && charged > (customer?.available_credit ?? 0);

  function chargeRest() {
    const others = rows.filter((r) => r.mode !== CREDIT_MODE);
    const paid = round2(others.reduce((s, r) => s + (Number(r.amount) || 0), 0));
    const rest = round2(Math.max(0, due - paid));
    setRows([...others.filter((r) => Number(r.amount) > 0), { mode: CREDIT_MODE, amount: rest, reference: '' }]);
  }

  const submitSale = useMutation({
    mutationFn: () =>
      api.checkout({
        client_uuid: clientUuid,
        customer: customer?.name ?? '',
        lines: lines.map((l) => ({ item_code: l.item_code, qty: l.qty })),
        vat_mode: usePos.getState().vatMode,
        discount_type: usePos.getState().discountType,
        discount_val: Number(usePos.getState().discountVal) || 0,
        ref_note: usePos.getState().orderRefNote,
        payments: rows.filter((r) => Number(r.amount) > 0).map((r) => ({ mode: r.mode, amount: round2(Number(r.amount)), reference: r.reference })),
      }),
    onSuccess: (inv) => {
      qc.invalidateQueries({ queryKey: qk.items });
      qc.invalidateQueries({ queryKey: qk.customers });
      qc.invalidateQueries({ queryKey: qk.syncJobs });
      usePos.getState().set({
        cart: [],
        orderRefNote: '',
        discountVal: 0,
        paymentRows: [{ mode: 'Cash', amount: 0, reference: '' }],
        lastInvoice: inv,
        modal: 'receipt',
      });
      showToast(
        inv.credit_amount > 0
          ? `${inv.id} saved · ${formatMoney(inv.credit_amount, cur)} charged to ${inv.customer}`
          : `${inv.id} saved · change ${formatMoney(inv.change_due, cur)}`,
        'success',
      );
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  function quickCash(val: number) {
    setRows(rows.map((r, i) => (i === 0 ? { ...r, mode: 'Cash', amount: val } : r)));
  }


  return (
    <Modal size="lg" label="Split-Payment Checkout">
      <ModalHeader
        title="Split-Payment Checkout"
        sub={
          <>
            ERPNext <span className="font-mono-num">Sales Invoice Payment</span> Allocation
          </>
        }
      />
      <div className="p-5 overflow-y-auto space-y-4">
        <div className="p-3.5 rounded border-2 border-brand surface-2 flex items-center justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-wider font-bold ink-muted">Total Payable</div>
            <div className="text-xs font-bold ink-primary mt-0.5">
              {customer?.name} &middot; {customer?.terms}
            </div>
          </div>
          <div className="font-mono-num text-2xl font-bold ink-primary">{formatMoney(due, cur)}</div>
        </div>

        {!canCharge && (
          <div className="px-3 py-2 rounded border border-dashed border-crisp text-[11px] ink-muted">
            {customer && !customer.is_default && customer.credit_limit <= 0
              ? `${customer.name} has no credit limit. Set one in Account → Edit customer to allow Charge to Account.`
              : cur !== 'PHP'
                ? 'Charge to Account is available in PHP only.'
                : 'Charge to Account: pick a customer with a credit limit (register one with + New next to the customer list).'}
          </div>
        )}
        {canCharge && customer && (
          <div className="p-3 rounded border border-crisp surface-2 flex items-center justify-between gap-2 text-xs">
            <div className="font-mono-num text-[11px] ink-secondary">
              Credit available <strong className="ink-primary">{formatMoney(customer.available_credit, cur)}</strong>
              {' '}&middot; balance {formatMoney(customer.balance, cur)} of {formatMoney(customer.credit_limit, cur)}
            </div>
            <button type="button" onClick={chargeRest} className="tactile px-2.5 py-1 rounded border border-strong surface text-[11px] font-bold ink-primary cursor-pointer shrink-0">
              Charge balance to account
            </button>
          </div>
        )}

        <div>
          <div className="text-[10px] uppercase tracking-wider font-bold ink-muted mb-1.5">Quick Cash Denominations</div>
          <div className="grid grid-cols-5 gap-1.5">
            <button
              type="button"
              onClick={() => quickCash(due)}
              className="tactile py-1.5 rounded border border-strong surface-2 hover:border-brand font-mono-num text-xs font-bold ink-primary cursor-pointer"
            >
              Exact
            </button>
            {c.denoms.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => quickCash(d)}
                className="tactile py-1.5 rounded border border-crisp surface-2 hover:border-brand font-mono-num text-xs font-bold ink-primary cursor-pointer"
              >
                {c.sym}
                {d.toLocaleString()}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] uppercase tracking-wider font-bold ink-muted">Payment Rows</span>
            <button
              type="button"
              onClick={() => setRows([...rows, { mode: 'GCash', amount: round2(Math.max(0, due - tendered)), reference: '' }])}
              className="text-xs font-bold text-accent cursor-pointer"
            >
              + Add Split Payment
            </button>
          </div>
          <div className="space-y-2">
            {rows.map((row, idx) => (
              <div key={idx} className="p-2.5 rounded border border-crisp surface-2 space-y-2">
                <div className="flex items-center gap-2">
                  <select
                    aria-label={`Payment ${idx + 1} mode`}
                    value={row.mode}
                    onChange={(e) => patchRow(idx, { mode: e.target.value })}
                    className="flex-1 surface border border-crisp rounded px-2 py-1.5 text-xs font-bold ink-primary cursor-pointer"
                  >
                    {(modes.includes(row.mode) ? modes : [...modes, row.mode]).map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    aria-label={`Payment ${idx + 1} amount`}
                    value={row.amount}
                    onChange={(e) => patchRow(idx, { amount: Number(e.target.value) || 0 })}
                    className="w-32 surface border border-crisp rounded px-2.5 py-1.5 font-mono-num text-xs font-bold text-right ink-primary"
                  />
                  {rows.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove payment ${idx + 1}`}
                      onClick={() => setRows(rows.filter((_, i) => i !== idx))}
                      className="px-1.5 font-bold ink-muted hover:text-[#DC2626] cursor-pointer"
                    >
                      &times;
                    </button>
                  )}
                </div>
                {row.mode !== 'Cash' && row.mode !== CREDIT_MODE && (
                  <input
                    type="text"
                    placeholder="Reference / Approval / PO #"
                    aria-label={`Payment ${idx + 1} reference`}
                    value={row.reference}
                    onChange={(e) => patchRow(idx, { reference: e.target.value })}
                    className="w-full surface border border-crisp rounded px-2.5 py-1 font-mono-num text-[11px] ink-primary"
                  />
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="p-3.5 rounded border border-crisp blueprint-canvas space-y-1.5 text-xs">
          <div className="flex justify-between ink-secondary">
            <span>Total Tendered</span>
            <span className="font-mono-num font-bold">{formatMoney(tendered, cur)}</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="font-bold ink-primary">{diff >= 0 ? 'Change Due' : 'Remaining Balance'}</span>
            <span className="font-mono-num text-lg font-bold" style={{ color: diff >= 0 ? 'var(--emerald)' : 'var(--crimson)' }}>
              {formatMoney(Math.abs(diff), cur)}
            </span>
          </div>
          {charged > 0 && (
            <div className="flex justify-between ink-secondary">
              <span>Charged to account</span>
              <span className="font-mono-num font-bold" style={overLimit ? { color: 'var(--crimson)' } : undefined}>
                {formatMoney(charged, cur)}
                {overLimit && ' · over credit limit'}
              </span>
            </div>
          )}
        </div>
      </div>

      <div className="px-5 py-3.5 border-t border-crisp surface-2 flex items-center justify-between">
        <button type="button" onClick={close} className="px-3 py-2 rounded text-xs font-bold ink-secondary cursor-pointer">
          Cancel (Esc)
        </button>
        <button
          type="button"
          disabled={diff < 0 || overLimit || lines.length === 0 || submitSale.isPending}
          onClick={() => submitSale.mutate()}
          className="tactile btn-yellow px-5 py-2.5 rounded text-xs font-bold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shadow-sm"
        >
          {submitSale.isPending ? 'Saving…' : charged > 0 ? 'Submit Credit Sale' : 'Complete Sale'}
        </button>
      </div>
    </Modal>
  );
}
