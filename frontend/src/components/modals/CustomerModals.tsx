/** Customer register / edit (credit limit), customer account + payments, and the sale receipt. */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { qk, useCustomers } from '../../hooks/data';
import { useIsManager } from '../../hooks/session';
import { api, type Customer, type CustomerInput, TERMS } from '../../lib/api';
import { formatMoney, round2 } from '../../lib/money';
import { MONEY_MODES } from '../../lib/payloads';
import { uuid4 } from '../../lib/uuid';
import { usePos } from '../../store/pos';
import { Modal, ModalHeader } from '../ui/Modal';
import { showToast } from '../ui/toast';

// Credit balances and limits are kept in base currency.
const php = (n: number) => formatMoney(n, 'PHP');
const input = 'w-full surface-2 border border-crisp rounded px-3 py-2 ink-primary';
const PRICE_LISTS = ['Standard Selling', 'Contractor Rate', 'Wholesale Selling', 'Institutional Rate'];

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block font-bold mb-1 ink-secondary">{label}</span>
      {children}
    </label>
  );
}

function Footer({ children }: { children: React.ReactNode }) {
  return <div className="px-5 py-3 border-t border-crisp surface-2 flex items-center justify-end gap-2">{children}</div>;
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'crimson' | 'emerald' }) {
  return (
    <div className="p-3 rounded border border-crisp surface-2">
      <div className="text-[10px] uppercase font-bold ink-muted">{label}</div>
      <div className="font-mono-num text-base font-bold mt-0.5 ink-primary" style={tone ? { color: `var(--${tone})` } : undefined}>
        {value}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ register / edit */

export function CustomerModal() {
  const name = usePos((s) => s.editCustomerName);
  const { data: customers = [] } = useCustomers();
  const existing = name ? customers.find((c) => c.name === name) : undefined;
  if (name && !existing) return null; // still loading
  return <CustomerForm existing={existing} />;
}

function CustomerForm({ existing }: { existing?: Customer }) {
  const qc = useQueryClient();
  const close = usePos((s) => s.closeModal);
  const [f, setF] = useState({
    name: existing?.name ?? '',
    customer_type: (existing?.customer_type as 'Company' | 'Individual') ?? 'Company',
    price_list: existing?.price_list ?? 'Standard Selling',
    terms: (existing?.terms as CustomerInput['terms']) ?? 'NET 30',
    phone: existing?.phone ?? '',
    email: existing?.email ?? '',
    address: existing?.address ?? '',
    credit_limit: existing ? String(existing.credit_limit) : '',
  });
  const up = (patch: Partial<typeof f>) => setF((p) => ({ ...p, ...patch }));
  const limit = round2(Number(f.credit_limit) || 0);
  const isWalkIn = !!existing?.is_default;
  const isManager = useIsManager();

  const save = useMutation({
    mutationFn: () => {
      const body: CustomerInput = {
        customer_type: f.customer_type,
        price_list: f.price_list,
        terms: f.terms,
        phone: f.phone.trim(),
        email: f.email.trim(),
        address: f.address.trim(),
        ...(isWalkIn ? {} : { credit_limit: limit }),
      };
      return existing ? api.updateCustomer(existing.name, body) : api.createCustomer({ ...body, name: f.name.trim() });
    },
    onSuccess: (c) => {
      qc.invalidateQueries({ queryKey: qk.customers });
      qc.invalidateQueries({ queryKey: qk.syncJobs });
      qc.invalidateQueries({ queryKey: ['account', c.name] });
      usePos.getState().set({ customerName: c.name });
      close();
      showToast(`${existing ? 'Updated' : 'Registered'} ${c.name} · ERPNext ${existing ? 'update' : 'create'} queued.`, 'success');
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const title = existing ? `Edit Customer · ${existing.name}` : 'Register Customer';
  return (
    <Modal size="xl" label={title}>
      <ModalHeader title={title} sub={existing ? 'PUT /api/resource/Customer' : 'POST /api/resource/Customer · with credit limit'} />
      <form
        id="customerForm"
        className="p-5 overflow-y-auto space-y-3 text-xs"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <Field label="Customer Name *">
              <input
                type="text"
                required
                minLength={2}
                maxLength={140}
                disabled={!!existing}
                autoFocus={!existing}
                value={f.name}
                onChange={(e) => up({ name: e.target.value })}
                placeholder="e.g., Rizal Builders Supply"
                className={`${input} font-semibold disabled:opacity-60`}
              />
            </Field>
          </div>
          <Field label="Type">
            <select value={f.customer_type} onChange={(e) => up({ customer_type: e.target.value as 'Company' | 'Individual' })} className={input}>
              <option>Company</option>
              <option>Individual</option>
            </select>
          </Field>
          <Field label="Price List">
            <select value={f.price_list} onChange={(e) => up({ price_list: e.target.value })} className={input}>
              {(PRICE_LISTS.includes(f.price_list) ? PRICE_LISTS : [...PRICE_LISTS, f.price_list]).map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </Field>
          <Field label="Mobile">
            <input type="tel" maxLength={40} value={f.phone} onChange={(e) => up({ phone: e.target.value })} placeholder="0917 000 0000" className={`${input} font-mono-num`} />
          </Field>
          <Field label="Email">
            <input type="email" maxLength={140} value={f.email} onChange={(e) => up({ email: e.target.value })} className={input} />
          </Field>
          <div className="sm:col-span-2">
            <Field label="Address">
              <input type="text" maxLength={500} value={f.address} onChange={(e) => up({ address: e.target.value })} className={input} />
            </Field>
          </div>
        </div>

        <fieldset className="p-3 rounded border-2 border-brand surface-2 grid grid-cols-1 sm:grid-cols-2 gap-3" disabled={isWalkIn}>
          <legend className="px-1 font-bold ink-primary">Credit Account</legend>
          <Field label="Credit Limit (₱)">
            <input
              type="number"
              min="0"
              step="0.01"
              value={f.credit_limit}
              onChange={(e) => up({ credit_limit: e.target.value })}
              disabled={!isManager}
              title={isManager ? undefined : 'Only a manager can set a credit limit'}
              placeholder={isManager ? '0 = cash only' : 'Manager sets this'}
              className={`${input} font-mono-num font-bold text-right`}
            />
          </Field>
          <Field label="Payment Terms">
            <select value={f.terms} onChange={(e) => up({ terms: e.target.value as CustomerInput['terms'] })} className={`${input} font-mono-num`}>
              {TERMS.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
          <p className="sm:col-span-2 text-[11px] ink-muted">
            {isWalkIn
              ? 'The walk-in customer is always cash only.'
              : limit > 0
                ? `Can buy on account up to ${php(limit)} unpaid. Credit invoices are due ${f.terms === 'COD' ? 'on the day' : f.terms.replace('NET ', '') + ' days'} after the sale.`
                : 'No credit limit: this customer pays in full at the counter.'}
            {existing && existing.balance > 0 && <> Current balance {php(existing.balance)}.</>}
          </p>
        </fieldset>
      </form>
      <Footer>
        <button type="button" onClick={close} className="px-3 py-2 rounded text-xs font-bold ink-secondary cursor-pointer">
          Cancel
        </button>
        <button type="submit" form="customerForm" disabled={save.isPending} className="tactile btn-yellow px-4 py-2 rounded text-xs font-bold cursor-pointer disabled:opacity-45">
          {save.isPending ? 'Saving…' : existing ? 'Save Customer' : 'Register Customer'}
        </button>
      </Footer>
    </Modal>
  );
}

/* ------------------------------------------------------------------ account + payments */

export function AccountModal() {
  const name = usePos((s) => s.editCustomerName);
  const set = usePos((s) => s.set);
  const close = usePos((s) => s.closeModal);
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['account', name],
    queryFn: () => api.account(name!),
    enabled: !!name,
  });
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState('Cash');
  const [reference, setReference] = useState('');
  const [clientUuid, setClientUuid] = useState(uuid4);

  const pay = useMutation({
    mutationFn: () =>
      api.receivePayment(name!, { client_uuid: clientUuid, amount: round2(Number(amount)), mode_of_payment: mode, reference_no: reference.trim() }),
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ['account', name] });
      qc.invalidateQueries({ queryKey: qk.customers });
      qc.invalidateQueries({ queryKey: qk.syncJobs });
      setAmount('');
      setReference('');
      setClientUuid(uuid4()); // next payment is a new one
      showToast(`${r.payment.id}: received ${php(r.payment.amount)} · balance now ${php(r.balance)}`, 'success');
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  if (!name) return null;
  const c = data?.customer;
  const amt = round2(Number(amount) || 0);
  const tooMuch = !!c && amt > c.balance;

  return (
    <Modal size="4xl" label={`Customer Account · ${name}`}>
      <ModalHeader title={`Customer Account · ${name}`} sub={c ? `${c.terms} · ${c.price_list}${c.phone ? ` · ${c.phone}` : ''}` : 'Loading…'} />
      <div className="p-5 overflow-y-auto space-y-4 text-xs">
        {isLoading || !c ? (
          <div className="p-6 text-center ink-muted">Loading…</div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <Stat label="Credit Limit" value={c.credit_limit > 0 ? php(c.credit_limit) : 'Cash only'} />
              <Stat label="Balance Due" value={php(c.balance)} tone={c.balance > 0 ? 'crimson' : undefined} />
              <Stat label="Available Credit" value={php(c.available_credit)} tone="emerald" />
              <Stat label="Open Invoices" value={String(data.open_invoices.length)} />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
              <section className="lg:col-span-3 space-y-2">
                <h3 className="font-bold ink-primary">Unpaid credit invoices (oldest first)</h3>
                {data.open_invoices.length === 0 ? (
                  <div className="p-4 rounded border border-crisp surface-2 text-center ink-muted">Nothing owed.</div>
                ) : (
                  <table className="w-full font-mono-num text-[11px]">
                    <thead className="ink-muted text-left">
                      <tr>
                        <th className="py-1">Invoice</th>
                        <th>Date</th>
                        <th>Due</th>
                        <th className="text-right">On account</th>
                        <th className="text-right">Outstanding</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-crisp)]">
                      {data.open_invoices.map((i) => (
                        <tr key={i.id} className="ink-primary">
                          <td className="py-1.5 font-bold">{i.id}</td>
                          <td>{i.posting_date}</td>
                          <td style={i.overdue ? { color: 'var(--crimson)', fontWeight: 700 } : undefined}>
                            {i.due_date}
                            {i.overdue && ' · overdue'}
                          </td>
                          <td className="text-right">{php(i.credit_amount)}</td>
                          <td className="text-right font-bold">{php(i.outstanding_amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                <h3 className="font-bold ink-primary pt-2">Payment history</h3>
                {data.payments.length === 0 ? (
                  <div className="p-4 rounded border border-crisp surface-2 text-center ink-muted">No payments yet.</div>
                ) : (
                  <div className="space-y-1.5">
                    {data.payments.map((p) => (
                      <div key={p.id} className="p-2 rounded border border-crisp surface-2 font-mono-num text-[11px] flex justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold ink-primary">
                            {p.id} · {p.mode_of_payment}
                            {p.reference_no && ` #${p.reference_no}`}
                          </div>
                          <div className="ink-muted truncate">
                            {p.posting_date} · {p.allocations.map((a) => `${a.invoice_id} ${php(a.amount)}`).join(', ')} · ERPNext {p.erp_sync_status}
                          </div>
                        </div>
                        <div className="font-bold shrink-0" style={{ color: 'var(--emerald)' }}>
                          {php(p.amount)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <form
                className="lg:col-span-2 p-3 rounded border-2 border-brand surface-2 space-y-2.5 self-start"
                onSubmit={(e) => {
                  e.preventDefault();
                  pay.mutate();
                }}
              >
                <h3 className="font-bold ink-primary">Receive Payment</h3>
                <p className="text-[11px] ink-muted">Applied to the oldest unpaid invoices first. Synced to ERPNext as a Payment Entry.</p>
                <Field label="Amount (₱)">
                  <div className="flex gap-1.5">
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className={`${input} font-mono-num font-bold text-right flex-1`}
                    />
                    <button
                      type="button"
                      onClick={() => setAmount(String(c.balance))}
                      disabled={c.balance <= 0}
                      className="tactile px-2.5 rounded border border-strong surface text-[11px] font-bold ink-primary cursor-pointer disabled:opacity-45"
                    >
                      Full
                    </button>
                  </div>
                </Field>
                <Field label="Mode of Payment">
                  <select value={mode} onChange={(e) => setMode(e.target.value)} className={input}>
                    {MONEY_MODES.map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </Field>
                {mode !== 'Cash' && (
                  <Field label="Reference / Approval #">
                    <input type="text" required maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} className={`${input} font-mono-num`} />
                  </Field>
                )}
                {tooMuch && <div style={{ color: 'var(--crimson)' }}>More than the balance due ({php(c.balance)}).</div>}
                <button
                  type="submit"
                  disabled={pay.isPending || c.balance <= 0 || amt <= 0 || tooMuch}
                  className="w-full tactile btn-yellow px-4 py-2 rounded text-xs font-bold cursor-pointer disabled:opacity-45"
                >
                  {pay.isPending ? 'Saving…' : `Receive ${amt > 0 ? php(amt) : 'Payment'}`}
                </button>
              </form>
            </div>
          </>
        )}
      </div>
      <Footer>
        <button
          type="button"
          onClick={() => set({ modal: 'customer' })}
          className="mr-auto tactile px-3 py-2 rounded text-xs font-bold border border-crisp surface ink-primary cursor-pointer"
        >
          Edit customer / credit limit
        </button>
        <button type="button" onClick={close} className="px-3 py-2 rounded text-xs font-bold ink-secondary cursor-pointer">
          Close
        </button>
      </Footer>
    </Modal>
  );
}

/* ------------------------------------------------------------------ receipt */

export function ReceiptModal() {
  const inv = usePos((s) => s.lastInvoice);
  const close = usePos((s) => s.closeModal);
  if (!inv) return null;
  const cur = inv.currency === 'USD' ? 'USD' : 'PHP';
  const m = (n: number) => formatMoney(n, cur);
  const row = (label: string, value: string, bold = false) => (
    <div className={`flex justify-between ${bold ? 'font-bold ink-primary text-sm' : 'ink-secondary'}`}>
      <span>{label}</span>
      <span className="font-mono-num">{value}</span>
    </div>
  );
  return (
    <Modal size="md" label={`Receipt ${inv.id}`}>
      <ModalHeader title={inv.credit_amount > 0 ? 'Credit Sale Saved' : 'Sale Saved'} sub={`${inv.id} · ${inv.erp_doctype} · ${inv.customer}`} />
      <div id="receiptPrintArea" className="p-5 overflow-y-auto space-y-3 text-xs">
        <div className="space-y-1 font-mono-num text-[11px]">
          {inv.lines.map((l) => (
            <div key={l.item_code} className="flex justify-between gap-2 ink-primary">
              <span className="truncate">
                {l.qty} {l.uom} × {l.item_name}
              </span>
              <span>{m(l.amount)}</span>
            </div>
          ))}
        </div>
        <div className="border-t border-crisp pt-2 space-y-1">
          {inv.discount_amt > 0 && row('Discount', `−${m(inv.discount_amt)}`)}
          {row('VAT', m(inv.vat_amt))}
          {row('Grand Total', m(inv.grand_total), true)}
          {inv.payments.map((p, i) => (
            <div key={i}>{row(`${p.mode_of_payment}${p.reference_no ? ` #${p.reference_no}` : ''}`, m(p.amount))}</div>
          ))}
          {inv.change_due > 0 && row('Change', m(inv.change_due), true)}
        </div>
        {inv.credit_amount > 0 && (
          <div className="p-2.5 rounded border-2 border-brand surface-2 space-y-1">
            {row('Charged to account', m(inv.credit_amount), true)}
            {row('Due date', inv.due_date ?? '—')}
            {inv.customer_balance != null && row('Account balance now', m(inv.customer_balance))}
          </div>
        )}
      </div>
      <Footer>
        <button type="button" onClick={() => window.print()} className="tactile px-3 py-2 rounded text-xs font-bold border border-crisp surface ink-primary cursor-pointer">
          Print
        </button>
        <button type="button" autoFocus onClick={close} className="tactile btn-yellow px-4 py-2 rounded text-xs font-bold cursor-pointer">
          New Sale
        </button>
      </Footer>
    </Modal>
  );
}
