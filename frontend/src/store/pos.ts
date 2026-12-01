import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Invoice } from '../lib/api';
import type { PaymentRow } from '../lib/payloads';
import type { DiscountType, VatMode } from '../lib/totals';

export type SortBy = 'default' | 'name_asc' | 'price_asc' | 'price_desc' | 'stock_asc';
export type ModalId =
  | 'itemDetail'
  | 'addItem'
  | 'payment'
  | 'receipt'
  | 'held'
  | 'inspector'
  | 'config'
  | 'shift'
  | 'shortcuts'
  | 'customer'
  | 'account'
  | 'reports'
  | 'logout'
  | 'staff';
export type InspTab = 'invoice' | 'item' | 'queue';

/** Cart lines keep only code + qty; name, UOM and rate come from the live catalog. */
export interface CartLine {
  item_code: string;
  qty: number;
}

export interface HeldOrder {
  id: string;
  timestamp: string;
  customer: string;
  refNote: string;
  vatMode: VatMode;
  discountVal: number;
  discountType: DiscountType;
  cart: CartLine[];
  grandTotal: number;
}

interface PosState {
  theme: 'light' | 'dark';

  activeCategory: string;
  searchQuery: string;
  inStockOnly: boolean;
  sortBy: SortBy;
  selectedItemCode: string | null;

  cart: CartLine[];
  customerName: string | null; // null = default customer
  orderRefNote: string;
  vatMode: VatMode;
  discountVal: number;
  discountType: DiscountType;
  paymentRows: PaymentRow[];

  heldOrders: HeldOrder[]; // browser-only until the held-orders API (phase 4)
  lastItemPayload: Record<string, unknown> | null;

  modal: ModalId | null;
  detailItemCode: string | null;
  /** Customer modal: null = register new, else the customer being edited. */
  editCustomerName: string | null;
  /** Last completed sale, shown by the receipt modal. */
  lastInvoice: Invoice | null;
  inspTab: InspTab;
  /** Bumped to ask the header search box to focus + pulse. */
  searchFocusNonce: number;
  /** Bumped when an item is added, so its card can flash. */
  flash: { code: string; nonce: number } | null;
  /** Items created in this session get a NEW badge (legacy `isNew`). */
  newCodes: string[];

  set: (patch: Partial<PosState>) => void;
  openModal: (id: ModalId) => void;
  closeModal: () => void;
  focusSearch: () => void;
}

export const usePos = create<PosState>()(
  persist(
    (set) => ({
      theme: 'light',
      activeCategory: 'All',
      searchQuery: '',
      inStockOnly: false,
      sortBy: 'default',
      selectedItemCode: null,

      cart: [],
      customerName: null,
      orderRefNote: '',
      vatMode: 'vat_inc',
      discountVal: 0,
      discountType: 'pct',
      paymentRows: [{ mode: 'Cash', amount: 0, reference: '' }],

      heldOrders: [],
      lastItemPayload: null,

      modal: null,
      detailItemCode: null,
      editCustomerName: null,
      lastInvoice: null,
      inspTab: 'invoice',
      searchFocusNonce: 0,
      flash: null,
      newCodes: [],

      set: (patch) => set(patch),
      openModal: (id) => set({ modal: id }),
      closeModal: () => set({ modal: null }),
      focusSearch: () => set((s) => ({ modal: null, searchFocusNonce: s.searchFocusNonce + 1 })),
    }),
    {
      name: 'irongrid_pos_ui_v1',
      // Same things the legacy page persisted, plus the in-progress cart.
      partialize: (s) => ({
        theme: s.theme,
        heldOrders: s.heldOrders,
        lastItemPayload: s.lastItemPayload,
        cart: s.cart,
        customerName: s.customerName,
        orderRefNote: s.orderRefNote,
        vatMode: s.vatMode,
        discountVal: s.discountVal,
        discountType: s.discountType,
      }),
    },
  ),
);
