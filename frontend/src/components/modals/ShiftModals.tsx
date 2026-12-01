import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useCurrentSession, useSessionActions } from '../../hooks/session';
import { api, type Role, type Shift, type User } from '../../lib/api';
import { usePos } from '../../store/pos';
import { CashCounter, peso } from '../auth/AuthScreens';
import { Modal, ModalHeader } from '../ui/Modal';
import { showToast } from '../ui/toast';

const input = 'surface-2 border border-crisp rounded px-2 py-1.5 ink-primary text-xs';
const btn = 'px-3 py-1.5 rounded border border-strong surface text-xs font-bold ink-primary cursor-pointer disabled:opacity-50';
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-PH', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'crimson' | 'emerald' | 'amber' }) {
  return (
    <div className="p-3 rounded border border-crisp surface-2">
      <div className="text-[10px] uppercase font-bold ink-muted">{label}</div>
      <div className="font-mono-num text-base font-bold mt-0.5 ink-primary" style={tone ? { color: `var(--${tone})` } : undefined}>
        {value}
      </div>
    </div>
  );
}

function Difference({ value }: { value: number }) {
  if (value === 0) return <Stat label="Difference" value="Balanced" tone="emerald" />;
  return <Stat label={value > 0 ? 'Over' : 'Short'} value={peso(Math.abs(value))} tone={value > 0 ? 'amber' : 'crimson'} />;
}

/** Totals for one shift, with the drawer reconciliation. */
export function ShiftSummary({ shift }: { shift: Shift }) {
  const modes = (m: Record<string, number>) => Object.entries(m).sort((a, b) => b[1] - a[1]);
  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <Stat label="Opening cash" value={peso(shift.opening_cash)} />
        <Stat label="Sales" value={String(shift.invoice_count)} />
        <Stat label="Gross sales" value={peso(shift.gross_total)} />
        <Stat label="VAT" value={peso(shift.vat_total)} />
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <Stat label="Cash sales" value={peso(shift.cash_sales)} />
        <Stat label="Cash on accounts" value={peso(shift.cash_received_on_account)} />
        <Stat label="Expected in drawer" value={peso(shift.expected_cash)} />
        {shift.closing_cash !== null && <Stat label="Counted" value={peso(shift.closing_cash)} />}
        {shift.cash_difference !== null && <Difference value={shift.cash_difference} />}
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <div>
          <h3 className="text-[10px] uppercase tracking-wider font-bold ink-muted mb-1.5">Sales by mode of payment</h3>
          <div className="border border-crisp rounded divide-y divide-[var(--border-crisp)]">
            {modes(shift.sales_by_mode).map(([m, a]) => (
              <div key={m} className="px-3 py-1.5 flex justify-between">
                <span className="ink-secondary">{m}</span>
                <span className="font-mono-num font-bold ink-primary">{peso(a)}</span>
              </div>
            ))}
            {Object.keys(shift.sales_by_mode).length === 0 && <div className="px-3 py-2 ink-muted">No sales yet.</div>}
          </div>
        </div>
        <div>
          <h3 className="text-[10px] uppercase tracking-wider font-bold ink-muted mb-1.5">Received on customer accounts</h3>
          <div className="border border-crisp rounded divide-y divide-[var(--border-crisp)]">
            {modes(shift.account_payments_by_mode).map(([m, a]) => (
              <div key={m} className="px-3 py-1.5 flex justify-between">
                <span className="ink-secondary">{m}</span>
                <span className="font-mono-num font-bold ink-primary">{peso(a)}</span>
              </div>
            ))}
            {Object.keys(shift.account_payments_by_mode).length === 0 && <div className="px-3 py-2 ink-muted">None.</div>}
          </div>
        </div>
      </div>
      {shift.closing_note && <p className="ink-secondary">Note: {shift.closing_note}</p>}
    </div>
  );
}

export function ShiftModal() {
  const close = usePos((s) => s.closeModal);
  const openModal = usePos((s) => s.openModal);
  const { data: shift, error } = useQuery({ queryKey: ['shift-current'], queryFn: api.currentShift, refetchInterval: 30_000 });
  return (
    <Modal size="2xl" label="Current shift">
      <ModalHeader
        title="Current Shift"
        sub={shift ? `${shift.cashier} · ${shift.pos_profile} · since ${when(shift.opened_at)}` : 'Loading…'}
      />
      <div className="p-5 overflow-y-auto">
        {shift ? <ShiftSummary shift={shift} /> : <p className="text-xs ink-muted">{error ? error.message : 'Loading…'}</p>}
      </div>
      <div className="px-5 py-3 border-t border-crisp surface-2 flex items-center justify-between">
        <button type="button" onClick={() => openModal('logout')} className="tactile btn-yellow px-4 py-2 rounded text-xs font-bold cursor-pointer">
          End shift &amp; log out
        </button>
        <button type="button" onClick={close} className={btn}>
          Close
        </button>
      </div>
    </Modal>
  );
}

/** Blind closing count: the cashier counts first, then sees expected vs counted. */
export function LogoutModal() {
  const session = useCurrentSession();
  const { logout } = useSessionActions();
  const close = usePos((s) => s.closeModal);
  const cartCount = usePos((s) => s.cart.length);
  const [counted, setCounted] = useState(0);
  const [note, setNote] = useState('');
  const closed = useRef(false);
  const end = useMutation({
    mutationFn: () => api.closeShift(counted, note),
    onSuccess: () => {
      closed.current = true;
    },
  });

  // However the summary is dismissed (Done, Esc, backdrop), a closed shift means logged out.
  useEffect(() => () => {
    if (closed.current) logout();
  }, [logout]);

  const result = end.data;
  return (
    <Modal size="2xl" label="End shift">
      <ModalHeader title={result ? 'Shift closed' : 'End shift & log out'} sub={session.user.full_name || session.user.username} />
      <div className="p-5 overflow-y-auto space-y-3 text-xs">
        {result ? (
          <div id="shiftPrintArea">
            <div className="mb-3 ink-secondary">
              {result.cashier} · {result.pos_profile} · {when(result.opened_at)} – {when(result.closed_at)}
            </div>
            <ShiftSummary shift={result} />
          </div>
        ) : (
          <form
            id="close-shift"
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              end.mutate();
            }}
          >
            {cartCount > 0 && (
              <p className="p-2 rounded font-semibold" style={{ background: 'var(--amber-soft)', color: 'var(--amber)' }}>
                The cart still has {cartCount} item(s). They will be cleared when you log out; hold the order (F6) to keep it.
              </p>
            )}
            <p className="ink-secondary">Count all the cash in the drawer, including the opening cash.</p>
            <CashCounter onChange={setCounted} />
            <label className="block">
              <span className="block font-bold mb-1 ink-secondary">Note (optional)</span>
              <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} className={`${input} w-full`} />
            </label>
            {end.error && (
              <p role="alert" className="font-semibold" style={{ color: 'var(--crimson)' }}>
                {end.error.message}
              </p>
            )}
          </form>
        )}
      </div>
      <div className="px-5 py-3 border-t border-crisp surface-2 flex items-center justify-end gap-2">
        {result ? (
          <>
            <button type="button" onClick={() => window.print()} className={btn}>
              Print
            </button>
            <button type="button" onClick={close} className="tactile btn-yellow px-4 py-2 rounded text-xs font-bold cursor-pointer">
              Done
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={close} className={btn}>
              Cancel
            </button>
            <button
              type="submit"
              form="close-shift"
              disabled={end.isPending}
              className="tactile btn-yellow px-4 py-2 rounded text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {end.isPending ? 'Closing…' : `Close shift with ${peso(counted)} counted`}
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}

/** Manager: cashier accounts and shift history. */
export function StaffModal() {
  const [tab, setTab] = useState<'users' | 'shifts'>('shifts');
  return (
    <Modal size="5xl" label="Staff and shifts">
      <ModalHeader title="Staff & Shifts" sub="Cashier logins and drawer counts">
        <div className="flex gap-1" role="tablist">
          {(['shifts', 'users'] as const).map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`px-2.5 py-1 rounded text-xs font-bold cursor-pointer ${tab === t ? 'bg-[#FACC15] text-on-yellow' : 'bg-hdr-field text-white'}`}
            >
              {t === 'shifts' ? 'Shifts' : 'Users'}
            </button>
          ))}
        </div>
      </ModalHeader>
      <div className="p-5 overflow-y-auto text-xs">{tab === 'users' ? <UsersPanel /> : <ShiftsPanel />}</div>
    </Modal>
  );
}

function UsersPanel() {
  const qc = useQueryClient();
  const me = useCurrentSession().user;
  const { data: users = [] } = useQuery({ queryKey: ['users'], queryFn: api.users });
  const [f, setF] = useState({ username: '', full_name: '', password: '', role: 'cashier' as Role });
  const [resetFor, setResetFor] = useState<number | null>(null);
  const [newPw, setNewPw] = useState('');
  const refresh = () => qc.invalidateQueries({ queryKey: ['users'] });

  const create = useMutation({
    mutationFn: () => api.createUser(f),
    onSuccess: (u) => {
      showToast(`Created ${u.role} ${u.username}`, 'success');
      setF({ username: '', full_name: '', password: '', role: 'cashier' });
      void refresh();
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: number; body: Parameters<typeof api.updateUser>[1] }) => api.updateUser(id, body),
    onSuccess: (u: User, { body }) => {
      showToast(body.password ? `Password changed for ${u.username}` : `Updated ${u.username}`, 'success');
      setResetFor(null);
      setNewPw('');
      void refresh();
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  return (
    <div className="space-y-4">
      <form
        className="flex flex-wrap items-end gap-2 p-3 rounded border border-crisp surface-2"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <label className="flex flex-col gap-1">
          <span className="font-bold ink-secondary">Username</span>
          <input required minLength={2} pattern="[A-Za-z0-9._\-]+" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} className={input} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-bold ink-secondary">Full name</span>
          <input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} className={input} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-bold ink-secondary">Password</span>
          <input required minLength={6} type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} className={input} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-bold ink-secondary">Role</span>
          <select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role })} className={input}>
            <option value="cashier">Cashier</option>
            <option value="manager">Manager</option>
          </select>
        </label>
        <button type="submit" disabled={create.isPending} className="tactile btn-yellow px-3 py-1.5 rounded font-bold cursor-pointer">
          Add user
        </button>
      </form>

      <table className="w-full">
        <thead>
          <tr className="text-left ink-muted uppercase text-[10px]">
            <th className="py-1.5">User</th>
            <th>Name</th>
            <th>Role</th>
            <th>Status</th>
            <th className="text-right">Password</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border-crisp)]">
          {users.map((u) => (
            <tr key={u.id} className={u.is_active ? '' : 'opacity-50'}>
              <td className="py-2 font-mono-num font-bold ink-primary">{u.username}</td>
              <td className="ink-secondary">{u.full_name}</td>
              <td>
                <select
                  value={u.role}
                  disabled={u.id === me.id}
                  onChange={(e) => update.mutate({ id: u.id, body: { role: e.target.value as Role } })}
                  className={input}
                >
                  <option value="cashier">Cashier</option>
                  <option value="manager">Manager</option>
                </select>
              </td>
              <td>
                <button
                  type="button"
                  disabled={u.id === me.id}
                  onClick={() => update.mutate({ id: u.id, body: { is_active: !u.is_active } })}
                  className={btn}
                >
                  {u.is_active ? 'Active · disable' : 'Disabled · enable'}
                </button>
              </td>
              <td className="text-right">
                {resetFor === u.id ? (
                  <form
                    className="inline-flex gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      update.mutate({ id: u.id, body: { password: newPw } });
                    }}
                  >
                    <input autoFocus required minLength={6} type="password" autoComplete="new-password" value={newPw} onChange={(e) => setNewPw(e.target.value)} placeholder="new password" className={`${input} w-32`} />
                    <button type="submit" className={btn}>
                      Save
                    </button>
                    <button type="button" onClick={() => setResetFor(null)} className={btn}>
                      ×
                    </button>
                  </form>
                ) : (
                  <button type="button" onClick={() => setResetFor(u.id)} className={btn}>
                    Reset
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ShiftsPanel() {
  const qc = useQueryClient();
  const me = useCurrentSession().user;
  const { data: shifts = [], isLoading } = useQuery({ queryKey: ['shifts'], queryFn: api.shifts, refetchInterval: 60_000 });
  const [view, setView] = useState<Shift | null>(null);
  const [closing, setClosing] = useState<number | null>(null);
  const [amount, setAmount] = useState('');
  const forceClose = useMutation({
    mutationFn: (id: number) => api.forceCloseShift(id, Number(amount) || 0, ''),
    onSuccess: (s) => {
      showToast(`Closed ${s.cashier}'s shift`, 'success');
      setClosing(null);
      setAmount('');
      void qc.invalidateQueries({ queryKey: ['shifts'] });
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  if (view)
    return (
      <div className="space-y-3">
        <button type="button" onClick={() => setView(null)} className={btn}>
          ← All shifts
        </button>
        <div className="ink-secondary">
          {view.cashier} · {view.pos_profile} · {when(view.opened_at)} – {when(view.closed_at)}
        </div>
        <ShiftSummary shift={view} />
      </div>
    );

  const th = 'py-1.5 text-right';
  return (
    <table className="w-full">
      <thead>
        <tr className="text-left ink-muted uppercase text-[10px]">
          <th className="py-1.5">Cashier</th>
          <th>Opened</th>
          <th>Closed</th>
          <th className={th}>Sales</th>
          <th className={th}>Opening</th>
          <th className={th}>Expected</th>
          <th className={th}>Counted</th>
          <th className={th}>Over / short</th>
          <th />
        </tr>
      </thead>
      <tbody className="divide-y divide-[var(--border-crisp)]">
        {isLoading && (
          <tr>
            <td colSpan={9} className="py-3 ink-muted">
              Loading…
            </td>
          </tr>
        )}
        {shifts.map((s) => {
          const d = s.cash_difference;
          return (
            <tr key={s.id}>
              <td className="py-2 font-bold ink-primary">{s.cashier}</td>
              <td className="ink-secondary">{when(s.opened_at)}</td>
              <td className="ink-secondary">{s.status === 'open' ? <span className="font-bold" style={{ color: 'var(--emerald)' }}>OPEN</span> : when(s.closed_at)}</td>
              <td className="text-right font-mono-num">{peso(s.gross_total)}</td>
              <td className="text-right font-mono-num">{peso(s.opening_cash)}</td>
              <td className="text-right font-mono-num">{peso(s.expected_cash)}</td>
              <td className="text-right font-mono-num">{s.closing_cash === null ? '—' : peso(s.closing_cash)}</td>
              <td
                className="text-right font-mono-num font-bold"
                style={{ color: d === null || d === 0 ? undefined : d > 0 ? 'var(--amber)' : 'var(--crimson)' }}
              >
                {d === null ? '—' : d === 0 ? 'OK' : `${d > 0 ? '+' : '−'}${peso(Math.abs(d))}`}
              </td>
              <td className="text-right whitespace-nowrap">
                {s.status === 'open' && s.user_id !== me.id && closing === s.id ? (
                  <form
                    className="inline-flex gap-1"
                    onSubmit={(e) => {
                      e.preventDefault();
                      forceClose.mutate(s.id);
                    }}
                  >
                    <input autoFocus required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="cash counted" className={`${input} w-28`} />
                    <button type="submit" className={btn}>
                      Close
                    </button>
                    <button type="button" onClick={() => setClosing(null)} className={btn}>
                      ×
                    </button>
                  </form>
                ) : (
                  <span className="inline-flex gap-1">
                    {s.status === 'open' && s.user_id !== me.id && (
                      <button type="button" title="Close a shift the cashier left open" onClick={() => setClosing(s.id)} className={btn}>
                        Close
                      </button>
                    )}
                    <button type="button" onClick={() => setView(s)} className={btn}>
                      View
                    </button>
                  </span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
