import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { api, authToken, type Session } from '../lib/api';
import { usePos } from '../store/pos';

/** Mirrors the stored token so React re-renders on login / logout. */
export const useAuth = create<{ token: string | null; setToken: (t: string | null) => void }>((set) => ({
  token: authToken.get(),
  setToken: (t) => {
    if (t) authToken.set(t);
    else authToken.clear();
    set({ token: t });
  },
}));

// Expired token or disabled user: back to the login screen.
authToken.onUnauthorized(() => useAuth.setState({ token: null }));

export const sessionKey = ['session'] as const;

/** Reload the session when the shift disappears, so the opening-cash screen shows. */
export function watchShift(qc: QueryClient) {
  authToken.onShiftGone(() => void qc.invalidateQueries({ queryKey: sessionKey }));
}

export function useSession() {
  const token = useAuth((s) => s.token);
  return useQuery({ queryKey: [...sessionKey, token], queryFn: api.me, enabled: !!token, retry: 1, staleTime: Infinity });
}

/** The logged-in session; only call below <AuthGate>, where it is always loaded. */
export function useCurrentSession(): Session {
  return useSession().data!;
}

export function useIsManager(): boolean {
  return useSession().data?.user.role === 'manager';
}

export function useSessionActions() {
  const qc = useQueryClient();
  const setToken = useAuth((s) => s.setToken);
  return {
    loggedIn(token: string, session: Session) {
      qc.setQueryData([...sessionKey, token], session);
      setToken(token);
    },
    shiftChanged(shift: Session['shift']) {
      const token = useAuth.getState().token;
      qc.setQueryData<Session>([...sessionKey, token], (s) => (s ? { ...s, shift } : s));
    },
    logout() {
      setToken(null);
      qc.clear();
      // The next cashier starts with an empty counter.
      usePos.getState().set({
        cart: [],
        customerName: null,
        orderRefNote: '',
        discountVal: 0,
        paymentRows: [{ mode: 'Cash', amount: 0, reference: '' }],
        modal: null,
        lastInvoice: null,
      });
    },
  };
}
