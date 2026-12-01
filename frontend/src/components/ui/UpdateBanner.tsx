import { useEffect, useState } from 'react';

type Apply = () => void;
let pending: Apply | null = null;
const listeners = new Set<(apply: Apply) => void>();

/** Called by the service worker registration when a new build is waiting. */
export function announceUpdate(apply: Apply) {
  pending = apply;
  listeners.forEach((l) => l(apply));
}

/**
 * Bar shown when a new version of the app has been deployed. The cart is kept in localStorage,
 * so reloading mid-sale doesn't lose it.
 */
export function UpdateBanner() {
  const [apply, setApply] = useState<Apply | null>(() => pending);
  useEffect(() => {
    const l = (a: Apply) => setApply(() => a);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  if (!apply) return null;
  return (
    <div
      role="status"
      className="fixed bottom-12 left-1/2 -translate-x-1/2 z-[60] flex items-center gap-3 px-4 py-2.5 rounded-lg shadow-modal bg-brand text-white text-xs font-bold"
    >
      <span>A new version of the POS is available.</span>
      <button type="button" onClick={apply} className="tactile btn-yellow px-3 py-1.5 rounded cursor-pointer">
        Reload now
      </button>
    </div>
  );
}
