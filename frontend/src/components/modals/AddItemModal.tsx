import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { qk, useCurrency, useItemGroups, useSettings } from '../../hooks/data';
import { api, type Item, type Settings } from '../../lib/api';
import { CURRENCY, fromDisplayRate } from '../../lib/money';
import { ITEM_CATEGORY, buildItemDocPayload, buildNewItemPayload, type NewItemForm } from '../../lib/payloads';
import { usePos } from '../../store/pos';
import { JsonPre } from '../ui/bits';
import { Modal } from '../ui/Modal';
import { copyToClipboard, showToast } from '../ui/toast';

const UOMS = ['Pc', 'Bag', 'Sheet', 'Gal', 'Meter', 'Kg', 'Box', 'Roll', 'Set'];

export function AddItemModal() {
  const { data: settings } = useSettings();
  const { data: groups = [] } = useItemGroups();
  if (!settings || groups.length === 0) return null;
  return <AddItem settings={settings} groups={groups.map((g) => g.name)} />;
}

function AddItem({ settings, groups }: { settings: Settings; groups: string[] }) {
  const qc = useQueryClient();
  const cur = useCurrency();
  const { closeModal, set } = usePos.getState();
  const nameRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [f, setF] = useState<NewItemForm>({
    item_code: '',
    item_group: groups[0],
    item_name: '',
    brand: '',
    stock_uom: 'Pc',
    rate: '',
    cost: '',
    opening_stock: '25',
    bin_location: 'Aisle A-05',
    barcode: '',
    description: '',
    is_stock_item: true,
  });
  const up = (patch: Partial<NewItemForm>) => setF((prev) => ({ ...prev, ...patch }));

  async function autoSku(group = f.item_group) {
    try {
      up({ item_code: (await api.nextSku(group)).item_code });
    } catch (e) {
      showToast((e as Error).message, 'error');
    }
  }

  useEffect(() => {
    void autoSku();
    setTimeout(() => nameRef.current?.focus(), 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const create = useMutation({
    mutationFn: () =>
      api.createItem({
        item_code: f.item_code.trim().toUpperCase(),
        item_name: f.item_name.trim(),
        item_group: f.item_group,
        brand: f.brand.trim() || 'Generic',
        stock_uom: f.stock_uom,
        standard_rate: fromDisplayRate(f.rate, cur),
        valuation_rate: fromDisplayRate(f.cost || 0, cur),
        opening_stock: f.is_stock_item ? Number(f.opening_stock) || 0 : 0,
        bin_location: f.bin_location.trim() || 'Aisle A-05',
        is_stock_item: f.is_stock_item,
        description: f.description.trim(),
        barcode: f.barcode.trim() || null,
      }),
    onSuccess: (item) => {
      qc.setQueryData<Item[]>(qk.items, (old) => [item, ...(old ?? [])]);
      qc.invalidateQueries({ queryKey: qk.syncJobs });
      const s = usePos.getState();
      set({
        newCodes: [...s.newCodes, item.item_code],
        selectedItemCode: item.item_code,
        activeCategory: 'All',
        lastItemPayload: buildItemDocPayload(item, settings),
        modal: null,
      });
      showToast(`Added ${item.item_code} · ERPNext create queued.`, 'success');
    },
    onError: (e: Error) => setError(e.message),
  });

  const preview = buildNewItemPayload(f, settings);
  const input = 'w-full surface-2 border border-crisp rounded px-2.5 py-2 ink-primary';
  const sym = CURRENCY[cur].sym;

  return (
    <Modal size="5xl" label="Add New Item to ERPNext">
      <div className="px-5 py-3.5 text-white border-b border-hdr-line flex items-center justify-between bg-brand-header">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded flex items-center justify-center font-bold text-base bg-[#FACC15] text-on-yellow">+</div>
          <div>
            <h2 className="font-bold text-base tracking-tight">Add New Item to ERPNext</h2>
            <p className="font-mono-num text-[11px] text-hdr-muted">POST /api/resource/Item &middot; saved here, then synced to ERPNext</p>
          </div>
        </div>
        <button type="button" aria-label="Close" onClick={closeModal} className="px-2.5 py-1 rounded bg-hdr-field text-white font-bold cursor-pointer">
          &times;
        </button>
      </div>

      <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12">
        <form
          id="addItemForm"
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            create.mutate();
          }}
          className="lg:col-span-7 p-5 space-y-3 text-xs border-b lg:border-b-0 lg:border-r border-crisp"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Item Code (SKU)" required>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  required
                  maxLength={40}
                  placeholder="HW-PT-017"
                  value={f.item_code}
                  onChange={(e) => up({ item_code: e.target.value })}
                  className={`${input} flex-1 font-mono-num font-bold uppercase`}
                />
                <button
                  type="button"
                  onClick={() => autoSku()}
                  className="tactile px-2.5 py-2 rounded border border-strong surface font-mono-num text-[11px] font-bold ink-primary cursor-pointer shrink-0"
                >
                  Auto-SKU
                </button>
              </div>
            </Field>
            <Field label="Item Group" required>
              <select
                required
                value={f.item_group}
                onChange={(e) => up({ item_group: e.target.value })}
                className={`${input} font-semibold cursor-pointer`}
              >
                {groups.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </Field>
            <div className="sm:col-span-2">
              <Field label="Item Category">
                <input
                  type="text"
                  readOnly
                  value={ITEM_CATEGORY}
                  title="Fixed for every item added from this POS"
                  className={`${input} font-semibold opacity-70 cursor-not-allowed`}
                />
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Item Name" required>
                <input
                  ref={nameRef}
                  type="text"
                  required
                  maxLength={200}
                  placeholder="e.g., DeWalt 20V Brushless Impact Driver"
                  value={f.item_name}
                  onChange={(e) => up({ item_name: e.target.value })}
                  className={`${input} font-semibold`}
                />
              </Field>
            </div>
            <Field label="Brand">
              <input type="text" maxLength={80} placeholder="Makita, Bosch, Boysen, Stanley..." value={f.brand} onChange={(e) => up({ brand: e.target.value })} className={input} />
            </Field>
            <Field label="Stock UOM" required>
              <select required value={f.stock_uom} onChange={(e) => up({ stock_uom: e.target.value })} className={`${input} font-semibold cursor-pointer`}>
                {UOMS.map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
            </Field>
            <Field label={`Selling Rate (${sym})`} required>
              <input type="number" required min="0.01" step="0.01" placeholder="1250.00" value={f.rate} onChange={(e) => up({ rate: e.target.value })} className={`${input} font-mono-num font-bold text-right`} />
            </Field>
            <Field label={`Valuation Cost (${sym})`}>
              <input type="number" min="0" step="0.01" placeholder="920.00" value={f.cost} onChange={(e) => up({ cost: e.target.value })} className={`${input} font-mono-num text-right`} />
            </Field>
            <Field label="Opening Stock">
              <input
                type="number"
                min="0"
                step="0.5"
                disabled={!f.is_stock_item}
                value={f.opening_stock}
                onChange={(e) => up({ opening_stock: e.target.value })}
                className={`${input} font-mono-num font-bold text-right disabled:opacity-50`}
              />
            </Field>
            <Field label="Bin Location">
              <input type="text" maxLength={40} placeholder="Aisle A-05" value={f.bin_location} onChange={(e) => up({ bin_location: e.target.value })} className={`${input} font-mono-num`} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Barcode (EAN-13)">
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    maxLength={32}
                    placeholder="Leave blank to auto-generate"
                    value={f.barcode}
                    onChange={(e) => up({ barcode: e.target.value })}
                    className={`${input} flex-1 font-mono-num`}
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        up({ barcode: (await api.newBarcode()).barcode });
                      } catch (e) {
                        showToast((e as Error).message, 'error');
                      }
                    }}
                    className="tactile px-2.5 py-2 rounded border border-strong surface font-mono-num text-[11px] font-bold ink-primary cursor-pointer shrink-0"
                  >
                    Gen EAN-13
                  </button>
                </div>
              </Field>
            </div>
            <div className="sm:col-span-2">
              <Field label="Technical Specification / Description">
                <textarea
                  rows={2}
                  placeholder="Dimensions, voltage, grade, or packaging notes..."
                  value={f.description}
                  onChange={(e) => up({ description: e.target.value })}
                  className="w-full surface-2 border border-crisp rounded px-2.5 py-1.5 ink-primary resize-none"
                />
              </Field>
            </div>
            <div className="sm:col-span-2 flex items-center justify-between p-2.5 rounded border border-crisp surface-2">
              <div>
                <div className="font-bold ink-primary">
                  Maintain Stock (<span className="font-mono-num">is_stock_item: 1</span>)
                </div>
                <div className="text-[11px] ink-muted">
                  Track bin stock in <span className="font-mono-num font-bold ink-secondary">{settings.warehouse}</span>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  className="sr-only peer"
                  aria-label="Maintain stock"
                  checked={f.is_stock_item}
                  onChange={(e) => up({ is_stock_item: e.target.checked })}
                />
                <div className="toggle-track peer-checked:bg-brand peer-focus-visible:ring-2 peer-focus-visible:ring-brand-bright" />
              </label>
            </div>
          </div>

          {error && (
            <div role="alert" className="p-3 rounded border border-[#DC2626] text-xs" style={{ backgroundColor: 'var(--crimson-soft)', color: 'var(--crimson)' }}>
              {error}
            </div>
          )}
        </form>

        <div className="lg:col-span-5 flex flex-col blueprint-canvas">
          <div className="px-4 py-2.5 border-b border-crisp surface-2 flex items-center justify-between">
            <div>
              <div className="font-mono-num text-[11px] font-bold ink-primary">POST /api/resource/Item</div>
              <div className="text-[10px] ink-muted">Live ERPNext Item Payload Preview</div>
            </div>
            <button
              type="button"
              onClick={() => copyToClipboard(JSON.stringify(preview, null, 2))}
              className="tactile px-2.5 py-1 rounded border border-strong surface font-mono-num text-[11px] font-bold ink-primary cursor-pointer"
            >
              Copy JSON
            </button>
          </div>
          <div className="flex-1 p-4 overflow-auto">
            <JsonPre value={preview} className="text-[11px] leading-relaxed whitespace-pre-wrap break-words" />
          </div>
        </div>
      </div>

      <div className="px-5 py-3 border-t border-crisp surface-2 flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono-num text-[11px] ink-secondary">
          Target:{' '}
          <strong className="px-1.5 py-0.5 rounded bg-hdr-kbd text-[#FACC15]">
            {settings.mode === 'live' ? `LIVE: ${settings.site_url}` : 'DEMO MODE'}
          </strong>
        </span>
        <div className="flex items-center gap-2">
          <button type="button" onClick={closeModal} className="px-3.5 py-2 rounded border border-crisp surface text-xs font-bold ink-secondary cursor-pointer">
            Cancel (Esc)
          </button>
          <button
            type="submit"
            form="addItemForm"
            disabled={create.isPending}
            className="tactile btn-yellow px-5 py-2 rounded text-xs font-bold cursor-pointer shadow-sm disabled:opacity-45"
          >
            {create.isPending ? 'Saving…' : 'Create & Queue for ERPNext'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block font-bold mb-1 ink-primary">
        {label} {required && <span className="text-[#DC2626]">*</span>}
      </span>
      {children}
    </label>
  );
}
