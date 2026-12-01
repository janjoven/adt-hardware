/** Cart / held-order actions, ported from the legacy addItemToCart, adjustCartQty, holdCurrentCart, etc. */
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { showToast } from '../components/ui/toast';
import type { Item, Settings } from '../lib/api';
import { fmtQty, round2, toDisplayRate } from '../lib/money';
import { calculateTotals } from '../lib/totals';
import { type HeldOrder, usePos } from '../store/pos';
import { qk, useSelectedCustomer } from './data';

function catalog(qc: ReturnType<typeof useQueryClient>): Item[] {
  return qc.getQueryData<Item[]>(qk.items) ?? [];
}

export function usePosActions() {
  const qc = useQueryClient();
  const customer = useSelectedCustomer();

  const addItemToCart = useCallback(
    (code: string, qty = 1) => {
      const item = catalog(qc).find((i) => i.item_code === code);
      if (!item) return;
      if (item.actual_qty <= 0) {
        showToast(`${item.item_name} is Out of Stock.`, 'error');
        return;
      }
      const addQ = Math.max(0.1, Number(qty) || 1);
      const { cart, flash } = usePos.getState();
      const existing = cart.find((l) => l.item_code === code);
      let next;
      if (existing) {
        if (round2(existing.qty + addQ) > item.actual_qty) {
          showToast(`Max available stock (${fmtQty(item.actual_qty)} ${item.stock_uom}) reached.`, 'warning');
          return;
        }
        next = cart.map((l) => (l.item_code === code ? { ...l, qty: round2(l.qty + addQ) } : l));
      } else {
        if (addQ > item.actual_qty) {
          showToast(`Only ${fmtQty(item.actual_qty)} ${item.stock_uom} in stock.`, 'warning');
          return;
        }
        next = [...cart, { item_code: code, qty: round2(addQ) }];
      }
      usePos.getState().set({
        cart: next,
        selectedItemCode: code,
        flash: { code, nonce: (flash?.nonce ?? 0) + 1 },
      });
      showToast(`Added ${fmtQty(addQ)} ${item.stock_uom} · ${item.item_name}`, 'success');
    },
    [qc],
  );

  const adjustCartQty = useCallback(
    (code: string, delta: number) => {
      const { cart, set } = usePos.getState();
      const line = cart.find((l) => l.item_code === code);
      if (!line) return;
      const item = catalog(qc).find((i) => i.item_code === code);
      const next = round2(line.qty + delta);
      if (next <= 0) set({ cart: cart.filter((l) => l.item_code !== code) });
      else if (item && next > item.actual_qty)
        showToast(`Only ${fmtQty(item.actual_qty)} ${item.stock_uom} available.`, 'warning');
      else set({ cart: cart.map((l) => (l.item_code === code ? { ...l, qty: next } : l)) });
    },
    [qc],
  );

  /** Typed quantity: clamp to stock like the legacy input handler. */
  const setCartQty = useCallback(
    (code: string, qty: number) => {
      if (Number.isNaN(qty) || qty <= 0) return;
      const item = catalog(qc).find((i) => i.item_code === code);
      const clamped = item ? Math.min(item.actual_qty, qty) : qty;
      const { cart, set } = usePos.getState();
      set({ cart: cart.map((l) => (l.item_code === code ? { ...l, qty: clamped } : l)) });
    },
    [qc],
  );

  const removeLine = useCallback((code: string) => {
    const { cart, set } = usePos.getState();
    set({ cart: cart.filter((l) => l.item_code !== code) });
  }, []);

  const clearCart = useCallback(() => {
    const { cart, set } = usePos.getState();
    if (cart.length === 0) return;
    set({ cart: [], discountVal: 0 });
    showToast('Cart cleared.', 'info');
  }, []);

  const holdCurrentCart = useCallback(() => {
    const s = usePos.getState();
    if (s.cart.length === 0) {
      showToast('Cart is empty.', 'warning');
      return;
    }
    const byCode = new Map(catalog(qc).map((i) => [i.item_code, i]));
    const cur = qc.getQueryData<Settings>(qk.settings)?.currency ?? 'PHP';
    const t = calculateTotals({
      lines: s.cart.map((l) => ({ qty: l.qty, rate: toDisplayRate(byCode.get(l.item_code)?.standard_rate ?? 0, cur) })),
      vatMode: s.vatMode,
      discountVal: s.discountVal,
      discountType: s.discountType,
    });
    const held: HeldOrder = {
      id: `HOLD-${String(Date.now()).slice(-4)}`,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      customer: customer?.name ?? 'Walk-in Customer',
      refNote: s.orderRefNote || 'Counter Hold',
      vatMode: s.vatMode,
      discountVal: s.discountVal,
      discountType: s.discountType,
      cart: s.cart,
      grandTotal: t.grandTotal,
    };
    s.set({ heldOrders: [held, ...s.heldOrders], cart: [], discountVal: 0, orderRefNote: '' });
    showToast('Order parked in Held Orders.', 'warning');
  }, [qc, customer]);

  const restoreHeld = useCallback((id: string) => {
    const s = usePos.getState();
    const h = s.heldOrders.find((x) => x.id === id);
    if (!h) return;
    s.set({
      heldOrders: s.heldOrders.filter((x) => x.id !== id),
      cart: h.cart,
      vatMode: h.vatMode,
      discountVal: h.discountVal,
      discountType: h.discountType,
      orderRefNote: h.refNote === 'Counter Hold' ? '' : h.refNote,
      customerName: h.customer,
      modal: null,
    });
    showToast(`Restored ${h.id}`, 'success');
  }, []);

  const deleteHeld = useCallback((id: string) => {
    const s = usePos.getState();
    s.set({ heldOrders: s.heldOrders.filter((x) => x.id !== id) });
  }, []);

  const openItemDetail = useCallback((code: string) => {
    usePos.getState().set({ selectedItemCode: code, detailItemCode: code, modal: 'itemDetail' });
  }, []);

  const openPayment = useCallback(() => {
    const s = usePos.getState();
    if (s.cart.length === 0) return;
    // PaymentModal seeds its first Cash row with the grand total when it mounts.
    s.set({ modal: 'payment' });
  }, []);

  return {
    addItemToCart,
    adjustCartQty,
    setCartQty,
    removeLine,
    clearCart,
    holdCurrentCart,
    restoreHeld,
    deleteHeld,
    openItemDetail,
    openPayment,
  };
}
