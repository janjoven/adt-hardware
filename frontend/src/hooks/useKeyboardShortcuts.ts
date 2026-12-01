/** Global shortcut engine, ported from the legacy document keydown handler. */
import { useEffect, useRef } from 'react';
import { useGridNav } from '../components/catalog/gridNav';
import { usePos } from '../store/pos';
import { usePosActions } from './actions';
import { useIsManager } from './session';

export function useKeyboardShortcuts() {
  const actions = usePosActions();
  const navigate = useGridNav();
  const isManager = useIsManager();
  // Keep the listener stable while always calling the latest callbacks.
  const ref = useRef({ actions, navigate, isManager });
  ref.current = { actions, navigate, isManager };

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const { actions: a, navigate: nav } = ref.current;
      const s = usePos.getState();
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName ?? '';
      const isTyping = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag);
      const inSearch = active?.id === 'barcodeSearchInput';
      const modalOpen = s.modal !== null;

      // F2 or Ctrl/Cmd+K → focus search with yellow pulse
      if (e.key === 'F2' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        s.focusSearch();
        return;
      }
      // "/" → focus search when not typing
      if (e.key === '/' && !isTyping && !modalOpen) {
        e.preventDefault();
        s.focusSearch();
        return;
      }
      // F3 → selected item detail
      if (e.key === 'F3') {
        e.preventDefault();
        if (s.selectedItemCode) a.openItemDetail(s.selectedItemCode);
        return;
      }
      // F4 → add new item (managers only)
      if (e.key === 'F4') {
        e.preventDefault();
        if (ref.current.isManager) s.openModal('addItem');
        return;
      }
      // F6 → hold cart
      if (e.key === 'F6') {
        e.preventDefault();
        a.holdCurrentCart();
        return;
      }
      // F9 → checkout
      if (e.key === 'F9') {
        e.preventDefault();
        if (s.cart.length > 0) a.openPayment();
        return;
      }
      // Esc → close modal, else clear search
      if (e.key === 'Escape') {
        if (modalOpen) s.closeModal();
        else if (s.searchQuery || inSearch) {
          s.set({ searchQuery: '' });
          active?.blur();
        }
        return;
      }
      // Enter inside item detail adds to cart (unless editing)
      if (s.modal === 'itemDetail' && e.key === 'Enter') {
        const form = document.getElementById('dtEditForm');
        if (form?.contains(active)) return;
        if (active?.id !== 'dtQtyInput' && isTyping) return;
        const btn = document.getElementById('dtAddToCartBtn') as HTMLButtonElement | null;
        if (btn && !btn.disabled) {
          e.preventDefault();
          btn.click();
        }
        return;
      }
      // Grid navigation + "?" when not typing and no modal
      if (!isTyping && !modalOpen) {
        const dirs: Record<string, 'right' | 'left' | 'down' | 'up'> = {
          ArrowRight: 'right',
          ArrowLeft: 'left',
          ArrowDown: 'down',
          ArrowUp: 'up',
        };
        if (e.key === '?') {
          e.preventDefault();
          s.openModal('shortcuts');
        } else if (dirs[e.key]) {
          e.preventDefault();
          nav(dirs[e.key]);
        } else if (e.key === 'Enter' && s.selectedItemCode && !(active instanceof HTMLButtonElement)) {
          e.preventDefault();
          if (e.shiftKey) a.openItemDetail(s.selectedItemCode);
          else a.addItemToCart(s.selectedItemCode, 1);
        }
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);
}
