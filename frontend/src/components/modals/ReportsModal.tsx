/** Daily / date-range Sales report and Credit history report, with print and CSV export. */
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useCustomers } from '../../hooks/data';
import { api, type CreditReport, type SalesReport } from '../../lib/api';
import { type Currency, formatMoney } from '../../lib/money';
import { usePos } from '../../store/pos';
import { Modal, ModalHeader } from '../ui/Modal';

type Tab = 'sales' | 'credit';

/** yyyy-mm-dd in the terminal's local time (the store's business day). */
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

const PRESETS: [string, () => [string, string]][] = [
  ['Today', () => [iso(new Date()), iso(new Date())]],
  ['Yesterday', () => [iso(addDays(new Date(), -1)), iso(addDays(new Date(), -1))]],
  ['Last 7 days', () => [iso(addDays(new Date(), -6)), iso(new Date())]],
  ['This month', () => {
    const t = new Date();
    return [iso(new Date(t.getFullYear(), t.getMonth(), 1)), iso(t)];
  }],
  ['Last month', () => {
    const t = new Date();
    return [iso(new Date(t.getFullYear(), t.getMonth() - 1, 1)), iso(new Date(t.getFullYear(), t.getMonth(), 0))];
  }],
];

function downloadCsv(filename: string, rows: (string | number | null)[][]) {
  const esc = (v: string | number | null) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // BOM so Excel opens the ₱ sign and accents correctly.
  const blob = new Blob(['﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

const th = 'py-1.5 px-2 text-left font-bold ink-muted text-[10px] uppercase tracking-wider';
const thr = `${th} text-right`;
const td = 'py-1.5 px-2';
const tdr = `${td} text-right font-mono-num whitespace-nowrap`;

function Tile({ label, value, tone }: { label: string; value: string; tone?: 'emerald' | 'crimson' | 'amber' }) {
  return (
    <div className="p-3 rounded border border-crisp surface-2">
      <div className="text-[10px] uppercase font-bold ink-muted">{label}</div>
      <div className="font-mono-num text-base font-bold mt-0.5 ink-primary" style={tone ? { color: `var(--${tone})` } : undefined}>
        {value}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="font-bold ink-primary text-xs">{title}</h3>
      <div className="rounded border border-crisp overflow-x-auto">{children}</div>
    </section>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="p-4 text-center ink-muted text-xs">{text}</div>;
}

export function ReportsModal() {
  const close = usePos((s) => s.closeModal);
  const [tab, setTab] = useState<Tab>('sales');
  const [[from, to], setRange] = useState<[string, string]>(PRESETS[0][1]);
  const [customer, setCustomer] = useState('');
  const { data: customers = [] } = useCustomers();
  const valid = !!from && !!to && from <= to;

  const sales = useQuery({
    queryKey: ['report', 'sales', from, to],
    queryFn: () => api.salesReport(from, to),
    enabled: valid && tab === 'sales',
  });
  const credit = useQuery({
    queryKey: ['report', 'credit', from, to, customer],
    queryFn: () => api.creditReport(from, to, customer || undefined),
    enabled: valid && tab === 'credit',
  });
  const active = tab === 'sales' ? sales : credit;
  const period = from === to ? from : `${from} to ${to}`;

  function exportCsv() {
    if (tab === 'sales' && sales.data) {
      const r = sales.data;
      downloadCsv(`sales-report_${from}_${to}.csv`, [
        ['Sales report', period, r.currency],
        [],
        ['Invoices', 'Gross', 'Net of VAT', 'VAT', 'Discounts', 'Collected', 'On credit'],
        [r.totals.invoices, r.totals.gross, r.totals.net, r.totals.vat, r.totals.discount, r.totals.collected, r.totals.on_credit],
        [],
        ['Date', 'Invoices', 'Gross', 'Collected', 'On credit'],
        ...r.by_day.map((d) => [d.day, d.invoices, d.gross, d.collected, d.on_credit]),
        [],
        ['Mode of payment', 'Count', 'Amount'],
        ...r.by_mode.map((m) => [m.mode, m.count, m.amount]),
        [],
        ['Item code', 'Item', 'Qty', 'UOM', 'Amount'],
        ...r.top_items.map((i) => [i.item_code, i.item_name, i.qty, i.uom, i.amount]),
        [],
        ['Invoice', 'Date', 'Customer', 'Type', 'Grand total', 'On credit', 'ERPNext'],
        ...r.invoices.map((i) => [i.id, i.posting_date, i.customer, i.erp_doctype, i.grand_total, i.credit_amount, i.erp_sync_status]),
      ]);
    } else if (tab === 'credit' && credit.data) {
      const r = credit.data;
      downloadCsv(`credit-history_${from}_${to}${customer ? `_${customer.replace(/\W+/g, '-')}` : ''}.csv`, [
        ['Credit history', period, customer || 'All customers'],
        [],
        ['Customer', 'Credit limit', 'Opening balance', 'Charged', 'Paid', 'Closing balance'],
        ...r.customers.map((c) => [c.customer, c.credit_limit, c.opening, c.charged, c.paid, c.closing]),
        ['Total', '', r.totals.opening, r.totals.charged, r.totals.paid, r.totals.closing],
        [],
        ['Date', 'Customer', 'Type', 'Reference', 'Details', 'Charged', 'Paid', 'Due date'],
        ...r.entries.map((e) => [e.posting_date, e.customer, e.kind, e.ref, e.detail, e.charged || '', e.paid || '', e.due_date]),
      ]);
    }
  }

  const content = (
    <>
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-bold text-sm ink-primary">
            {tab === 'sales' ? 'Sales Report' : 'Credit History'} · {period}
            {tab === 'credit' && customer && ` · ${customer}`}
          </h2>
          <span className="font-mono-num text-[10px] ink-muted">Generated {new Date().toLocaleString()}</span>
        </div>
        {!valid ? (
          <Empty text="Pick a start date on or before the end date." />
        ) : active.isLoading ? (
          <Empty text="Loading…" />
        ) : active.error ? (
          <Empty text={(active.error as Error).message} />
        ) : tab === 'sales' && sales.data ? (
          <SalesView r={sales.data} />
        ) : tab === 'credit' && credit.data ? (
          <CreditView r={credit.data} />
        ) : null}
    </>
  );

  const btn = 'tactile px-2.5 py-1.5 rounded border text-[11px] font-bold cursor-pointer';
  return (
    <Modal size="5xl" label="Reports">
      <ModalHeader title="Reports" sub="Daily or date-range sales and customer credit history" />

      <div className="px-5 py-3 border-b border-crisp surface-2 flex flex-wrap items-end gap-2 text-xs">
        <div className="flex rounded border border-crisp overflow-hidden" role="tablist">
          {(
            [
              ['sales', 'Sales Report'],
              ['credit', 'Credit History'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={`px-3 py-1.5 font-bold cursor-pointer ${tab === id ? 'bg-brand text-white' : 'surface ink-secondary'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1">
          {PRESETS.map(([label, range]) => {
            const [a, b] = range();
            const on = a === from && b === to;
            return (
              <button
                key={label}
                type="button"
                onClick={() => setRange([a, b])}
                className={`${btn} ${on ? 'border-brand bg-brand text-white' : 'border-crisp surface ink-primary'}`}
              >
                {label}
              </button>
            );
          })}
        </div>
        <label className="flex items-center gap-1 ink-secondary font-bold">
          From
          <input type="date" value={from} max={to} onChange={(e) => setRange([e.target.value, to])} className="surface border border-crisp rounded px-2 py-1 font-mono-num ink-primary" />
        </label>
        <label className="flex items-center gap-1 ink-secondary font-bold">
          To
          <input type="date" value={to} min={from} onChange={(e) => setRange([from, e.target.value])} className="surface border border-crisp rounded px-2 py-1 font-mono-num ink-primary" />
        </label>
        {tab === 'credit' && (
          <select value={customer} onChange={(e) => setCustomer(e.target.value)} aria-label="Customer" className="surface border border-crisp rounded px-2 py-1 font-bold ink-primary">
            <option value="">All credit customers</option>
            {customers
              .filter((c) => !c.is_default)
              .map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
          </select>
        )}
      </div>

      <div className="p-5 overflow-y-auto space-y-4 text-xs">{content}</div>
      {/* Printed copy: a direct child of <body>, so no dialog box or scroll area can clip it. */}
      {createPortal(<div id="reportPrint" className="print-only space-y-4 text-xs">{content}</div>, document.body)}

      <div className="px-5 py-3 border-t border-crisp surface-2 flex items-center justify-end gap-2">
        <button type="button" onClick={exportCsv} disabled={!active.data} className={`${btn} border-crisp surface ink-primary disabled:opacity-45 mr-auto`}>
          Export CSV
        </button>
        <button type="button" onClick={() => window.print()} disabled={!active.data} className={`${btn} border-crisp surface ink-primary disabled:opacity-45`}>
          Print
        </button>
        <button type="button" onClick={close} className="px-3 py-2 rounded text-xs font-bold ink-secondary cursor-pointer">
          Close
        </button>
      </div>
    </Modal>
  );
}

function SalesView({ r }: { r: SalesReport }) {
  const cur = (r.currency === 'USD' ? 'USD' : 'PHP') as Currency;
  const m = (n: number) => formatMoney(n, cur);
  const t = r.totals;
  if (t.invoices === 0) return <Empty text="No sales in this period." />;
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <Tile label="Gross Sales" value={m(t.gross)} />
        <Tile label="Invoices" value={String(t.invoices)} />
        <Tile label="Collected" value={m(t.collected)} tone="emerald" />
        <Tile label="On Credit" value={m(t.on_credit)} tone={t.on_credit > 0 ? 'amber' : undefined} />
        <Tile label="Net of VAT" value={m(t.net)} />
        <Tile label="VAT" value={m(t.vat)} />
        <Tile label="Discounts" value={m(t.discount)} />
        <Tile label="Avg. Sale" value={m(t.gross / t.invoices)} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Section title="By payment mode">
          <table className="w-full">
            <thead className="surface-2">
              <tr>
                <th className={th}>Mode</th>
                <th className={thr}>Count</th>
                <th className={thr}>Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-crisp)] ink-primary">
              {r.by_mode.map((x) => (
                <tr key={x.mode}>
                  <td className={`${td} font-bold`}>{x.mode}</td>
                  <td className={tdr}>{x.count}</td>
                  <td className={tdr}>{m(x.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
        {r.by_day.length > 1 ? (
          <Section title="By day">
            <table className="w-full">
              <thead className="surface-2">
                <tr>
                  <th className={th}>Date</th>
                  <th className={thr}>Invoices</th>
                  <th className={thr}>Gross</th>
                  <th className={thr}>On credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-crisp)] ink-primary">
                {r.by_day.map((d) => (
                  <tr key={d.day}>
                    <td className={`${td} font-mono-num whitespace-nowrap`}>{d.day}</td>
                    <td className={tdr}>{d.invoices}</td>
                    <td className={tdr}>{m(d.gross)}</td>
                    <td className={tdr}>{d.on_credit ? m(d.on_credit) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        ) : (
          <Section title="Top items">
            <ItemsTable r={r} m={m} />
          </Section>
        )}
      </div>
      {r.by_day.length > 1 && (
        <Section title="Top items">
          <ItemsTable r={r} m={m} />
        </Section>
      )}

      <Section title={`Invoices (${r.invoices.length})`}>
        <table className="w-full">
          <thead className="surface-2">
            <tr>
              <th className={th}>Invoice</th>
              <th className={th}>Date</th>
              <th className={th}>Customer</th>
              <th className={thr}>Total</th>
              <th className={thr}>On credit</th>
              <th className={th}>ERPNext</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-crisp)] ink-primary">
            {r.invoices.map((i) => (
              <tr key={i.id}>
                <td className={`${td} font-mono-num font-bold whitespace-nowrap`}>{i.id}</td>
                <td className={`${td} font-mono-num whitespace-nowrap`}>{i.posting_date}</td>
                <td className={td}>{i.customer}</td>
                <td className={tdr}>{m(i.grand_total)}</td>
                <td className={tdr}>{i.credit_amount ? m(i.credit_amount) : '—'}</td>
                <td className={td}>{i.erp_sync_status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
    </>
  );
}

function ItemsTable({ r, m }: { r: SalesReport; m: (n: number) => string }) {
  return (
    <table className="w-full">
      <thead className="surface-2">
        <tr>
          <th className={th}>Item</th>
          <th className={thr}>Qty</th>
          <th className={thr}>Amount</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-[var(--border-crisp)] ink-primary">
        {r.top_items.map((i) => (
          <tr key={i.item_code}>
            <td className={td}>
              <span className="font-mono-num text-[10px] ink-muted">{i.item_code}</span> {i.item_name}
            </td>
            <td className={tdr}>
              {i.qty} {i.uom}
            </td>
            <td className={tdr}>{m(i.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function CreditView({ r }: { r: CreditReport }) {
  const m = (n: number) => formatMoney(n, 'PHP');
  const t = r.totals;
  if (r.customers.length === 0) return <Empty text="No credit balances or activity in this period." />;
  return (
    <>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <Tile label="Opening Balance" value={m(t.opening)} />
        <Tile label="Charged" value={m(t.charged)} tone="amber" />
        <Tile label="Paid" value={m(t.paid)} tone="emerald" />
        <Tile label="Closing Balance" value={m(t.closing)} tone={t.closing > 0 ? 'crimson' : undefined} />
      </div>

      <Section title="By customer">
        <table className="w-full">
          <thead className="surface-2">
            <tr>
              <th className={th}>Customer</th>
              <th className={thr}>Limit</th>
              <th className={thr}>Opening</th>
              <th className={thr}>Charged</th>
              <th className={thr}>Paid</th>
              <th className={thr}>Closing</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-crisp)] ink-primary">
            {r.customers.map((c) => (
              <tr key={c.customer}>
                <td className={`${td} font-bold`}>{c.customer}</td>
                <td className={tdr}>{m(c.credit_limit)}</td>
                <td className={tdr}>{m(c.opening)}</td>
                <td className={tdr}>{c.charged ? m(c.charged) : '—'}</td>
                <td className={tdr}>{c.paid ? m(c.paid) : '—'}</td>
                <td className={`${tdr} font-bold`}>{m(c.closing)}</td>
              </tr>
            ))}
            {r.customers.length > 1 && (
              <tr className="surface-2 font-bold">
                <td className={td}>Total</td>
                <td className={tdr} />
                <td className={tdr}>{m(t.opening)}</td>
                <td className={tdr}>{m(t.charged)}</td>
                <td className={tdr}>{m(t.paid)}</td>
                <td className={tdr}>{m(t.closing)}</td>
              </tr>
            )}
          </tbody>
        </table>
      </Section>

      <Section title={`Credit history (${r.entries.length} entries)`}>
        {r.entries.length === 0 ? (
          <Empty text="No charges or payments in this period; balances carried over." />
        ) : (
          <table className="w-full">
            <thead className="surface-2">
              <tr>
                <th className={th}>Date</th>
                <th className={th}>Customer</th>
                <th className={th}>Reference</th>
                <th className={th}>Details</th>
                <th className={thr}>Charged</th>
                <th className={thr}>Paid</th>
                <th className={th}>Due</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-crisp)] ink-primary">
              {r.entries.map((e) => (
                <tr key={`${e.kind}-${e.ref}`}>
                  <td className={`${td} font-mono-num whitespace-nowrap`}>{e.posting_date}</td>
                  <td className={td}>{e.customer}</td>
                  <td className={`${td} font-mono-num font-bold whitespace-nowrap`}>{e.ref}</td>
                  <td className={`${td} ink-secondary`}>{e.detail}</td>
                  <td className={tdr} style={e.charged ? { color: 'var(--amber)' } : undefined}>
                    {e.charged ? m(e.charged) : ''}
                  </td>
                  <td className={tdr} style={e.paid ? { color: 'var(--emerald)' } : undefined}>
                    {e.paid ? m(e.paid) : ''}
                  </td>
                  <td className={`${td} font-mono-num whitespace-nowrap`}>{e.due_date ?? ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </>
  );
}
