import { type ReactNode, useEffect, useRef } from 'react';
import { usePos } from '../../store/pos';

const MAX_W: Record<string, string> = {
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
  '4xl': 'max-w-4xl',
  '5xl': 'max-w-5xl',
};

/** Centered modal shell matching the legacy markup. Esc is handled by the global shortcut hook. */
export function Modal({
  size = 'lg',
  label,
  children,
}: {
  size?: keyof typeof MAX_W;
  label: string;
  children: ReactNode;
}) {
  const close = usePos((s) => s.closeModal);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Move focus into the dialog so screen readers announce it and keystrokes don't hit the page
    // behind. Modals that want a specific field focused do that themselves.
    const prev = document.activeElement as HTMLElement | null;
    panel.current?.focus({ preventScroll: true });
    return () => prev?.focus?.({ preventScroll: true });
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-backdrop p-3 sm:p-4 anim-fade"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className={`surface border-2 border-brand rounded-lg w-full ${MAX_W[size]} max-h-[92vh] flex flex-col overflow-hidden anim-modal outline-none shadow-modal`}
      >
        {children}
      </div>
    </div>
  );
}

/** Right-hand drawer shell (Held Orders, Inspector). */
export function Drawer({ size = 'md', label, children }: { size?: 'md' | '2xl'; label: string; children: ReactNode }) {
  const close = usePos((s) => s.closeModal);
  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-backdrop-light anim-fade"
      onMouseDown={(e) => e.target === e.currentTarget && close()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={`surface border-l-2 border-brand w-full ${MAX_W[size]} h-full flex flex-col anim-drawer shadow-modal`}
      >
        {children}
      </div>
    </div>
  );
}

export function CloseX({ className = '' }: { className?: string }) {
  const close = usePos((s) => s.closeModal);
  return (
    <button
      type="button"
      onClick={close}
      aria-label="Close"
      className={`px-2.5 py-1 rounded bg-hdr-field hover:bg-hdr-hover text-white font-bold cursor-pointer ${className}`}
    >
      &times;
    </button>
  );
}

/** Brand header bar used by every modal/drawer. */
export function ModalHeader({ title, sub, children }: { title: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="px-5 py-3.5 text-white border-b border-hdr-line flex items-center justify-between gap-3 bg-brand-header">
      <div className="min-w-0">
        <h2 className="font-bold text-base tracking-tight">{title}</h2>
        {sub && <p className="text-xs text-hdr-muted">{sub}</p>}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {children}
        <CloseX />
      </div>
    </div>
  );
}
