import { useEffect } from 'react';
import { AuthGate } from './components/auth/AuthScreens';
import { CartPanel } from './components/cart/CartPanel';
import { CatalogPanel } from './components/catalog/CatalogPanel';
import { HeldDrawer, InspectorDrawer } from './components/drawers/Drawers';
import { Footer, Header } from './components/header/Header';
import { AddItemModal } from './components/modals/AddItemModal';
import { ConfigModal } from './components/modals/ConfigModal';
import { AccountModal, CustomerModal, ReceiptModal } from './components/modals/CustomerModals';
import { ShortcutsModal } from './components/modals/InfoModals';
import { LogoutModal, ShiftModal, StaffModal } from './components/modals/ShiftModals';
import { ReportsModal } from './components/modals/ReportsModal';
import { ItemDetailModal } from './components/modals/ItemDetailModal';
import { PaymentModal } from './components/modals/PaymentModal';
import { Toaster } from './components/ui/toast';
import { UpdateBanner } from './components/ui/UpdateBanner';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { type ModalId, usePos } from './store/pos';

const MODALS: Partial<Record<ModalId, () => JSX.Element | null>> = {
  itemDetail: ItemDetailModal,
  addItem: AddItemModal,
  payment: PaymentModal,
  config: ConfigModal,
  shift: ShiftModal,
  logout: LogoutModal,
  staff: StaffModal,
  shortcuts: ShortcutsModal,
  customer: CustomerModal,
  account: AccountModal,
  receipt: ReceiptModal,
  reports: ReportsModal,
  held: HeldDrawer,
  inspector: InspectorDrawer,
};

export default function App() {
  const theme = usePos((s) => s.theme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  return (
    <AuthGate>
      <Pos />
    </AuthGate>
  );
}

function Pos() {
  const modal = usePos((s) => s.modal);
  useKeyboardShortcuts();

  const Active = modal ? MODALS[modal] : undefined;

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col select-none">
      <div className="industrial-stripe" />
      <Header />
      <main className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        <CatalogPanel />
        <CartPanel />
      </main>
      <Footer />
      <Toaster />
      <UpdateBanner />
      {Active && <Active />}
    </div>
  );
}
