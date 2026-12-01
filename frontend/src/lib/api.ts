import type { Currency } from './money';

export interface Item {
  item_code: string;
  barcode: string | null;
  item_name: string;
  item_group: string;
  brand: string;
  stock_uom: string;
  standard_rate: number; // base currency (PHP)
  valuation_rate: number;
  actual_qty: number;
  reorder_level: number;
  bin_location: string;
  is_stock_item: boolean;
  description: string;
  erp_sync_status: 'Synced' | 'Queued' | 'Failed' | string;
  updated_at: string;
}

export interface ItemCreate {
  item_code: string;
  item_name: string;
  item_group: string;
  brand?: string;
  stock_uom: string;
  standard_rate: number;
  valuation_rate?: number;
  opening_stock?: number;
  bin_location?: string;
  is_stock_item: boolean;
  description?: string;
  barcode?: string | null;
}

export type ItemUpdate = Partial<
  Pick<Item, 'item_name' | 'standard_rate' | 'valuation_rate' | 'actual_qty' | 'bin_location' | 'description' | 'barcode'>
>;

export interface Customer {
  name: string;
  price_list: string;
  terms: string;
  is_default: boolean;
  customer_type: 'Company' | 'Individual' | string;
  phone: string;
  email: string;
  address: string;
  credit_limit: number; // 0 = cash only
  balance: number; // unpaid amount on account
  available_credit: number;
  erp_sync_status: string;
}

export const TERMS = ['COD', 'NET 7', 'NET 15', 'NET 30', 'NET 45', 'NET 60'] as const;

export interface CustomerInput {
  name?: string;
  customer_type?: 'Company' | 'Individual';
  price_list?: string;
  terms?: (typeof TERMS)[number];
  phone?: string;
  email?: string;
  address?: string;
  credit_limit?: number;
}

export interface OpenInvoice {
  id: string;
  posting_date: string;
  due_date: string | null;
  grand_total: number;
  credit_amount: number;
  outstanding_amount: number;
  overdue: boolean;
}

export interface CustomerPayment {
  id: string;
  customer: string;
  posting_date: string;
  mode_of_payment: string;
  amount: number;
  reference_no: string;
  erp_sync_status: string;
  created_at: string;
  allocations: { invoice_id: string; amount: number }[];
}

export interface Account {
  customer: Customer;
  open_invoices: OpenInvoice[];
  payments: CustomerPayment[];
}

export interface PaymentReceipt {
  payment: CustomerPayment;
  balance: number;
  available_credit: number;
}

export interface CheckoutBody {
  client_uuid: string;
  customer: string;
  lines: { item_code: string; qty: number }[];
  vat_mode: string;
  discount_type: string;
  discount_val: number;
  ref_note: string;
  payments: { mode: string; amount: number; reference: string }[];
}

export interface Invoice {
  id: string;
  erp_doctype: 'Sales Invoice' | string;
  posting_date: string;
  due_date: string | null;
  customer: string;
  currency: string;
  line_sum: number;
  discount_amt: number;
  net_total: number;
  vat_amt: number;
  grand_total: number;
  tendered: number;
  change_due: number;
  credit_amount: number;
  outstanding_amount: number;
  erp_sync_status: string;
  created_at: string;
  lines: { item_code: string; item_name: string; uom: string; qty: number; rate: number; amount: number }[];
  payments: { mode_of_payment: string; amount: number; reference_no: string }[];
  customer_balance: number | null;
}

export interface PosProfile {
  name: string;
  warehouse: string;
}

export interface ItemGroup {
  name: string;
  sku_prefix: string;
}

export interface Settings {
  mode: 'demo' | 'live';
  site_url: string;
  api_key_hint: string;
  has_api_secret: boolean;
  company: string;
  warehouse: string;
  currency: Currency;
  pos_profile: string;
  pos_opening_entry: string;
  vat_account: string;
  currency_symbol: string;
  quick_denoms: number[];
}

export interface SettingsUpdate {
  mode?: 'demo' | 'live';
  site_url?: string;
  api_key?: string;
  api_secret?: string;
  company?: string;
  warehouse?: string;
  currency?: Currency;
  pos_profile?: string;
}

export interface SyncJob {
  id: number;
  doctype: string;
  method: string;
  ref_id: string;
  label: string;
  status: 'queued' | 'synced' | 'failed';
  attempts: number;
  last_error: string;
  erp_name: string;
  payload: Record<string, unknown>;
  created_at: string;
  synced_at: string | null;
}

export interface SyncRunResult {
  processed: number;
  synced: number;
  failed: number;
  retrying: number;
  skipped_reason: string;
  errors: string[];
}

export interface ConnectionTest {
  ok: boolean;
  site_url: string;
  user: string;
  checks: { label: string; ok: boolean; detail: string }[];
}

export interface SalesReport {
  date_from: string;
  date_to: string;
  currency: string;
  totals: { invoices: number; gross: number; net: number; vat: number; discount: number; collected: number; on_credit: number };
  by_day: { day: string; invoices: number; gross: number; collected: number; on_credit: number }[];
  by_mode: { mode: string; amount: number; count: number }[];
  top_items: { item_code: string; item_name: string; uom: string; qty: number; amount: number }[];
  invoices: { id: string; posting_date: string; customer: string; erp_doctype: string; grand_total: number; credit_amount: number; erp_sync_status: string }[];
}

export interface CreditRow {
  customer: string;
  credit_limit: number;
  opening: number;
  charged: number;
  paid: number;
  closing: number;
}

export interface CreditReport {
  date_from: string;
  date_to: string;
  customer: string | null;
  totals: CreditRow;
  customers: CreditRow[];
  entries: { posting_date: string; customer: string; kind: 'charge' | 'payment'; ref: string; detail: string; charged: number; paid: number; due_date: string | null }[];
}

export type Role = 'cashier' | 'manager';

export interface User {
  id: number;
  username: string;
  full_name: string;
  role: Role;
  is_active: boolean;
}

export interface Shift {
  id: number;
  user_id: number | null;
  cashier: string;
  pos_profile: string;
  status: 'open' | 'closed';
  opened_at: string;
  closed_at: string | null;
  opening_cash: number;
  invoice_count: number;
  gross_total: number;
  net_total: number;
  vat_total: number;
  sales_by_mode: Record<string, number>;
  account_payments_by_mode: Record<string, number>;
  cash_sales: number;
  cash_received_on_account: number;
  expected_cash: number;
  closing_cash: number | null;
  cash_difference: number | null;
  closing_note: string;
}

export interface Session {
  user: User;
  shift: Shift | null;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

const TOKEN_KEY = 'irongrid_pos_token';
let onUnauthorized: () => void = () => {};
let onShiftGone: () => void = () => {};

export const authToken = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (t: string) => localStorage.setItem(TOKEN_KEY, t),
  clear: () => localStorage.removeItem(TOKEN_KEY),
  /** Called when the server rejects the token (expired, user disabled). */
  onUnauthorized: (fn: () => void) => {
    onUnauthorized = fn;
  },
  /** Called when the server says this cashier has no open shift (a manager closed it). */
  onShiftGone: (fn: () => void) => {
    onShiftGone = fn;
  },
};

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = authToken.get();
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`/api/v1${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 401 && token && path !== '/auth/login') {
    authToken.clear();
    onUnauthorized();
  }
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      if (typeof data.detail === 'string') msg = data.detail;
      else if (Array.isArray(data.detail)) msg = data.detail.map((d: { loc?: unknown[]; msg: string }) => `${d.loc?.at(-1) ?? ''}: ${d.msg}`).join('; ');
    } catch {
      /* non-JSON error body */
    }
    if (res.status === 409 && msg.startsWith('No open shift')) onShiftGone();
    throw new ApiError(res.status, msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  login: (username: string, password: string) =>
    request<Session & { token: string }>('POST', '/auth/login', { username, password }),
  me: () => request<Session>('GET', '/auth/me'),
  openShift: (opening_cash: number) => request<Shift>('POST', '/shifts/open', { opening_cash }),
  currentShift: () => request<Shift>('GET', '/shifts/current'),
  closeShift: (closing_cash: number, note: string) => request<Shift>('POST', '/shifts/close', { closing_cash, note }),
  shifts: () => request<Shift[]>('GET', '/shifts?limit=100'),
  forceCloseShift: (id: number, closing_cash: number, note: string) =>
    request<Shift>('POST', `/shifts/${id}/close`, { closing_cash, note }),
  users: () => request<User[]>('GET', '/users'),
  createUser: (body: { username: string; full_name: string; password: string; role: Role }) =>
    request<User>('POST', '/users', body),
  updateUser: (id: number, body: Partial<{ full_name: string; password: string; role: Role; is_active: boolean }>) =>
    request<User>('PATCH', `/users/${id}`, body),
  items: () => request<Item[]>('GET', '/items?limit=2000'),
  createItem: (body: ItemCreate) => request<Item>('POST', '/items', body),
  updateItem: (code: string, body: ItemUpdate) => request<Item>('PATCH', `/items/${encodeURIComponent(code)}`, body),
  nextSku: (group: string) => request<{ item_code: string }>('GET', `/items/next-sku?group=${encodeURIComponent(group)}`),
  newBarcode: () => request<{ barcode: string }>('GET', '/items/new-barcode'),
  customers: () => request<Customer[]>('GET', '/customers'),
  createCustomer: (body: CustomerInput) => request<Customer>('POST', '/customers', body),
  updateCustomer: (name: string, body: CustomerInput) => request<Customer>('PATCH', `/customers/${encodeURIComponent(name)}`, body),
  account: (name: string) => request<Account>('GET', `/customers/${encodeURIComponent(name)}/account`),
  receivePayment: (name: string, body: { client_uuid: string; amount: number; mode_of_payment: string; reference_no: string }) =>
    request<PaymentReceipt>('POST', `/customers/${encodeURIComponent(name)}/payments`, body),
  checkout: (body: CheckoutBody) => request<Invoice>('POST', '/invoices', body),
  salesReport: (from: string, to: string) => request<SalesReport>('GET', `/reports/sales?date_from=${from}&date_to=${to}`),
  creditReport: (from: string, to: string, customer?: string) =>
    request<CreditReport>(
      'GET',
      `/reports/credit?date_from=${from}&date_to=${to}${customer ? `&customer=${encodeURIComponent(customer)}` : ''}`,
    ),
  posProfiles: () => request<PosProfile[]>('GET', '/pos-profiles'),
  itemGroups: () => request<ItemGroup[]>('GET', '/item-groups'),
  settings: () => request<Settings>('GET', '/settings'),
  updateSettings: (body: SettingsUpdate) => request<Settings>('PUT', '/settings', body),
  syncJobs: () => request<{ queued: number; failed: number; jobs: SyncJob[] }>('GET', '/sync/jobs?limit=100'),
  runSync: () => request<SyncRunResult>('POST', '/sync/run'),
  retrySyncJob: (id: number) => request<SyncJob>('POST', `/sync/jobs/${id}/retry`),
  retryFailedSync: () => request<{ requeued: number }>('POST', '/sync/retry-failed'),
  testConnection: (body: Pick<SettingsUpdate, 'site_url' | 'api_key' | 'api_secret'>) =>
    request<ConnectionTest>('POST', '/settings/test-connection', body),
};
