import { useMutation, useQueryClient } from '@tanstack/react-query';
import { usePosActions } from '../../hooks/actions';
import { qk, useCart, useCurrency, useItems, useSelectedCustomer, useSettings, useSyncJobs } from '../../hooks/data';
import { api } from '../../lib/api';
import { formatMoney } from '../../lib/money';
import { buildItemDocPayload, buildPosInvoicePayload } from '../../lib/payloads';
import { type InspTab, usePos } from '../../store/pos';
import { JsonPre } from '../ui/bits';
import { Drawer, ModalHeader } from '../ui/Modal';
import { copyToClipboard, showToast } from '../ui/toast';

export function HeldDrawer() {
  const held = usePos((s) => s.heldOrders);
  const cur = useCurrency();
  const { restoreHeld, deleteHeld } = usePosActions();
  return (
    <Drawer label="Held Orders">
      <ModalHeader title="Held Orders (Drafts)" sub="Park, restore, or delete pending hardware orders" />
      <div className="flex-1 overflow-y-auto p-4 space-y-2.5 blueprint-canvas">
        {held.length === 0 ? (
          <div className="text-center py-12 text-xs ink-muted">No held orders. Press F6 to park an active cart.</div>
        ) : (
          held.map((h) => (
            <div key={h.id} className="surface border border-crisp rounded-md p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono-num text-xs font-bold ink-primary">{h.id}</span>
                  <span className="text-[10px] ink-muted">{h.timestamp}</span>
                </div>
                <div className="text-xs font-semibold ink-secondary truncate">{h.customer}</div>
                <div className="text-[10px] ink-muted truncate">
                  {h.refNote} &middot; {h.cart.length} line(s)
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="font-mono-num text-xs font-bold ink-primary mr-1">{formatMoney(h.grandTotal, cur)}</span>
                <button type="button" onClick={() => restoreHeld(h.id)} className="tactile btn-yellow px-2.5 py-1.5 rounded text-xs font-bold cursor-pointer">
                  Restore
                </button>
                <button
                  type="button"
                  aria-label={`Delete ${h.id}`}
                  onClick={() => deleteHeld(h.id)}
                  className="tactile px-2 py-1.5 rounded border border-crisp text-xs ink-muted hover:text-[#DC2626] cursor-pointer"
                >
                  &times;
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </Drawer>
  );
}

const TABS: [InspTab, string][] = [
  ['invoice', 'Sales Invoice'],
  ['item', 'Recent Item'],
  ['queue', 'Sync Queue'],
];

export function InspectorDrawer() {
  const tab = usePos((s) => s.inspTab);
  const set = usePos((s) => s.set);
  const { data: sync } = useSyncJobs();
  const doc = useInspectorDoc(tab);

  return (
    <Drawer size="2xl" label="ERPNext Payload Inspector">
      <ModalHeader
        title={
          <span className="flex items-center gap-2">
            ERPNext Payload Inspector &amp; Sync Queue
            <span className="font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#FACC15] text-on-yellow">LIVE</span>
          </span>
        }
        sub="Sales Invoice and Item JSON & ERPNext outbox"
      />
      <div className="px-4 pt-2 border-b border-crisp surface-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 overflow-x-auto" role="tablist">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => set({ inspTab: id })}
              className={`px-2.5 py-2 text-xs border-b-2 cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                tab === id ? 'font-bold border-brand ink-primary' : 'font-medium border-transparent ink-muted'
              }`}
            >
              <span>{label}</span>
              {id === 'queue' && (
                <span className="font-mono-num text-[10px] font-bold px-1.5 rounded bg-[#FACC15] text-on-yellow">{sync?.queued ?? 0}</span>
              )}
            </button>
          ))}
        </div>
        {tab !== 'queue' && doc && (
          <button
            type="button"
            onClick={() => copyToClipboard(JSON.stringify(doc, null, 2))}
            className="tactile mb-1.5 px-2.5 py-1 rounded border border-strong surface font-mono-num text-[11px] font-bold ink-primary cursor-pointer"
          >
            Copy JSON
          </button>
        )}
      </div>
      <div className="flex-1 overflow-auto p-5 blueprint-canvas">
        {tab === 'queue' ? (
          <SyncQueue />
        ) : doc ? (
          <JsonPre value={doc} className="text-[11.5px] leading-relaxed whitespace-pre-wrap break-words" />
        ) : (
          <div className="text-xs ink-muted">Loading…</div>
        )}
      </div>
    </Drawer>
  );
}

function useInspectorDoc(tab: InspTab) {
  const { data: settings } = useSettings();
  const { data: items = [] } = useItems();
  const customer = useSelectedCustomer();
  const { lines, totals } = useCart();
  const s = usePos();
  if (!settings) return null;
  if (tab === 'invoice')
    return buildPosInvoicePayload({
      s: settings,
      customer,
      lines,
      totals,
      vatMode: s.vatMode,
      discountVal: s.discountVal,
      discountType: s.discountType,
      refNote: s.orderRefNote,
    });
  if (tab === 'item') return s.lastItemPayload ?? (items[0] ? buildItemDocPayload(items[0], settings) : {});
  return null;
}

function SyncQueue() {
  const { data, isLoading } = useSyncJobs();
  const { data: settings } = useSettings();
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: qk.syncJobs });
    qc.invalidateQueries({ queryKey: qk.items }); // erp_sync_status badges
  };
  const run = useMutation({
    mutationFn: api.runSync,
    onSuccess: (r) => {
      refresh();
      if (r.skipped_reason) showToast(r.skipped_reason, 'warning');
      else if (r.processed === 0) showToast('Nothing due to sync.', 'info');
      else
        showToast(
          `Synced ${r.synced} · retrying ${r.retrying} · failed ${r.failed}`,
          r.failed || r.retrying ? 'warning' : 'success',
        );
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });
  const retry = useMutation({
    mutationFn: (id: number) => api.retrySyncJob(id),
    onSuccess: () => {
      refresh();
      showToast('Job requeued.', 'success');
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });
  const retryAll = useMutation({
    mutationFn: api.retryFailedSync,
    onSuccess: (r) => {
      refresh();
      showToast(`Requeued ${r.requeued} failed job(s).`, 'success');
    },
    onError: (e: Error) => showToast(e.message, 'error'),
  });
  const btn = 'tactile px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer disabled:opacity-45 border border-crisp surface-2 ink-primary';
  return (
    <div className="space-y-3">
      <div className="p-3 rounded border border-crisp surface flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-bold text-xs ink-primary">ERPNext Sync Log &amp; Outbox</div>
          <div className="text-[11px] ink-muted">
            Items, customers, sales and payments waiting to be pushed to ERPNext by the server
            {settings && <> &middot; {settings.mode === 'live' ? `Live: ${settings.site_url || 'no site URL'}` : 'Demo mode (no ERPNext calls)'}</>}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div className="font-mono-num text-[11px] ink-secondary">
            <strong className="ink-primary">{data?.queued ?? 0}</strong> queued &middot; <strong className="ink-primary">{data?.failed ?? 0}</strong> failed
          </div>
          {(data?.failed ?? 0) > 0 && (
            <button type="button" className={btn} disabled={retryAll.isPending} onClick={() => retryAll.mutate()}>
              Retry failed
            </button>
          )}
          <button type="button" className={`${btn} btn-yellow`} disabled={run.isPending} onClick={() => run.mutate()}>
            {run.isPending ? 'Syncing…' : 'Sync now'}
          </button>
        </div>
      </div>
      <div className="space-y-2">
        {isLoading ? (
          <div className="p-6 text-center text-xs ink-muted surface rounded border border-crisp">Loading…</div>
        ) : !data || data.jobs.length === 0 ? (
          <div className="p-6 text-center text-xs ink-muted surface rounded border border-crisp">
            No ERPNext activity logged yet.
          </div>
        ) : (
          data.jobs.map((j) => {
            const style =
              j.status === 'synced'
                ? { background: 'var(--emerald-soft)', color: 'var(--emerald)' }
                : j.status === 'failed'
                  ? { background: 'var(--crimson-soft)', color: 'var(--crimson)' }
                  : { background: 'var(--amber-soft)', color: 'var(--amber)' };
            const endpoint = `${j.method} /api/resource/${j.doctype}${j.method === 'PUT' ? `/${j.ref_id}` : ''}`;
            return (
              <div key={j.id} className="p-3 rounded border border-crisp surface flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        j.doctype === 'Item' ? 'bg-[#FACC15] text-on-yellow' : 'bg-brand text-white'
                      }`}
                    >
                      {j.doctype} {j.method}
                    </span>
                    <span className="font-bold truncate ink-primary">{j.label}</span>
                  </div>
                  <div className="font-mono-num text-[10px] ink-muted mt-0.5">
                    {endpoint} &middot; {new Date(j.created_at).toLocaleTimeString()}
                    {j.attempts > 0 && j.status !== 'synced' && <> &middot; attempt {j.attempts}</>}
                    {j.erp_name && j.status === 'synced' && <> &middot; ERPNext: {j.erp_name}</>}
                  </div>
                  {j.last_error && (
                    <div className="font-mono-num text-[10px] mt-0.5 break-words" style={{ color: 'var(--crimson)' }}>
                      {j.last_error}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {j.status !== 'synced' && j.last_error && (
                    <button type="button" className={btn} disabled={retry.isPending} onClick={() => retry.mutate(j.id)}>
                      Retry
                    </button>
                  )}
                  <span className="font-mono-num text-[10px] font-bold px-2 py-0.5 rounded capitalize" style={style}>
                    {j.status}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
