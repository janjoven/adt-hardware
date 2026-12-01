import { memo, useEffect, useState } from 'react';
import { usePosActions } from '../../hooks/actions';
import { useCurrency, useFilteredCatalog, useItemGroups, useItems, useSettings } from '../../hooks/data';
import type { Item } from '../../lib/api';
import { type Currency, fmtQty, formatMoney, round2, toDisplayRate } from '../../lib/money';
import { type SortBy, usePos } from '../../store/pos';
import { StockBadge } from '../ui/bits';
import { CategoryIcon, EyeIcon } from '../ui/icons';
import { CATALOG_GRID_ID } from './gridNav';

export function CatalogPanel() {
  const items = useFilteredCatalog();
  const { isLoading, error } = useItems();
  const selected = usePos((s) => s.selectedItemCode);
  const set = usePos((s) => s.set);

  // Legacy renderCatalog(): keep the highlight on a visible item.
  useEffect(() => {
    if (items.length > 0 && !items.some((i) => i.item_code === selected)) set({ selectedItemCode: items[0].item_code });
  }, [items, selected, set]);

  return (
    <section className="w-full lg:w-[62%] h-[54%] lg:h-full flex flex-col border-b lg:border-b-0 lg:border-r border-crisp overflow-hidden">
      <CategoryTabs />
      <CatalogToolbar count={items.length} />
      <div className="flex-1 overflow-y-auto p-3 lg:p-3.5 blueprint-canvas">
        {isLoading ? (
          <div className="h-full flex items-center justify-center font-mono-num text-xs ink-muted">Loading catalog…</div>
        ) : error ? (
          <div className="h-full flex items-center justify-center text-xs" style={{ color: 'var(--crimson)' }}>
            Could not load the catalog: {(error as Error).message}
          </div>
        ) : items.length === 0 ? (
          <EmptyCatalog />
        ) : (
          <CatalogGrid items={items} selected={selected} />
        )}
      </div>
      <SpecBar />
    </section>
  );
}

function CategoryTabs() {
  const { data: groups = [] } = useItemGroups();
  const active = usePos((s) => s.activeCategory);
  const set = usePos((s) => s.set);
  const cats = ['All', ...groups.map((g) => g.name)];
  return (
    <div className="surface border-b border-crisp px-3 lg:px-4 py-2 flex items-center gap-1.5 overflow-x-auto shrink-0" role="tablist" aria-label="Item group">
      {cats.map((cat) => (
        <button
          key={cat}
          type="button"
          role="tab"
          aria-selected={active === cat}
          onClick={() => set({ activeCategory: cat })}
          className={`tactile px-3 py-1.5 rounded text-xs font-bold whitespace-nowrap cursor-pointer ${
            active === cat ? 'btn-brand shadow-sm' : 'surface-2 ink-secondary border border-crisp hover:border-brand'
          }`}
        >
          {cat}
        </button>
      ))}
    </div>
  );
}

function CatalogToolbar({ count }: { count: number }) {
  const { data: settings } = useSettings();
  const inStockOnly = usePos((s) => s.inStockOnly);
  const sortBy = usePos((s) => s.sortBy);
  const set = usePos((s) => s.set);
  const openModal = usePos((s) => s.openModal);
  return (
    <div className="surface-2 border-b border-crisp px-3 lg:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
      <div className="flex items-center gap-2.5">
        <span className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded surface border border-crisp ink-primary">
          {settings?.warehouse ?? '…'}
        </span>
        <span className="font-mono-num text-[11px] ink-secondary">
          <strong>{count}</strong> items
        </span>
        <label className="flex items-center gap-1 text-[11px] font-semibold ink-secondary cursor-pointer">
          <input
            type="checkbox"
            checked={inStockOnly}
            onChange={(e) => set({ inStockOnly: e.target.checked })}
            className="accent-[var(--brand)] rounded cursor-pointer"
          />
          <span>In Stock</span>
        </label>
      </div>
      <div className="flex items-center gap-2">
        <select
          aria-label="Sort Catalog"
          value={sortBy}
          onChange={(e) => set({ sortBy: e.target.value as SortBy })}
          className="surface border border-crisp rounded px-2 py-1 text-[11px] font-semibold ink-primary cursor-pointer"
        >
          <option value="default">Sort: Featured</option>
          <option value="name_asc">Name (A-Z)</option>
          <option value="price_asc">Price (Low-High)</option>
          <option value="price_desc">Price (High-Low)</option>
          <option value="stock_asc">Stock (Low-High)</option>
        </select>
        <button
          type="button"
          onClick={() => openModal('addItem')}
          className="tactile btn-brand px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer"
        >
          + Add to ERPNext
        </button>
      </div>
    </div>
  );
}

function EmptyCatalog() {
  const openModal = usePos((s) => s.openModal);
  return (
    <div className="h-full flex items-center justify-center">
      <div className="text-center py-12 space-y-2 ink-muted">
        <div className="font-mono-num text-xs font-bold uppercase tracking-wider">No Matching Hardware Items</div>
        <p className="text-xs">Try another search or create this SKU directly in ERPNext.</p>
        <button
          type="button"
          onClick={() => openModal('addItem')}
          className="tactile btn-yellow px-3.5 py-1.5 rounded text-xs font-bold cursor-pointer"
        >
          + Add Item to ERPNext
        </button>
      </div>
    </div>
  );
}

function CatalogGrid({ items, selected }: { items: Item[]; selected: string | null }) {
  const cur = useCurrency();
  const flash = usePos((s) => s.flash);
  const newCodes = usePos((s) => s.newCodes);
  const { addItemToCart, openItemDetail } = usePosActions();
  const set = usePos((s) => s.set);
  return (
    <div id={CATALOG_GRID_ID} className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">
      {items.map((item) => (
        <ItemCard
          key={item.item_code}
          item={item}
          cur={cur}
          isSelected={item.item_code === selected}
          isNew={newCodes.includes(item.item_code)}
          flashNonce={flash?.code === item.item_code ? flash.nonce : 0}
          onSelect={() => set({ selectedItemCode: item.item_code })}
          onAdd={() => addItemToCart(item.item_code, 1)}
          onEye={() => openItemDetail(item.item_code)}
        />
      ))}
    </div>
  );
}

const ItemCard = memo(function ItemCard({
  item,
  cur,
  isSelected,
  isNew,
  flashNonce,
  onSelect,
  onAdd,
  onEye,
}: {
  item: Item;
  cur: Currency;
  isSelected: boolean;
  isNew: boolean;
  flashNonce: number;
  onSelect: () => void;
  onAdd: () => void;
  onEye: () => void;
}) {
  const [flashing, setFlashing] = useState(false);
  useEffect(() => {
    if (!flashNonce) return;
    setFlashing(true);
    const t = setTimeout(() => setFlashing(false), 260);
    return () => clearTimeout(t);
  }, [flashNonce]);

  const isOos = item.actual_qty <= 0;
  return (
    <div
      data-card-sku={item.item_code}
      onClick={onSelect}
      className={`hw-card ${isSelected ? 'is-selected' : ''} ${flashing ? 'flash-added' : ''} ${
        isOos ? 'opacity-70' : ''
      } rounded-md p-3 flex flex-col justify-between min-h-[154px] cursor-pointer`}
    >
      <div className="flex items-start justify-between gap-1">
        <div className="flex items-center gap-1.5">
          <div className="w-7 h-7 rounded bg-brand text-white flex items-center justify-center shrink-0">
            <CategoryIcon group={item.item_group} />
          </div>
          {isNew && (
            <span className="font-mono-num text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#FACC15] text-on-yellow">NEW</span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <StockBadge item={item} />
          <button
            type="button"
            title="View Full Specs (F3)"
            aria-label={`View ${item.item_name}`}
            onClick={(e) => {
              e.stopPropagation();
              onEye();
            }}
            className="tactile p-1 rounded border border-crisp surface-2 hover:border-brand text-accent cursor-pointer"
          >
            <EyeIcon size={13} />
          </button>
        </div>
      </div>

      <div className="mt-2">
        <div className="flex items-center justify-between gap-1 font-mono-num text-[10px] ink-muted">
          <span>{item.item_code}</span>
          <span className="truncate font-sans font-bold text-accent">{item.brand || 'Generic'}</span>
        </div>
        <div className="font-bold text-xs leading-snug mt-0.5 line-clamp-2 ink-primary">{item.item_name}</div>
        <div className="text-[10px] ink-muted truncate mt-0.5">
          {item.item_group} &middot; {item.bin_location || 'Aisle A-01'}
        </div>
      </div>

      <div className="mt-2 pt-2 border-t border-crisp flex items-center justify-between gap-1">
        <div className="min-w-0">
          <span className="font-mono-num text-sm font-bold ink-primary">
            {formatMoney(toDisplayRate(item.standard_rate, cur), cur)}
          </span>{' '}
          <span className="font-mono-num text-[10px] ink-muted">/{item.stock_uom}</span>
        </div>
        <button
          type="button"
          disabled={isOos}
          onClick={(e) => {
            e.stopPropagation();
            onAdd();
          }}
          className={`tactile ${
            isOos ? 'bg-slate-200 text-slate-400 cursor-not-allowed' : 'btn-yellow cursor-pointer'
          } px-2 py-1 rounded text-[11px] font-bold shrink-0`}
        >
          + Add
        </button>
      </div>
    </div>
  );
});

function SpecBar() {
  const { data: items = [] } = useItems();
  const cur = useCurrency();
  const code = usePos((s) => s.selectedItemCode);
  const { addItemToCart, openItemDetail } = usePosActions();
  const item = items.find((i) => i.item_code === code);

  return (
    <div className="shrink-0 border-t-2 border-brand px-3 lg:px-4 py-2 text-white flex flex-wrap items-center justify-between gap-2 bg-brand-header">
      {!item ? (
        <div className="text-xs font-mono-num text-hdr-muted">
          Select any hardware item to inspect SKU, bin location, stock, cost &amp; margin.
        </div>
      ) : (
        <SpecBarBody item={item} cur={cur} onFull={() => openItemDetail(item.item_code)} onAdd={(q) => addItemToCart(item.item_code, q)} />
      )}
    </div>
  );
}

function SpecBarBody({ item, cur, onFull, onAdd }: { item: Item; cur: Currency; onFull: () => void; onAdd: (q: number) => void }) {
  const sell = toDisplayRate(item.standard_rate, cur);
  const cost = toDisplayRate(item.valuation_rate || 0, cur);
  const margin = round2(sell - cost);
  const marginPct = sell > 0 ? round2((margin / sell) * 100) : 0;
  const isOos = item.actual_qty <= 0;
  return (
    <>
      <div className="flex items-center gap-2.5 min-w-0 flex-1">
        <div className="hidden sm:flex w-8 h-8 rounded bg-brand text-[#FACC15] items-center justify-center shrink-0">
          <CategoryIcon group={item.item_group} />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-mono-num text-[10px] font-bold px-1.5 py-0.5 rounded bg-hdr-field text-[#FACC15] border border-hdr-border">
              {item.item_code}
            </span>
            <span className="font-bold text-xs text-white truncate max-w-[260px] xl:max-w-[340px]">{item.item_name}</span>
            <span className="hidden md:inline text-[10.5px] text-hdr-muted">
              {item.brand} &middot; {item.item_group}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] font-mono-num text-hdr-soft mt-0.5">
            <span>
              Bin: <strong className="text-white">{item.bin_location || 'Aisle A-01'}</strong>
            </span>
            <span>
              Stock:{' '}
              <strong className={isOos ? 'text-[#FCA5A5]' : 'text-[#6EE7B7]'}>
                {fmtQty(item.actual_qty)} {item.stock_uom}
              </strong>
            </span>
            <span className="hidden xl:inline">
              Cost <strong className="text-white">{formatMoney(cost, cur)}</strong> &rarr; Sell{' '}
              <strong className="text-[#FACC15]">{formatMoney(sell, cur)}</strong> ({marginPct}% margin)
            </span>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={onFull}
          className="tactile px-2.5 py-1.5 rounded border border-hdr-border bg-hdr-field hover:border-[#FACC15] text-xs font-bold text-white flex items-center gap-1 cursor-pointer"
        >
          <kbd className="font-mono-num text-[10px] px-1 rounded bg-hdr-kbd text-[#FACC15]">F3</kbd>
          <span>Full Specs</span>
        </button>
        <button
          type="button"
          disabled={isOos}
          onClick={() => onAdd(1)}
          className="tactile btn-yellow px-2.5 py-1.5 rounded font-mono-num text-xs font-bold cursor-pointer disabled:opacity-45"
        >
          +1
        </button>
        <button
          type="button"
          disabled={isOos}
          onClick={() => onAdd(5)}
          className="tactile btn-yellow px-2.5 py-1.5 rounded font-mono-num text-xs font-bold cursor-pointer disabled:opacity-45"
        >
          +5
        </button>
      </div>
    </>
  );
}
