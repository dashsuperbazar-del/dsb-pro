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
  listRecentSales: vi.fn(),
  getShopDayReconciliation: vi.fn(),
  listOpenRemarks: vi.fn(async () => []),
  listCustomers: vi.fn(),
  listCustomerBalances: vi.fn(async () => []),
  listCustomerLedger: vi.fn(async () => []),
  listCustomerOutstandingInvoices: vi.fn(),
  getSupplierOutstanding: vi.fn(),
  listParties: vi.fn(async () => [{ id: 'p1', name: 'Acme Traders' }]),
  listPurchaseHistory: vi.fn(async () => []),
  listOnlineOrders: vi.fn(),
  expireDueOnlineOrders: vi.fn(async () => 0),
  listItems: vi.fn(async () => []),
  listStorefrontItems: vi.fn(async () => []),
  getShopSettings: vi.fn(),
  getShopContact: vi.fn(async () => ({ phone: '', receiptFooter: '' })),
}));
vi.mock('@dsb-pro/adapters', async (original) => ({ ...(await original<object>()), ...api }));
vi.mock('../lib/offlineSync', async (original) => ({
  ...(await original<object>()),
  waitForOfflineRuntime: vi.fn(async () => undefined),
  listOpenFinancialAttempts: vi.fn(async () => []),
  listFinancialDrafts: vi.fn(async () => []),
}));

const day = (sales: number) => [{ sales_paise: sales, purchases_paise: 0, expenses_paise: 0 }];
// Every figure the page prints, as 0.
const recon = (businessDate: string) =>
  new Proxy(
    { businessDate, invoiceCount: 3, soldItems: [], paymentModes: new Proxy({}, { get: () => 0 }) },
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
  api.listRecentSales.mockReset().mockResolvedValue([]);
  api.getShopDayReconciliation.mockReset().mockImplementation(async (_s, d) => recon(d));
  api.listCustomers.mockReset().mockResolvedValue([{ id: 'c1', name: 'Ramesh', phone: null }]);
  api.listCustomerOutstandingInvoices.mockReset().mockResolvedValue([]);
  api.getSupplierOutstanding.mockReset().mockResolvedValue([]);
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
  const choose = [...host.querySelectorAll('select')].find((s) =>
    s.textContent!.includes('Ramesh'),
  )!;
  await act(async () => {
    choose.value = 'c1';
    choose.dispatchEvent(new Event('change', { bubbles: true }));
    choose.dispatchEvent(new Event('input', { bubbles: true }));
  });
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
