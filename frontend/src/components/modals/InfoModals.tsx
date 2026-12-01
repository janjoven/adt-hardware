import { usePos } from '../../store/pos';
import { Modal, ModalHeader } from '../ui/Modal';

const SHORTCUTS: [string, { k: string; yellow?: boolean }[]][] = [
  ['Focus & Select Search / Barcode', [{ k: 'F2', yellow: true }, { k: 'Ctrl+K', yellow: true }, { k: '/', yellow: true }]],
  ['Navigate Hardware Grid (2D)', [{ k: '↑ ↓ ← →' }]],
  ['Add Barcode Match / Highlighted Item', [{ k: 'Enter', yellow: true }]],
  ['Open Full Selected Item Detail Modal', [{ k: 'F3', yellow: true }, { k: 'Shift+Enter' }]],
  ['Add New Item to ERPNext', [{ k: 'F4', yellow: true }]],
  ['Hold / Park Active Cart', [{ k: 'F6' }]],
  ['Split-Payment Checkout', [{ k: 'F9', yellow: true }]],
  ['Close Modal / Clear Search', [{ k: 'Esc' }]],
  ['Show Shortcuts Cheat Sheet', [{ k: '?', yellow: true }]],
];

export function ShortcutsModal() {
  const close = usePos((s) => s.closeModal);
  return (
    <Modal size="lg" label="Keyboard Shortcuts">
      <ModalHeader title="IRONGRID Keyboard Shortcuts" sub="Fast counter navigation & barcode scanning" />
      <div className="p-5 overflow-y-auto space-y-4 text-xs">
        <div className="border border-crisp rounded divide-y divide-[var(--border-crisp)] surface-2">
          {SHORTCUTS.map(([label, keys]) => (
            <div key={label} className="px-3 py-2 flex justify-between items-center">
              <span className="font-semibold ink-primary">{label}</span>
              <div className="flex gap-1 font-mono-num">
                {keys.map(({ k, yellow }) => (
                  <kbd key={k} className={`px-1.5 py-0.5 rounded bg-hdr-kbd font-bold ${yellow ? 'text-[#FACC15]' : 'text-white'}`}>
                    {k}
                  </kbd>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="px-5 py-3 border-t border-crisp surface-2 flex justify-end">
        <button type="button" onClick={close} className="tactile btn-yellow px-4 py-1.5 rounded text-xs font-bold cursor-pointer">
          Done
        </button>
      </div>
    </Modal>
  );
}
