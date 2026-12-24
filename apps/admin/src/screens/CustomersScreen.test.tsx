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

const row = (name: string) =>
  [...host.querySelectorAll<HTMLElement>('.owed-main')].find((b) => b.textContent!.includes(name))!;
const heading = () => host.querySelector('[role="dialog"] h2')?.textContent;
const amountBox = () =>
  host.querySelector<HTMLInputElement>('.party-sheet form input[type="number"]')!;
const close = () =>
  act(async () => host.querySelector<HTMLElement>('button[aria-label="Close customer"]')!.click());

test('a customer opened while a new one is being saved stays open: a payment goes to the name on the popup', async () => {
  const list = [customer('c1', 'Ramesh')];
  api.listCustomers.mockImplementation(async () => [...list]);
  let saved!: (v: unknown) => void;
  api.createCustomer.mockReturnValueOnce(new Promise((r) => (saved = r)));
  await mount();
  await vi.waitFor(() => expect(row('Ramesh')).toBeTruthy());
  await act(async () =>
    [...host.querySelectorAll('button')].find((b) => b.textContent === 'Add customer')!.click(),
  );
  const popup = host.querySelector('[role="dialog"][aria-label="Add customer"]')!;
  const form = popup.querySelector('form')!;
  form.querySelector<HTMLInputElement>('[name="name"]')!.value = 'New One';
  // Tapped twice: one customer.
  for (let i = 0; i < 2; i++)
    await act(
      async () => void form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
    );
  await act(async () => popup.querySelector<HTMLElement>('[aria-label="Close"]')!.click());
  await act(async () => row('Ramesh').click());
  list.push(customer('c2', 'New One'));
  await act(async () => saved(customer('c2', 'New One')));
  await vi.waitFor(() => expect(host.textContent).toContain('Customer New One created.'));
  expect(heading()).toBe('Ramesh');
  expect(api.createCustomer).toHaveBeenCalledTimes(1);
});

test('an amount typed for one customer never waits in another’s form', async () => {
  api.listCustomers.mockResolvedValue([customer('c1', 'Ramesh'), customer('c2', 'Sunita')]);
  await mount();
  await vi.waitFor(() => expect(row('Ramesh')).toBeTruthy());
  const open = async (name: string) => {
    await act(async () => row(name).click());
    await vi.waitFor(() => expect(heading()).toBe(name));
  };
  await open('Ramesh');
  await act(async () => {
    amountBox().value = '500';
    amountBox().dispatchEvent(new Event('input', { bubbles: true }));
  });
  await close();
  await open('Ramesh');
  expect(amountBox().value).toBe('500');
  await close();
  await open('Sunita');
  expect(amountBox().value).toBe('');
});

test('a balance that is not read yet is "…", never ₹0.00', async () => {
  let answer!: (v: unknown) => void;
  api.listCustomerBalances.mockReturnValue(new Promise((r) => (answer = r)));
  history.replaceState(null, '', '/customers?customer=c1');
  await mount();
  const owes = () => host.querySelector('.party-sheet .kit-stat')?.textContent;
  await vi.waitFor(() => expect(owes()).toBe('Customer owes…'));
  await act(async () => answer([{ customer_id: 'c1', balance_paise: 70000 }]));
  await vi.waitFor(() => expect(owes()).toBe('Customer owes₹700.00'));
});

test('a result said about one customer is not read under another’s name', async () => {
  api.listCustomers.mockResolvedValue([customer('c1', 'Ramesh'), customer('c2', 'Sunita')]);
  api.listCustomerBalances.mockResolvedValue([]);
  const { sendFinancialAttempt, newFinancialDraft } = await import('../lib/offlineSync');
  vi.mocked(newFinancialDraft).mockResolvedValue({ id: 'd' } as never);
  let sent!: (v: unknown) => void;
  vi.mocked(sendFinancialAttempt).mockReturnValue(new Promise((r) => (sent = r)) as never);
  await mount();
  await vi.waitFor(() => expect(row('Ramesh')).toBeTruthy());
  const open = async (name: string) => {
    await act(async () => row(name).click());
    await vi.waitFor(() => expect(heading()).toBe(name));
  };
  const pay = async () => {
    await vi.waitFor(() =>
      expect(host.querySelector<HTMLButtonElement>('.party-sheet button.primary')!.disabled).toBe(
        false,
      ),
    );
    await act(async () => {
      amountBox().value = '500';
      amountBox().dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(
      async () =>
        void amountBox()
          .closest('form')!
          .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
    );
    await vi.waitFor(() => expect(sendFinancialAttempt).toHaveBeenCalled());
  };
  const said = () => host.querySelector('.party-sheet > [role="status"]')?.textContent;
  await open('Ramesh');
  await pay();
  await open('Sunita'); // before the answer
  await act(async () => sent({ state: 'COMMITTED' }));
  await vi.waitFor(() => expect(said()).toMatch(/^Ramesh: Payment recorded/));
  await open('Ramesh');
  expect(said()).toBeUndefined();
});
