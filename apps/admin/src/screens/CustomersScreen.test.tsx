// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { CustomersScreen } from './CustomersScreen';
import { clearSnapshots, peekSnapshot, putSnapshot } from '../lib/routeSnapshot';

const api = vi.hoisted(() => ({
  createCustomer: vi.fn(),
  updateCustomer: vi.fn(),
  archiveCustomer: vi.fn(),
  getCurrentMembership: vi.fn(),
  getDefaultShopId: vi.fn().mockResolvedValue('shop'),
  getStorefrontSettings: vi.fn().mockResolvedValue(null),
  getShopBusinessDate: vi.fn().mockResolvedValue('2026-10-17'),
  listCustomerBalances: vi.fn(),
  listCustomerLedger: vi.fn().mockResolvedValue([]),
  listCustomerOutstandingInvoices: vi.fn().mockResolvedValue([]),
  listCustomers: vi.fn(),
  recordCustomerPaymentV2: vi.fn(),
  lookupFinancialRequest: vi.fn(),
  voidPayment: vi.fn(),
  getSession: vi.fn().mockResolvedValue({ user: { id: 'u' } }),
  onAuthStateChange: vi.fn(),
}));
vi.mock('@dsb-pro/adapters', async (original) => ({ ...(await original<object>()), ...api }));
vi.mock('../lib/offlineSync', () => ({
  listOpenFinancialAttempts: vi.fn().mockResolvedValue([]),
  newFinancialDraft: vi.fn(),
  reconcileFinancialAttempt: vi.fn(),
  sendFinancialAttempt: vi.fn(),
  waitForOfflineRuntime: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../components/CustomerStatement', () => ({ CustomerStatement: () => null }));

const host = document.createElement('div');
const customer = (id: string, name: string) => ({ id, name, phone: null });
beforeEach(() => {
  clearSnapshots();
  document.body.append(host);
  api.getCurrentMembership.mockResolvedValue({ tenantId: 't', role: 'owner' });
  api.listCustomers.mockResolvedValue([customer('c1', 'Fresh Customer')]);
  api.listCustomerBalances.mockResolvedValue([]);
});
afterEach(async () => {
  await act(async () => render(null, host));
  host.remove();
});
const mount = () => act(async () => render(<CustomersScreen />, host));

test('SP2: a revisit lists saved customers at once and replaces them with the fresh list', async () => {
  putSnapshot('customers', 'u', 'shop', {
    customers: [customer('c0', 'Saved Customer')],
    balances: {},
  });
  let finish!: (v: unknown) => void;
  api.listCustomers.mockReturnValue(new Promise((r) => (finish = r)));
  await mount();
  await vi.waitFor(() => expect(host.textContent).toContain('Saved Customer'));
  expect(host.querySelector('[data-testid="snapshot-note"]')).not.toBeNull();
  await act(async () => finish([customer('c1', 'Fresh Customer')]));
  await vi.waitFor(() => expect(host.textContent).toContain('Fresh Customer'));
  expect(host.textContent).not.toContain('Saved Customer');
  expect(peekSnapshot('customers', 'u')?.value).toMatchObject({
    customers: [{ name: 'Fresh Customer' }],
  });
});

test('SP2: a failed refresh warns; lost membership clears the saved list', async () => {
  putSnapshot('customers', 'u', 'shop', {
    customers: [customer('c0', 'Saved Customer')],
    balances: {},
  });
  api.listCustomerBalances.mockRejectedValueOnce(new Error('offline'));
  await mount();
  await vi.waitFor(() =>
    expect(host.querySelector('[data-testid="snapshot-note"]')?.textContent).toContain(
      'Could not refresh',
    ),
  );
  await act(async () => render(null, host));
  api.getCurrentMembership.mockResolvedValueOnce(null);
  await mount();
  await vi.waitFor(() => expect(host.textContent).toContain('No tenant membership'));
  expect(host.textContent).not.toContain('Saved Customer');
  expect(peekSnapshot('customers', 'u')).toBeNull();
});

test('left open overnight: the receipt gets the new day, but a typed date stays', async () => {
  vi.useFakeTimers({ now: new Date(2026, 9, 17, 22, 0), toFake: ['Date', 'setInterval'] });
  try {
    await mount();
    await vi.waitFor(() => expect(host.textContent).toContain('Fresh Customer'));
    const open = [...host.querySelectorAll<HTMLElement>('button')].find((b) =>
      b.textContent?.includes('Fresh Customer'),
    )!;
    await act(async () => open.click());
    const field = () => host.querySelector<HTMLInputElement>('form input[type="date"]')!;
    await vi.waitFor(() => expect(field().value).toBe('2026-10-17'));
    const wake = async (day: number) => {
      vi.setSystemTime(new Date(2026, 9, day, 8, 0));
      api.getShopBusinessDate.mockResolvedValue(`2026-10-${day}`);
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    };
    await wake(18);
    await vi.waitFor(() => expect(field().value).toBe('2026-10-18'));
    await act(async () => {
      field().value = '2026-10-15';
      field().dispatchEvent(new Event('input', { bubbles: true }));
    });
    await wake(19);
    await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
    expect(field().value).toBe('2026-10-15');
  } finally {
    vi.useRealTimers();
    api.getShopBusinessDate.mockResolvedValue('2026-10-17');
  }
});
