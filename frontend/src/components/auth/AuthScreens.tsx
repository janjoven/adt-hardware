import { useMutation } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { useAuth, useSession, useSessionActions } from '../../hooks/session';
import { api } from '../../lib/api';
import { formatMoney, round2 } from '../../lib/money';
import { WrenchIcon } from '../ui/icons';

const input = 'w-full surface-2 border border-crisp rounded px-3 py-2 ink-primary';
/** Philippine bills and coins, largest first. Cash in the drawer is always counted in PHP. */
const DENOMS = [1000, 500, 200, 100, 50, 20, 10, 5, 1, 0.25];
export const peso = (n: number) => formatMoney(n, 'PHP');

/** Login → (no open shift) count the opening cash → the POS. */
export function AuthGate({ children }: { children: ReactNode }) {
  const token = useAuth((s) => s.token);
  const session = useSession();
  const { logout } = useSessionActions();

  if (!token) return <LoginScreen />;
  if (session.isPending) return <Screen title="Loading…" />;
  if (session.isError || !session.data)
    return (
      <Screen title="Can't reach the POS server" sub={session.error?.message}>
        <div className="flex gap-2">
          <button type="button" onClick={() => void session.refetch()} className="tactile btn-yellow flex-1 py-2 rounded font-bold cursor-pointer">
            Try again
          </button>
          <button type="button" onClick={logout} className="flex-1 py-2 rounded border border-strong surface font-bold ink-primary cursor-pointer">
            Log out
          </button>
        </div>
      </Screen>
    );
  if (!session.data.shift) return <OpenShiftScreen />;
  return <>{children}</>;
}

function Screen({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="min-h-screen w-screen flex flex-col blueprint-canvas">
      <div className="industrial-stripe" />
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="surface border-2 border-brand rounded-lg w-full max-w-md shadow-modal overflow-hidden">
          <div className="px-5 py-4 bg-brand-header text-white flex items-center gap-3">
            <div className="w-9 h-9 rounded flex items-center justify-center bg-[#FACC15] text-on-yellow shrink-0">
              <WrenchIcon size={20} strokeWidth={2.4} />
            </div>
            <div className="min-w-0">
              <div className="font-bold tracking-tight">{title}</div>
              {sub && <div className="text-xs text-hdr-muted">{sub}</div>}
            </div>
          </div>
          {children && <div className="p-5 text-sm">{children}</div>}
        </div>
      </div>
    </div>
  );
}

function ErrorLine({ error }: { error: Error | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-xs font-semibold" style={{ color: 'var(--crimson)' }}>
      {error.message}
    </p>
  );
}

function LoginScreen() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const { loggedIn } = useSessionActions();
  const login = useMutation({
    mutationFn: () => api.login(username.trim(), password),
    onSuccess: ({ token, user, shift }) => loggedIn(token, { user, shift }),
  });
  return (
    <Screen title="IRONGRID Hardware POS" sub="Cashier login">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          login.mutate();
        }}
      >
        <label className="block">
          <span className="block font-bold mb-1 ink-secondary text-xs">Username</span>
          <input autoFocus required autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} className={input} />
        </label>
        <label className="block">
          <span className="block font-bold mb-1 ink-secondary text-xs">Password</span>
          <input
            required
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={input}
          />
        </label>
        <ErrorLine error={login.error} />
        <button type="submit" disabled={login.isPending} className="tactile btn-yellow w-full py-2.5 rounded font-bold cursor-pointer disabled:opacity-60">
          {login.isPending ? 'Logging in…' : 'Log in'}
        </button>
      </form>
    </Screen>
  );
}

function OpenShiftScreen() {
  const session = useSession().data!;
  const { shiftChanged, logout } = useSessionActions();
  const [total, setTotal] = useState(0);
  const open = useMutation({ mutationFn: () => api.openShift(total), onSuccess: shiftChanged });
  return (
    <Screen title={`Hello, ${session.user.full_name || session.user.username}`} sub="Count the cash in the drawer before you start selling">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          open.mutate();
        }}
      >
        <CashCounter onChange={setTotal} />
        <ErrorLine error={open.error} />
        <div className="flex gap-2">
          <button type="button" onClick={logout} className="px-4 py-2.5 rounded border border-strong surface font-bold ink-primary cursor-pointer">
            Back
          </button>
          <button type="submit" disabled={open.isPending} className="tactile btn-yellow flex-1 py-2.5 rounded font-bold cursor-pointer disabled:opacity-60">
            {open.isPending ? 'Opening…' : `Open shift with ${peso(total)}`}
          </button>
        </div>
      </form>
    </Screen>
  );
}

/** Cash count by denomination, or a single typed total. Reports the total in PHP. */
export function CashCounter({ onChange }: { onChange: (total: number) => void }) {
  const [mode, setMode] = useState<'denoms' | 'total'>('denoms');
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [typed, setTyped] = useState('');

  const sumOf = (c: Record<number, string>) => round2(DENOMS.reduce((s, d) => s + d * (Number(c[d]) || 0), 0));
  const total = mode === 'denoms' ? sumOf(counts) : round2(Number(typed) || 0);

  function setCount(d: number, v: string) {
    const next = { ...counts, [d]: v.replace(/[^0-9]/g, '') };
    setCounts(next);
    onChange(sumOf(next));
  }

  function switchMode(m: 'denoms' | 'total') {
    setMode(m);
    onChange(m === 'denoms' ? sumOf(counts) : round2(Number(typed) || 0));
  }

  const tab = (m: 'denoms' | 'total', label: string) => (
    <button
      type="button"
      onClick={() => switchMode(m)}
      className={`flex-1 py-1.5 text-xs rounded cursor-pointer ${mode === m ? 'btn-brand font-bold' : 'surface-2 ink-muted font-semibold'}`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-2.5">
      <div className="flex gap-1 p-1 rounded border border-crisp">
        {tab('denoms', 'Count bills & coins')}
        {tab('total', 'Enter total')}
      </div>
      {mode === 'denoms' ? (
        <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
          {DENOMS.map((d) => (
            <label key={d} className="flex items-center gap-2 text-xs">
              <span className="w-14 text-right font-mono-num font-bold ink-secondary">{d < 1 ? '25¢' : `₱${d}`}</span>
              <span className="ink-muted">×</span>
              <input
                inputMode="numeric"
                aria-label={`Number of ${d < 1 ? '25 centavo coins' : `${d} peso`}`}
                value={counts[d] ?? ''}
                onChange={(e) => setCount(d, e.target.value)}
                placeholder="0"
                className="w-16 surface-2 border border-crisp rounded px-2 py-1 font-mono-num ink-primary"
              />
            </label>
          ))}
        </div>
      ) : (
        <input
          autoFocus
          inputMode="decimal"
          aria-label="Total cash counted"
          value={typed}
          onChange={(e) => {
            const v = e.target.value.replace(/[^0-9.]/g, '');
            setTyped(v);
            onChange(round2(Number(v) || 0));
          }}
          placeholder="0.00"
          className={`${input} font-mono-num text-lg`}
        />
      )}
      <div className="flex items-center justify-between px-3 py-2 rounded surface-2 border border-crisp">
        <span className="text-xs font-bold ink-muted uppercase">Cash counted</span>
        <span className="font-mono-num text-lg font-bold ink-primary">{peso(total)}</span>
      </div>
    </div>
  );
}
