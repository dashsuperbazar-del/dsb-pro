// @vitest-environment jsdom
// 23 Dec audit: one answer lost on a weak signal left these pages empty until they were opened again.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render, type ComponentChild } from 'preact';
import { act } from 'preact/test-utils';
import { clearSnapshots, putSnapshot } from '../lib/routeSnapshot';

const lost = () => Promise.reject(new TypeError('Failed to fetch'));
const api = vi.hoisted(() => ({
  getDefaultShopId: vi.fn(),
  getCurrentMembership: vi.fn(),
  getShopBusinessDate: vi.fn(),
  getStorefrontSettings: vi.fn(),
  getStorefrontExtras: vi.fn(),
  getSession: vi.fn(async () => ({ user: { id: 'u' } })),
  onAuthStateChange: vi.fn(),
  getDayBook: vi.fn(),
  getProfitReport: vi.fn(),
  getDayEntries: vi.fn(),
  getExpensesByCategory: vi.fn(),
  listRecentSales: vi.fn(),
  listSaleDues: vi.fn(async () => new Map()),
  getSaleReceipt: vi.fn(),
  getShopDayReconciliation: vi.fn(),
  listOpenRemarks: vi.fn(async () => []),
  listCustomers: vi.fn(),
  listCustomerBalances: vi.fn(async () => []),
  getDayBookText: vi.fn(async (_shop: string, day: string) => [
    { business_date: day, receipts_paise: '0', payments_paise: '0' },
  ]),
  listLedgerPayments: vi.fn(async () => ({ rows: [], more: false })),
  listLastSupplierPayments: vi.fn(async () => ({ last: new Map(), since: null })),
  listCustomerLedger: vi.fn(async () => []),
  listCustomerOutstandingInvoices: vi.fn(),
  getSupplierOutstanding: vi.fn(),
  listParties: vi.fn(),
  checkInvariants: vi.fn(async () => ({ ok: false })),
  getStockValuation: vi.fn(async () => []),
  getGstSummary: vi.fn(async () => []),
  getLowStockReport: vi.fn(async () => []),
  getItemSalesReport: vi.fn(async () => []),
  getPurchaseRegister: vi.fn(async () => []),
  getAgingReportV2: vi.fn(async () => ({ accounts: [], totals: {} })),
  labelPurchaseRegister: vi.fn(async (r: unknown) => r),
  labelSupplierAging: vi.fn(async (r: unknown) => r),
  fulfilOnlineOrder: vi.fn(),
  voidSale: vi.fn(),
  listInvites: vi.fn(),
  listTenantUsers: vi.fn(),
  listDevices: vi.fn(),
  listCrashes: vi.fn(),
  listSupplierBills: vi.fn(),
  listSupplierPayments: vi.fn(async () => []),
  listPurchaseHistory: vi.fn(async () => []),
  listOnlineOrders: vi.fn(),
  listOnlineOrderLines: vi.fn(async () => []),
  expireDueOnlineOrders: vi.fn(async () => 0),
  listItems: vi.fn(async () => []),
  listStorefrontItems: vi.fn(async () => []),
  getShopSettings: vi.fn(),
  getShopContact: vi.fn(async () => ({ phone: '', receiptFooter: '' })),
}));
// A supplier payment kept as a draft on this phone; `party` '' = none.
const saved = vi.hoisted(() => ({
  party: '',
  draft: {
    id: 'd1',
    operation: 'supplier.record.v1',
    state: 'READY',
    payload: {
      shopId: 'shop',
      partyId: 'p1',
      businessDate: '2026-12-23',
      amountPaise: '30000',
      mode: 'cash',
      reference: null,
      allocations: [],
    },
  },
}));
vi.mock('@dsb-pro/adapters', async (original) => ({ ...(await original<object>()), ...api }));
vi.mock('../lib/offlineSync', async (original) => ({
  ...(await original<object>()),
  waitForOfflineRuntime: vi.fn(async () => undefined),
  listOpenFinancialAttempts: vi.fn(async () => []),
  listFinancialDrafts: vi.fn(async (_shop: string, party: string) =>
    party === saved.party ? [structuredClone(saved.draft)] : [],
  ),
  editFinancialDraft: vi.fn(async (_id: string, payload: { amountPaise: string }) => {
    saved.draft.payload = structuredClone(payload) as typeof saved.draft.payload;
    return structuredClone(saved.draft);
  }),
}));

vi.mock('../lib/useSession', () => ({
  useSession: () => ({
    status: 'active',
    session: { user: { id: 'u', email_confirmed_at: '2026-01-01' } },
    membership: { tenantId: 't', role: 'owner', shopIds: ['shop'] },
  }),
}));

const day = (sales: number) => [{ sales_paise: sales, purchases_paise: 0, expenses_paise: 0 }];
// Every figure the page prints, as 0.
const recon = (businessDate: string, invoiceCount = 3) =>
  new Proxy(
    { businessDate, invoiceCount, soldItems: [], paymentModes: new Proxy({}, { get: () => 0 }) },
    { get: (known, key) => Reflect.get(known, key) ?? 0 },
  );
const host = document.createElement('div');
const mount = (page: ComponentChild) => act(async () => render(page, host));
// A page's second question follows the render of the first answer: let those renders finish too.
async function wait(ms: number) {
  await act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  for (let i = 0; i < 4; i++) await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
}
const field = (label: string) => host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
const type = (input: HTMLInputElement, value: string) =>
  act(async () => {
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  history.replaceState(null, '', '/');
  clearSnapshots();
  document.body.append(host);
  for (const f of Object.values(api)) f.mockClear();
  api.getDefaultShopId.mockReset().mockResolvedValue('shop');
  api.getCurrentMembership
    .mockReset()
    .mockResolvedValue({ tenantId: 't', role: 'owner', shopIds: ['shop'] });
  api.getShopBusinessDate.mockReset().mockResolvedValue('2026-12-23');
  api.getStorefrontSettings.mockReset().mockResolvedValue(null);
  api.getDayBook.mockReset().mockResolvedValue(day(12300));
  api.getProfitReport.mockReset();
  api.getDayEntries
    .mockReset()
    .mockResolvedValue({ bills: [], sales: [], paid: [], received: [], expenses: [], cut: false });
  api.getExpensesByCategory.mockReset().mockResolvedValue([]);
  api.listRecentSales.mockReset().mockResolvedValue([]);
  api.getShopDayReconciliation.mockReset().mockImplementation(async (_s, d) => recon(d));
  api.listCustomers.mockReset().mockResolvedValue([{ id: 'c1', name: 'Ramesh', phone: null }]);
  api.listCustomerOutstandingInvoices.mockReset().mockResolvedValue([]);
  api.getSupplierOutstanding.mockReset().mockResolvedValue([]);
  api.listParties.mockReset().mockResolvedValue([{ id: 'p1', name: 'Acme Traders' }]);
  api.listOnlineOrders.mockReset().mockResolvedValue([]);
  api.getShopSettings.mockReset().mockResolvedValue({
    name: 'Dash Super Bazar',
    timezone: 'Asia/Kolkata',
    printerWidth: 58,
    fiscalYearStartMonth: 4,
    allowNegativeStock: false,
  });
});
afterEach(async () => {
  await act(async () => render(null, host));
  host.remove();
  vi.useRealTimers();
});
const TRYING = 'Trying again…';
const alerts = () => [...host.querySelectorAll('[role="alert"]')].map((a) => a.textContent);
const button = (name: RegExp) =>
  [...host.querySelectorAll('button')].find((b) => name.test(b.textContent!.trim()))!;
const choose = (select: HTMLSelectElement, value: string) =>
  act(async () => {
    select.value = value;
    for (const kind of ['input', 'change'])
      select.dispatchEvent(new Event(kind, { bubbles: true }));
  });
/** Taps a supplier or customer in the outstanding list of the ledger page. */
const openParty = (name: string) =>
  act(async () =>
    [...host.querySelectorAll<HTMLElement>('.owed-main')]
      .find((b) => b.querySelector('strong')!.textContent === name)!
      .click(),
  );
/** The next answer of `f` waits for the returned function. */
function held(f: { mockImplementationOnce: (g: () => Promise<unknown>) => unknown }) {
  let answer!: (v: unknown) => void;
  f.mockImplementationOnce(() => new Promise((r) => (answer = r)));
  return (v: unknown) => act(async () => answer(v));
}

test('Day Book: asks again for its shop and for the day, and shows the day', async () => {
  const { DayBookScreen } = await import('./DayBookScreen');
  api.getDefaultShopId.mockImplementationOnce(lost);
  api.getDayBook.mockImplementationOnce(lost);
  await mount(<DayBookScreen />);
  await wait(10);
  expect(host.textContent).toContain(TRYING);
  await wait(5000); // the shop is known now; the day itself is lost once
  expect(host.textContent).toContain(TRYING);
  await wait(5000);
  expect(host.textContent).toContain('123');
  expect(host.textContent).not.toContain(TRYING);
});

test('Day Book: a slow answer for another day is never shown under the chosen day', async () => {
  const { DayBookScreen } = await import('./DayBookScreen');
  let slow!: (v: unknown) => void;
  api.getDayBook.mockImplementation(async (_s: string, d: string) =>
    d === '2026-12-23' ? new Promise((r) => (slow = r)) : day(777700),
  );
  await mount(<DayBookScreen />);
  await wait(10);
  await type(field('Day'), '2026-12-20');
  await wait(10);
  expect(host.textContent).toContain('7,777');
  await act(async () => slow(day(12300)));
  await wait(10);
  expect(host.textContent).toContain('7,777');
});

test('Profit: a lost answer is asked again, and a slow one for another period is dropped', async () => {
  const { ProfitScreen } = await import('./DayBookScreen');
  const profit = (p: number) => ({ summary: { grossProfitPaise: p }, items: [] });
  const slow: ((v: unknown) => void)[] = [];
  api.getProfitReport.mockImplementationOnce(lost);
  api.getProfitReport.mockImplementation(async (_s: string, from: string) =>
    from === '2026-12-01' ? new Promise((r) => slow.push(r)) : profit(777700),
  );
  await mount(<ProfitScreen />);
  await wait(10);
  expect(host.textContent).toContain(TRYING);
  await wait(5000);
  expect(slow).toHaveLength(1);
  const period = host.querySelector('select')!;
  await act(async () => {
    period.value = 'this_year';
    period.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await wait(10);
  expect(host.textContent).toContain('7,777');
  await act(async () => slow[0]!(profit(12300)));
  await wait(10);
  expect(host.textContent).toContain('7,777');
});

test('Reports: opens with the shop’s date once the signal is back', async () => {
  const { ReportsScreen } = await import('./ReportsScreen');
  api.getDefaultShopId.mockImplementationOnce(lost);
  api.getShopBusinessDate.mockImplementationOnce(lost);
  await mount(<ReportsScreen />);
  await wait(10);
  expect(host.textContent).toContain(TRYING);
  await wait(15000);
  expect(host.textContent).not.toContain(TRYING);
  const dates = [...host.querySelectorAll<HTMLInputElement>('input[type="date"]')];
  expect(dates.map((d) => d.value)).toContain('2026-12-23');
});

test('Sales history: the retry reads today, not the day of the saved copy it was showing', async () => {
  const { SalesHistoryScreen } = await import('./SalesHistoryScreen');
  putSnapshot('sales-history', 'u', 'shop', {
    sales: [],
    report: recon('2026-12-22'),
    date: '2026-12-22',
  });
  api.listRecentSales.mockImplementationOnce(lost);
  await mount(<SalesHistoryScreen />);
  await wait(10);
  expect(host.querySelector('[data-testid="snapshot-note"]')).not.toBeNull();
  await wait(5000);
  expect(host.querySelector('[data-testid="snapshot-note"]')).toBeNull();
  expect(host.textContent).not.toContain(TRYING);
  expect(field('Reconciliation business date').value).toBe('2026-12-23');
  expect(api.getShopDayReconciliation.mock.lastCall).toEqual(['shop', '2026-12-23']);
});

test('Sales history: a day the user picked while it was retrying is kept', async () => {
  const { SalesHistoryScreen } = await import('./SalesHistoryScreen');
  api.listRecentSales.mockImplementationOnce(lost);
  await mount(<SalesHistoryScreen />);
  await wait(10);
  await type(field('Reconciliation business date'), '2026-12-19');
  await wait(5000);
  expect(field('Reconciliation business date').value).toBe('2026-12-19');
  expect(api.getShopDayReconciliation.mock.lastCall).toEqual(['shop', '2026-12-19']);
});

test('Orders: the shop is asked again, and the message goes when the orders are read', async () => {
  const { OrdersScreen } = await import('./OrdersScreen');
  api.getDefaultShopId.mockImplementationOnce(lost);
  api.listOnlineOrders.mockImplementationOnce(lost);
  await mount(<OrdersScreen />);
  await wait(10);
  expect(host.textContent).toContain(TRYING);
  await wait(15000);
  expect(api.listOnlineOrders.mock.lastCall![0]).toBe('shop');
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

test('Online shop: the settings unlock once they are read', async () => {
  const { OnlineShopScreen } = await import('./OnlineShopScreen');
  api.getStorefrontSettings.mockImplementationOnce(lost);
  await mount(<OnlineShopScreen />);
  await wait(10);
  const locked = () => [...host.querySelectorAll('fieldset')].every((f) => f.disabled);
  expect(locked()).toBe(true);
  await wait(5000);
  expect(locked()).toBe(false);
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

test('Customers: the list is asked again', async () => {
  const { CustomersScreen } = await import('./CustomersScreen');
  api.listCustomers.mockImplementationOnce(lost);
  await mount(<CustomersScreen />);
  await wait(10);
  expect(host.textContent).toContain(TRYING);
  await wait(5000);
  expect(host.textContent).toContain('Ramesh');
  expect(host.textContent).not.toContain(TRYING);
});

test('Customers: the chosen customer’s bills are asked again, and ticks made since are kept', async () => {
  const { CustomersScreen } = await import('./CustomersScreen');
  api.listCustomerOutstandingInvoices.mockResolvedValue([
    {
      sale_invoice_id: 's1',
      doc_no: 'INV-7',
      outstanding_paise: '5000',
      business_date: '2026-12-20',
    },
  ]);
  api.listCustomerOutstandingInvoices.mockImplementationOnce(lost);
  await mount(<CustomersScreen />);
  await wait(10);
  await openParty('Ramesh');
  await wait(10);
  expect(host.textContent).toContain('Could not load this customer yet');
  await wait(5000);
  expect(host.textContent).toContain('INV-7');
  expect(host.textContent).not.toContain('Could not load');
  const tick = [...host.querySelectorAll('tr')]
    .find((r) => r.textContent!.includes('INV-7'))!
    .querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  await act(async () => tick.click());
  await wait(60000);
  expect(tick.checked).toBe(true);
  expect(api.listCustomerOutstandingInvoices).toHaveBeenCalledTimes(2);
});

test('Suppliers: the list is asked again', async () => {
  const { SuppliersScreen } = await import('./SuppliersScreen');
  api.getSupplierOutstanding.mockImplementationOnce(lost);
  await mount(<SuppliersScreen url="/suppliers" />);
  await wait(10);
  expect(host.textContent).toContain(TRYING);
  await wait(5000);
  expect(host.textContent).not.toContain(TRYING);
  expect(api.getSupplierOutstanding).toHaveBeenCalledTimes(2);
});

test('Settings: the saved settings are asked again', async () => {
  const { SettingsScreen } = await import('./SettingsScreen');
  api.getShopSettings.mockImplementationOnce(lost);
  await mount(<SettingsScreen />);
  await wait(10);
  expect(host.textContent).toContain(TRYING);
  await wait(5000);
  expect(host.textContent).not.toContain(TRYING);
  expect([...host.querySelectorAll('input')].map((i) => i.value)).toContain('Dash Super Bazar');
});

test('a refusal is final: the reason stays and the server is not asked again', async () => {
  const { DayBookScreen } = await import('./DayBookScreen');
  api.getDayBook.mockRejectedValue({ code: '42501', message: 'not permitted' });
  await mount(<DayBookScreen />);
  await wait(60000);
  expect(api.getDayBook).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain('not permitted');
});

test('a closed page stops asking; a page still open asks at once when the phone is back online', async () => {
  const { DayBookScreen } = await import('./DayBookScreen');
  api.getDefaultShopId.mockImplementation(lost);
  await mount(<DayBookScreen />);
  await wait(16000); // asked at 0, 5 and 15 s; next at 35 s
  expect(api.getDefaultShopId).toHaveBeenCalledTimes(3);
  await act(async () => void window.dispatchEvent(new Event('online')));
  await wait(10);
  expect(api.getDefaultShopId).toHaveBeenCalledTimes(4);
  await act(async () => render(null, host));
  await wait(60000);
  expect(api.getDefaultShopId).toHaveBeenCalledTimes(4);
});

// The independent review of this change (23 Dec): what a retry must never do.
test('Reports: a retry never writes over a failed invariant check', async () => {
  const { ReportsScreen } = await import('./ReportsScreen');
  api.getDayBook.mockResolvedValue([]);
  api.listParties.mockImplementationOnce(lost).mockImplementationOnce(lost);
  await mount(<ReportsScreen />);
  await wait(10);
  const status = () => host.querySelector('[role="status"]')?.textContent ?? '';
  const [from, to] = host.querySelectorAll<HTMLInputElement>('input[type="date"]');
  await type(from!, '2026-12-01');
  await type(to!, '2026-12-10');
  await act(async () => button(/^Refresh$/).click());
  await wait(10);
  expect(status()).toContain('FAIL');
  await wait(5000); // lost again
  expect(status()).toContain('FAIL');
  expect(alerts().join()).toContain(TRYING);
  await wait(10000); // read
  expect(status()).toContain('FAIL');
  expect(alerts().join()).not.toContain(TRYING);
  expect([from!.value, to!.value]).toEqual(['2026-12-01', '2026-12-10']);
});

const ready = {
  id: 'o1',
  publicRef: 'R1',
  status: 'READY',
  contactName: 'A',
  contactPhone: '9',
  totalPaise: 100,
  deliveryFeePaise: 0,
  fulfilment: 'pickup',
  expiresAt: '2026-12-24T00:00:00Z',
  revision: 1,
};
test('Orders: the reason a hand-over failed stays, whatever the background reads did', async () => {
  const { OrdersScreen } = await import('./OrdersScreen');
  vi.stubGlobal('confirm', () => true);
  api.listOnlineOrders.mockImplementation(async (_s: string, open: boolean) =>
    open ? [ready] : [],
  );
  await mount(<OrdersScreen />);
  await wait(10);
  await act(async () => button(/^Active/).click());
  await act(async () => host.querySelector<HTMLButtonElement>('.kit-doc')!.click());
  api.listOnlineOrders.mockImplementationOnce(lost);
  await wait(30000);
  expect(alerts()).toHaveLength(1);
  await wait(30000);
  expect(alerts()).toHaveLength(0);
  api.fulfilOnlineOrder.mockImplementation(lost);
  await act(async () => button(/^Hand over/).click());
  await wait(60000);
  expect(api.fulfilOnlineOrder).toHaveBeenCalledTimes(1);
  expect(alerts()).toEqual(['Order R1: Failed to fetch']);
  vi.unstubAllGlobals();
});

test('Sales history: a day picked while the answer is on its way is kept', async () => {
  const { SalesHistoryScreen } = await import('./SalesHistoryScreen');
  api.listRecentSales.mockImplementationOnce(lost);
  await mount(<SalesHistoryScreen />);
  await wait(10);
  const answer = held(api.getShopBusinessDate);
  await wait(5000);
  await type(field('Reconciliation business date'), '2026-12-19');
  await answer('2026-12-23');
  await wait(10);
  expect(field('Reconciliation business date').value).toBe('2026-12-19');
  // The 23 Dec totals that came are not shown under 19 Dec.
  expect(host.querySelector('[data-testid="day-reconciliation-summary"]')).toBeNull();
});

test('Sales history: totals the user refreshed are not replaced by a slower answer for today', async () => {
  const { SalesHistoryScreen } = await import('./SalesHistoryScreen');
  api.listRecentSales.mockImplementationOnce(lost);
  await mount(<SalesHistoryScreen />);
  await wait(10);
  const answer = held(api.listRecentSales);
  await wait(5000);
  await type(field('Reconciliation business date'), '2026-12-19');
  api.getShopDayReconciliation.mockImplementation(async (_s: string, d: string) => recon(d, 19));
  await act(async () => button(/^Refresh totals$/).click());
  await wait(10);
  const first = () =>
    host.querySelector('[data-testid="day-reconciliation-summary"] td')?.textContent;
  expect(first()).toBe('19');
  await answer([]);
  await wait(10);
  expect(first()).toBe('19');
});

test('Sales history: a void reads the same day again and shows the new totals', async () => {
  const { SalesHistoryScreen } = await import('./SalesHistoryScreen');
  vi.stubGlobal('confirm', () => true);
  api.listRecentSales.mockResolvedValue([
    {
      id: 's1',
      doc_no: 'INV-1',
      status: 'FINALIZED',
      business_date: '2026-12-23',
      total_paise: 100,
    },
  ]);
  api.voidSale.mockResolvedValue(undefined);
  await mount(<SalesHistoryScreen />);
  await wait(10);
  api.getShopDayReconciliation.mockImplementation(async (_s: string, d: string) => recon(d, 2));
  api.getSaleReceipt.mockResolvedValue({
    invoice: {
      id: 's1',
      doc_no: 'INV-1',
      status: 'FINALIZED',
      total_paise: 100,
      business_date: '2026-12-23',
      subtotal_paise: 100,
      discount_paise: 0,
      extra_paise: 0,
      round_off_paise: 0,
      tax_paise: 0,
    },
    lines: [],
    payments: [],
  });
  await act(async () => host.querySelector<HTMLButtonElement>('.kit-doc')!.click());
  await wait(10);
  await act(async () => button(/^Void/).click());
  await wait(10);
  expect(api.voidSale).toHaveBeenCalledTimes(1);
  expect(host.querySelector('[data-testid="day-reconciliation-summary"] td')?.textContent).toBe(
    '2',
  );
  vi.unstubAllGlobals();
});

test('moving on from a day that could not be read takes its message away', async () => {
  const { DayBookScreen, ProfitScreen } = await import('./DayBookScreen');
  api.getDayBook.mockImplementationOnce(lost);
  await mount(<DayBookScreen />);
  await wait(10);
  expect(alerts().join()).toContain(TRYING);
  await type(field('Day'), '2026-12-20');
  await wait(10);
  expect(alerts()).toEqual([]);
  await act(async () => render(null, host));
  api.getProfitReport.mockResolvedValue({ summary: { grossProfitPaise: 777700 }, items: [] });
  api.getProfitReport.mockImplementationOnce(lost);
  await mount(<ProfitScreen />);
  await wait(10);
  await choose(host.querySelector('select')!, 'this_year');
  await wait(10);
  expect(host.textContent).toContain('7,777');
  expect(alerts()).toEqual([]);
});

test('Profit: the profit stays on screen while only the expenses are asked again', async () => {
  const { ProfitScreen } = await import('./DayBookScreen');
  api.getProfitReport.mockResolvedValue({ summary: { grossProfitPaise: 777700 }, items: [] });
  api.getExpensesByCategory.mockImplementationOnce(lost);
  await mount(<ProfitScreen />);
  await wait(10);
  expect(host.textContent).toContain('7,777');
  const answer = held(api.getProfitReport);
  await wait(5000);
  expect(host.textContent).toContain('7,777');
  await answer({ summary: { grossProfitPaise: 777700 }, items: [] });
  await wait(10);
  expect(alerts()).toEqual([]);
});

test('someone removed from the shop is told so once, and the saved copy goes', async () => {
  const { SalesHistoryScreen } = await import('./SalesHistoryScreen');
  putSnapshot('sales-history', 'u', 'shop', {
    sales: [],
    report: recon('2026-12-22'),
    date: '2026-12-22',
  });
  api.getDefaultShopId.mockRejectedValue({
    code: 'PGRST116',
    message: 'Cannot coerce the result to a single JSON object',
  });
  await mount(<SalesHistoryScreen />);
  await wait(60000);
  expect(api.getDefaultShopId).toHaveBeenCalledTimes(1);
  expect(alerts().join()).toContain('Your shop could not be opened');
  expect(host.querySelector('[data-testid="day-reconciliation-summary"]')).toBeNull();
  expect(host.querySelector('[data-testid="snapshot-note"]')).toBeNull();
});

test('Suppliers: a payment synced while the list is being read never leaves it unread', async () => {
  const { SuppliersScreen } = await import('./SuppliersScreen');
  const answer = held(api.getSupplierOutstanding);
  await mount(<SuppliersScreen url="/suppliers" />);
  await wait(10);
  api.getSupplierOutstanding.mockImplementationOnce(lost);
  await act(
    async () => void window.dispatchEvent(new CustomEvent('dsb-offline-supplier-payments')),
  );
  await wait(10);
  await answer([]);
  await wait(10);
  expect(alerts().join()).toContain(TRYING);
  await wait(5000);
  expect(api.getSupplierOutstanding).toHaveBeenCalledTimes(3);
  expect(alerts()).toEqual([]);
  expect(host.textContent).toContain('No supplier');
});

test('an error that is not the connection says what it is, and is still asked again', async () => {
  const { DayBookScreen } = await import('./DayBookScreen');
  api.getDayBook.mockRejectedValueOnce(new Error('relation day_book does not exist'));
  await mount(<DayBookScreen />);
  await wait(10);
  expect(alerts()).toEqual(['relation day_book does not exist. Trying again…']);
  await wait(5000);
  expect(alerts()).toEqual([]);
});

test('Team and Devices: members, invites and devices are asked again', async () => {
  const { TeamScreen } = await import('./TeamScreen');
  const { DevicesScreen } = await import('./DevicesScreen');
  api.listInvites.mockResolvedValue([]).mockImplementationOnce(lost);
  api.listTenantUsers.mockResolvedValue([]).mockImplementationOnce(lost);
  api.listDevices.mockResolvedValue([]).mockImplementationOnce(lost).mockImplementationOnce(lost);
  api.listCrashes.mockResolvedValue([]).mockImplementationOnce(lost);
  for (const [page, lists] of [
    [<TeamScreen />, 2],
    [<DevicesScreen />, 3],
  ] as const) {
    await mount(page);
    await wait(10);
    expect(alerts().filter((a) => a!.includes(TRYING))).toHaveLength(lists);
    await wait(5000);
    expect(alerts()).toEqual([]);
    await act(async () => render(null, host));
  }
});

// The re-check of the corrections (23 Dec).
test('Sales history: an old-DSB comparison goes with the totals it was made against', async () => {
  const { SalesHistoryScreen } = await import('./SalesHistoryScreen');
  putSnapshot('sales-history', 'u', 'shop', {
    sales: [],
    report: recon('2026-12-22'),
    date: '2026-12-22',
  });
  api.listRecentSales.mockImplementationOnce(lost);
  await mount(<SalesHistoryScreen />);
  await wait(10);
  const pick = host.querySelector<HTMLInputElement>('input[type="file"]')!;
  const backup = JSON.stringify({ version: 3, exportedAt: '2026-12-22T15:00:00Z' });
  Object.defineProperty(pick, 'files', {
    value: [{ name: 'old-dsb.json', size: backup.length, text: async () => backup }],
  });
  await act(async () => void pick.dispatchEvent(new Event('change', { bubbles: true })));
  await wait(10);
  expect(host.textContent).toContain('old-dsb.json');
  await wait(5000); // the signal is back: today's totals
  expect(field('Reconciliation business date').value).toBe('2026-12-23');
  expect(host.textContent).not.toContain('old-dsb.json');
});

test('Sales history: a date cleared while the answer is on its way is filled with its day', async () => {
  const { SalesHistoryScreen } = await import('./SalesHistoryScreen');
  const answer = held(api.listRecentSales);
  await mount(<SalesHistoryScreen />);
  await wait(10);
  await type(field('Reconciliation business date'), '');
  await answer([]);
  await wait(10);
  expect(field('Reconciliation business date').value).toBe('2026-12-23');
  expect(host.querySelector('[data-testid="day-reconciliation-summary"]')).not.toBeNull();
});

test('Suppliers: a slow read from before a payment never shows the paid bill as due again', async () => {
  const { SuppliersScreen } = await import('./SuppliersScreen');
  const bill = (paid: string, due: string) => [
    {
      purchase_bill_id: 'b1',
      bill_no: 'ACME-1',
      business_date: '2026-12-20',
      total_paise: '50000',
      returned_paise: '0',
      allocated_paise: paid,
      outstanding_paise: due,
    },
  ];
  api.listSupplierBills.mockResolvedValue(bill('50000', '0'));
  const before = held(api.listSupplierBills);
  await mount(<SuppliersScreen url="/suppliers?supplier=p1&view=bills" />);
  await wait(10);
  expect(api.listSupplierBills).toHaveBeenCalledTimes(1);
  await act(
    async () => void window.dispatchEvent(new CustomEvent('dsb-offline-supplier-payments')),
  );
  await wait(10);
  const shown = host.textContent;
  expect(shown).toContain('ACME-1');
  await before(bill('0', '50000'));
  await wait(10);
  expect(host.textContent).toBe(shown);
});

test('Orders: an old error does not hide that the list could not be refreshed', async () => {
  const { OrdersScreen } = await import('./OrdersScreen');
  vi.stubGlobal('confirm', () => true);
  api.listOnlineOrders.mockImplementation(async (_s: string, open: boolean) =>
    open ? [ready] : [],
  );
  api.fulfilOnlineOrder.mockRejectedValue(new Error('order changed'));
  await mount(<OrdersScreen />);
  await wait(10);
  await act(async () => button(/^Active/).click());
  await act(async () => host.querySelector<HTMLButtonElement>('.kit-doc')!.click());
  await act(async () => button(/^Hand over/).click());
  await wait(10);
  expect(alerts()).toEqual(['Order R1: order changed']);
  api.listOnlineOrders.mockImplementation(lost);
  await wait(30000);
  expect(alerts()).toEqual(['Order R1: order changed', 'Failed to fetch']);
  vi.unstubAllGlobals();
});

// The last look at the corrections (23 Dec).
test('Suppliers: a read from before a supplier switch never puts an older draft amount back', async () => {
  const { SuppliersScreen } = await import('./SuppliersScreen');
  vi.stubGlobal('confirm', () => true);
  saved.party = 'p1';
  const owed = (partyId: string, partyName: string) => ({
    partyId,
    partyName,
    netLedgerBalance: '50000',
    grossOpenBills: '50000',
    unallocatedCashAdvances: '0',
    returnCredits: '0',
    strandedAllocationsOnVoidBills: 0,
  });
  api.getSupplierOutstanding.mockResolvedValue([owed('p1', 'Acme Traders'), owed('p2', 'Beta')]);
  api.listSupplierBills.mockReset().mockResolvedValue([]);
  await mount(<SuppliersScreen url="/suppliers" />);
  await wait(10);
  const amount = () =>
    [...host.querySelectorAll<HTMLInputElement>('.party-sheet input')].find((i) =>
      ['300', '500'].includes(i.value),
    );
  await openParty('Acme Traders');
  await wait(10);
  await act(async () => button(/^Record payment$/).click());
  await wait(10);
  expect(amount()?.value).toBe('300');
  const older = held(api.listSupplierBills);
  await act(
    async () => void window.dispatchEvent(new CustomEvent('dsb-offline-supplier-payments')),
  );
  await wait(10);
  await type(amount()!, '500');
  held(api.listSupplierBills); // Beta never answers
  await openParty('Beta');
  await wait(10);
  const newest = held(api.listSupplierBills);
  await openParty('Acme Traders');
  await wait(10);
  expect(saved.draft.payload.amountPaise).toBe('50000');
  await older([]);
  await wait(10);
  await newest([]);
  await wait(10);
  expect(amount()?.value).toBe('500');
  saved.party = '';
  vi.unstubAllGlobals();
});

test('Sales history: a slow refresh of the saved day does not take today’s totals away', async () => {
  const { SalesHistoryScreen } = await import('./SalesHistoryScreen');
  putSnapshot('sales-history', 'u', 'shop', {
    sales: [],
    report: recon('2026-12-22'),
    date: '2026-12-22',
  });
  api.listRecentSales.mockImplementationOnce(lost);
  await mount(<SalesHistoryScreen />);
  await wait(10);
  const slow = held(api.getShopDayReconciliation);
  await act(async () => button(/^Refresh totals$/).click());
  await wait(5000);
  await slow(recon('2026-12-22'));
  await wait(10);
  expect(field('Reconciliation business date').value).toBe('2026-12-23');
  expect(host.querySelector('[data-testid="day-reconciliation-summary"]')).not.toBeNull();
});
