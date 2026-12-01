import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { api, type Item } from '../lib/api';
import { type Currency, toDisplayRate } from '../lib/money';
import type { ResolvedLine } from '../lib/payloads';
import { calculateTotals } from '../lib/totals';
import { type SortBy, usePos } from '../store/pos';

export const qk = {
  items: ['items'] as const,
  customers: ['customers'] as const,
  posProfiles: ['pos-profiles'] as const,
  itemGroups: ['item-groups'] as const,
  settings: ['settings'] as const,
  syncJobs: ['sync-jobs'] as const,
};

export const useItems = () => useQuery({ queryKey: qk.items, queryFn: api.items });
export const useCustomers = () => useQuery({ queryKey: qk.customers, queryFn: api.customers, staleTime: 5 * 60_000 });
export const usePosProfiles = () =>
  useQuery({ queryKey: qk.posProfiles, queryFn: api.posProfiles, staleTime: 5 * 60_000 });
export const useItemGroups = () => useQuery({ queryKey: qk.itemGroups, queryFn: api.itemGroups, staleTime: 5 * 60_000 });
export const useSettings = () => useQuery({ queryKey: qk.settings, queryFn: api.settings });
export const useSyncJobs = () =>
  useQuery({ queryKey: qk.syncJobs, queryFn: api.syncJobs, refetchInterval: 15_000 });

export const useCurrency = (): Currency => useSettings().data?.currency ?? 'PHP';

/** Legacy getFilteredCatalog(): category, in-stock, free-text search, then sort. */
export function filterCatalog(
  items: Item[],
  opts: { activeCategory: string; inStockOnly: boolean; searchQuery: string; sortBy: SortBy },
): Item[] {
  const q = opts.searchQuery.trim().toLowerCase();
  let list = items.filter((item) => {
    if (opts.activeCategory !== 'All' && item.item_group !== opts.activeCategory) return false;
    if (opts.inStockOnly && item.actual_qty <= 0) return false;
    if (q) {
      const hay =
        `${item.item_name} ${item.item_code} ${item.barcode || ''} ${item.brand || ''} ${item.item_group} ${item.bin_location || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  if (opts.sortBy === 'name_asc') list = [...list].sort((a, b) => a.item_name.localeCompare(b.item_name));
  else if (opts.sortBy === 'price_asc') list = [...list].sort((a, b) => a.standard_rate - b.standard_rate);
  else if (opts.sortBy === 'price_desc') list = [...list].sort((a, b) => b.standard_rate - a.standard_rate);
  else if (opts.sortBy === 'stock_asc') list = [...list].sort((a, b) => a.actual_qty - b.actual_qty);
  return list;
}

export function useFilteredCatalog(): Item[] {
  const { data: items = [] } = useItems();
  const activeCategory = usePos((s) => s.activeCategory);
  const inStockOnly = usePos((s) => s.inStockOnly);
  const searchQuery = usePos((s) => s.searchQuery);
  const sortBy = usePos((s) => s.sortBy);
  return useMemo(
    () => filterCatalog(items, { activeCategory, inStockOnly, searchQuery, sortBy }),
    [items, activeCategory, inStockOnly, searchQuery, sortBy],
  );
}

export function useSelectedCustomer() {
  const { data: customers = [] } = useCustomers();
  const name = usePos((s) => s.customerName);
  return customers.find((c) => c.name === name) ?? customers.find((c) => c.is_default) ?? customers[0];
}

/** Cart joined with the live catalog, rates in display currency, plus totals. */
export function useCart() {
  const { data: items = [] } = useItems();
  const cur = useCurrency();
  const cart = usePos((s) => s.cart);
  const vatMode = usePos((s) => s.vatMode);
  const discountVal = usePos((s) => s.discountVal);
  const discountType = usePos((s) => s.discountType);

  return useMemo(() => {
    const byCode = new Map(items.map((i) => [i.item_code, i]));
    const lines: (ResolvedLine & { item: Item })[] = [];
    for (const l of cart) {
      const item = byCode.get(l.item_code);
      if (!item) continue; // catalog still loading
      lines.push({
        item,
        item_code: item.item_code,
        item_name: item.item_name,
        uom: item.stock_uom,
        qty: l.qty,
        rate: toDisplayRate(item.standard_rate, cur),
      });
    }
    const totals = calculateTotals({ lines, vatMode, discountVal, discountType });
    const units = Math.round(lines.reduce((s, l) => s + l.qty, 0) * 100) / 100;
    return { lines, totals, units };
  }, [items, cur, cart, vatMode, discountVal, discountType]);
}
