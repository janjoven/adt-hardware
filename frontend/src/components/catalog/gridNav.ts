/** 2D catalog navigation, ported from legacy navigateGrid() / getGridColumnCount(). */
import { useCallback } from 'react';
import { useFilteredCatalog } from '../../hooks/data';
import { usePos } from '../../store/pos';

export const CATALOG_GRID_ID = 'catalogGrid';

function gridColumnCount(): number {
  const grid = document.getElementById(CATALOG_GRID_ID);
  if (!grid) return 4;
  const cols = window.getComputedStyle(grid).gridTemplateColumns.split(' ').filter(Boolean).length;
  return Math.max(1, cols);
}

export type Dir = 'right' | 'left' | 'down' | 'up';

export function useGridNav() {
  const items = useFilteredCatalog();
  return useCallback(
    (direction: Dir) => {
      if (items.length === 0) return;
      const cols = gridColumnCount();
      const n = items.length;
      let idx = items.findIndex((i) => i.item_code === usePos.getState().selectedItemCode);
      if (idx === -1) idx = 0;

      if (direction === 'right') idx = (idx + 1) % n;
      else if (direction === 'left') idx = (idx - 1 + n) % n;
      else if (direction === 'down') idx = idx + cols < n ? idx + cols : idx % cols;
      else idx = idx - cols >= 0 ? idx - cols : Math.min(n - 1, n - 1 - ((n - 1 - idx) % cols));

      const code = items[idx].item_code;
      usePos.getState().set({ selectedItemCode: code });
      requestAnimationFrame(() =>
        document.querySelector(`[data-card-sku="${CSS.escape(code)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
      );
    },
    [items],
  );
}
