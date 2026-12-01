import { create } from 'zustand';

export type ToastType = 'success' | 'warning' | 'error' | 'info';

interface ToastItem {
  id: number;
  msg: string;
  type: ToastType;
  leaving: boolean;
}

const useToasts = create<{ items: ToastItem[] }>(() => ({ items: [] }));
let seq = 0;

/** Same timings as the legacy showToast(): visible 2.5s, 180ms fade. */
export function showToast(msg: string, type: ToastType = 'info') {
  const id = ++seq;
  useToasts.setState((s) => ({ items: [...s.items, { id, msg, type, leaving: false }] }));
  setTimeout(() => {
    useToasts.setState((s) => ({ items: s.items.map((t) => (t.id === id ? { ...t, leaving: true } : t)) }));
    setTimeout(() => useToasts.setState((s) => ({ items: s.items.filter((t) => t.id !== id) })), 190);
  }, 2500);
}

const COLORS: Record<ToastType, { bg: string; fg: string }> = {
  success: { bg: '#059669', fg: '#FFFFFF' },
  warning: { bg: 'var(--yellow)', fg: 'var(--on-yellow)' },
  error: { bg: '#DC2626', fg: '#FFFFFF' },
  info: { bg: 'var(--brand-header)', fg: '#FFFFFF' },
};

export function Toaster() {
  const items = useToasts((s) => s.items);
  return (
    <div
      className="fixed bottom-9 left-1/2 -translate-x-1/2 z-[100] flex flex-col gap-1.5 pointer-events-none"
      role="status"
      aria-live="polite"
    >
      {items.map((t) => (
        <div
          key={t.id}
          className="px-3.5 py-2 rounded shadow-lg font-medium text-xs flex items-center gap-2 anim-modal"
          style={{
            backgroundColor: COLORS[t.type].bg,
            color: COLORS[t.type].fg,
            opacity: t.leaving ? 0 : undefined,
            transition: 'opacity 180ms ease',
          }}
        >
          {t.msg}
        </div>
      ))}
    </div>
  );
}

export async function copyToClipboard(text: string) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      // Plain-HTTP LAN access (e.g. http://192.168.x.x) has no Clipboard API; use the legacy path.
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (!ok) throw new Error('execCommand copy failed');
    }
    showToast('Copied to clipboard!', 'success');
  } catch {
    showToast('Copy failed.', 'warning');
  }
}
