import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { usePosActions } from '../../hooks/actions';
import { qk, usePosProfiles, useSettings, useSyncJobs } from '../../hooks/data';
import { useCurrentSession } from '../../hooks/session';
import { api, type Item } from '../../lib/api';
import { usePos } from '../../store/pos';
import { GearIcon, MoonIcon, PlusIcon, SaveIcon, SearchIcon, SunIcon, WrenchIcon } from '../ui/icons';
import { showToast } from '../ui/toast';
import { useGridNav } from '../catalog/gridNav';

const PILL =
  'tactile rounded border border-hdr-border bg-hdr-field hover:border-[#FACC15] text-white cursor-pointer';

export function Header() {
  const { data: settings } = useSettings();
  const { data: profiles = [] } = usePosProfiles();
  const { data: sync } = useSyncJobs();
  const qc = useQueryClient();
  const theme = usePos((s) => s.theme);
  const heldCount = usePos((s) => s.heldOrders.length);
  const set = usePos((s) => s.set);
  const openModal = usePos((s) => s.openModal);
  const { user } = useCurrentSession();
  const isManager = user.role === 'manager';

  const switchProfile = useMutation({
    mutationFn: (name: string) => api.updateSettings({ pos_profile: name }),
    onSuccess: (s) => {
      qc.setQueryData(qk.settings, s);
      showToast(`Switched to ${s.pos_profile}`, 'info');
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });

  const queued = sync?.queued ?? 0;
  const live = settings?.mode === 'live';

  return (
    <header className="min-h-[56px] px-3 lg:px-4 py-1.5 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2 shrink-0 text-white border-b border-hdr-line z-20 bg-brand-header">
      {/* Logo + POS profile */}
      <div className="flex items-center gap-2.5 min-w-0 shrink-0">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded flex items-center justify-center shrink-0 shadow-sm bg-[#FACC15] text-on-yellow">
            <WrenchIcon size={18} strokeWidth={2.4} />
          </div>
          <div className="leading-tight">
            <div className="font-bold text-sm tracking-tight flex items-center gap-1.5">
              <span>IRONGRID</span>
              <span className="text-[#FACC15] font-mono-num text-xs">//</span>
              <span className="font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded bg-brand text-white tracking-wider">
                HARDWARE POS
              </span>
            </div>
            <div className="font-mono-num text-[10px] text-hdr-muted" title={settings?.company}>
              {settings?.company || 'ERPNext'}
            </div>
          </div>
        </div>

        <div className="h-6 w-px bg-hdr-hover hidden sm:block" />

        <select
          aria-label="POS Profile"
          value={settings?.pos_profile ?? ''}
          title={isManager ? 'POS Profile' : 'Only a manager can switch the POS profile'}
          disabled={!settings || switchProfile.isPending || !isManager}
          onChange={(e) => switchProfile.mutate(e.target.value)}
          className="hidden sm:block bg-hdr-field border border-hdr-border rounded px-2 py-1 text-xs font-medium text-white cursor-pointer"
        >
          {profiles.map((p) => (
            <option key={p.name} value={p.name}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      <SearchBox />

      {/* Actions & status */}
      <div className="flex items-center gap-1.5 shrink-0">
        {isManager && (
        <button
          type="button"
          title="Add New Item to ERPNext (F4)"
          onClick={() => openModal('addItem')}
          className="tactile btn-yellow flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-bold cursor-pointer shadow-sm"
        >
          <PlusIcon size={13} strokeWidth={2.6} />
          <span>New Item</span>
          <kbd className="hidden md:inline font-mono-num text-[10px] px-1 rounded bg-black/10 text-on-yellow">F4</kbd>
        </button>
        )}

        <button
          type="button"
          title={`ERPNext sync: ${queued} queued`}
          onClick={() => set({ inspTab: 'queue', modal: 'inspector' })}
          className={`${PILL} flex items-center gap-1.5 px-2 py-1.5 text-xs`}
        >
          <span
            className="w-2 h-2 rounded-full led-pulse"
            style={{ backgroundColor: sync && sync.failed > 0 ? '#DC2626' : '#059669' }}
          />
          <span className="font-mono-num text-[11px] font-bold text-white">{live ? 'LIVE API' : 'DEMO'}</span>
          {queued > 0 && (
            <span className="font-mono-num text-[10px] font-bold px-1.5 rounded bg-[#FACC15] text-on-yellow">{queued}</span>
          )}
        </button>

        <button
          type="button"
          title="Held Orders (F6 parks the cart)"
          onClick={() => openModal('held')}
          className={`${PILL} flex items-center gap-1 px-2 py-1.5 text-xs font-medium`}
        >
          <SaveIcon />
          <span
            className="font-mono-num text-[10px] font-bold px-1.5 rounded"
            style={
              heldCount > 0
                ? { background: 'var(--yellow)', color: 'var(--on-yellow)' }
                : { background: 'var(--hdr-kbd)', color: 'var(--hdr-muted)' }
            }
          >
            {heldCount}
          </span>
        </button>

        <button
          type="button"
          title="ERPNext Payload Inspector & Sync Queue"
          onClick={() => openModal('inspector')}
          className={`${PILL} px-2 py-1.5 font-mono-num text-xs font-bold`}
        >
          {'{ }'}
        </button>

        {isManager && (
          <button type="button" title="ERPNext API Configuration" aria-label="Settings" onClick={() => openModal('config')} className={`${PILL} p-1.5`}>
            <GearIcon />
          </button>
        )}

        {isManager && (
          <button type="button" title="Cashier logins and shift history" onClick={() => openModal('staff')} className={`${PILL} px-2 py-1.5 text-xs font-semibold`}>
            Staff
          </button>
        )}

        <button
          type="button"
          title="Sales and credit history reports"
          onClick={() => openModal('reports')}
          className={`${PILL} px-2 py-1.5 text-xs font-semibold`}
        >
          Reports
        </button>

        <button
          type="button"
          title="Current shift totals"
          onClick={() => openModal('shift')}
          className={`${PILL} px-2 py-1.5 text-xs font-semibold max-w-[9rem] truncate`}
        >
          {user.full_name || user.username}
        </button>

        <button
          type="button"
          title="Count the drawer, close the shift and log out"
          onClick={() => openModal('logout')}
          className={`${PILL} px-2 py-1.5 text-xs font-bold !text-[#FACC15]`}
        >
          End Shift
        </button>

        <button
          type="button"
          title="Keyboard Shortcuts (?)"
          onClick={() => openModal('shortcuts')}
          className={`${PILL} px-2 py-1.5 font-mono-num text-xs font-bold !text-[#FACC15]`}
        >
          ?
        </button>

        <button
          type="button"
          title="Toggle Blueprint Light / Dark Mode"
          aria-label="Toggle theme"
          onClick={() => set({ theme: theme === 'light' ? 'dark' : 'light' })}
          className={`${PILL} p-1.5`}
        >
          {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
        </button>
      </div>
    </header>
  );
}

/** Search + barcode input: arrows navigate the grid, Enter adds an exact barcode/SKU match or the highlighted item. */
function SearchBox() {
  const ref = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const searchQuery = usePos((s) => s.searchQuery);
  const nonce = usePos((s) => s.searchFocusNonce);
  const set = usePos((s) => s.set);
  const { addItemToCart, openItemDetail } = usePosActions();
  const navigate = useGridNav();

  useEffect(() => {
    if (nonce === 0 || !ref.current) return;
    const el = ref.current;
    el.focus();
    el.select();
    el.classList.remove('search-pulse');
    void el.offsetWidth; // restart the animation
    el.classList.add('search-pulse');
  }, [nonce]);

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    const dirs: Record<string, 'right' | 'left' | 'down' | 'up'> = {
      ArrowRight: 'right',
      ArrowLeft: 'left',
      ArrowDown: 'down',
      ArrowUp: 'up',
    };
    if (dirs[e.key]) {
      e.preventDefault();
      navigate(dirs[e.key]);
      return;
    }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const selected = usePos.getState().selectedItemCode;
    if (e.shiftKey) {
      if (selected) openItemDetail(selected);
      return;
    }
    const q = e.currentTarget.value.trim().toLowerCase();
    if (q) {
      const items = qc.getQueryData<Item[]>(qk.items) ?? [];
      const exact = items.find((i) => (i.barcode || '').toLowerCase() === q || i.item_code.toLowerCase() === q);
      if (exact) {
        addItemToCart(exact.item_code, 1);
        set({ searchQuery: '' });
        return;
      }
    }
    if (selected) addItemToCart(selected, 1);
  }

  return (
    <div className="flex-1 max-w-lg min-w-[200px] relative">
      <div className="absolute inset-y-0 left-2.5 flex items-center pointer-events-none text-hdr-muted">
        <SearchIcon size={15} />
      </div>
      <input
        ref={ref}
        id="barcodeSearchInput"
        type="text"
        autoComplete="off"
        aria-label="Search or scan barcode"
        placeholder="Scan EAN-13 barcode, SKU, brand, or hardware item..."
        value={searchQuery}
        onChange={(e) => set({ searchQuery: e.target.value })}
        onKeyDown={onKeyDown}
        className="w-full bg-hdr-field border border-hdr-border rounded pl-8 pr-28 py-1.5 text-xs sm:text-sm text-white placeholder:text-hdr-placeholder font-medium"
      />
      <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1 pointer-events-none">
        <kbd className="font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded bg-hdr-kbd border border-hdr-border text-[#FACC15]">
          F2
        </kbd>
        <kbd className="hidden sm:inline font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded bg-hdr-kbd border border-hdr-border text-hdr-muted">
          Ctrl+K
        </kbd>
      </div>
    </div>
  );
}

export function Footer() {
  const openModal = usePos((s) => s.openModal);
  const k = 'px-1 rounded bg-hdr-field font-bold';
  return (
    <footer className="h-[28px] shrink-0 px-3 lg:px-4 border-t border-hdr-line text-[10.5px] font-mono-num text-hdr-muted flex items-center justify-between gap-3 overflow-x-auto bg-brand-deep">
      <div className="flex items-center gap-2.5 whitespace-nowrap">
        <span><kbd className={`${k} text-[#FACC15]`}>F2 / /</kbd> Search</span>
        <span>&bull;</span>
        <span><kbd className={`${k} text-white`}>&uarr;&darr;&larr;&rarr;</kbd> Navigate</span>
        <span>&bull;</span>
        <span><kbd className={`${k} text-white`}>Enter</kbd> Add to Cart</span>
        <span>&bull;</span>
        <span><kbd className={`${k} text-[#FACC15]`}>F3</kbd> Item Details</span>
        <span>&bull;</span>
        <span><kbd className={`${k} text-white`}>F4</kbd> New ERPNext Item</span>
        <span>&bull;</span>
        <span><kbd className={`${k} text-white`}>F6</kbd> Hold</span>
        <span>&bull;</span>
        <span><kbd className={`${k} text-[#FACC15]`}>F9</kbd> Pay</span>
      </div>
      <button
        type="button"
        onClick={() => openModal('shortcuts')}
        className="whitespace-nowrap hover:text-[#FACC15] cursor-pointer font-bold text-hdr-soft"
      >
        [<span className="text-[#FACC15]">?</span>] All Shortcuts
      </button>
    </footer>
  );
}
