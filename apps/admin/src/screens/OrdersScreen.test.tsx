// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';

const api = vi.hoisted(() => ({
  expireDueOnlineOrders: vi.fn(async () => 0),
  fulfilOnlineOrder: vi.fn(),
  getDefaultShopId: vi.fn(async () => 'shop'),
  getStorefrontSettings: vi.fn(async () => null),
  listOnlineOrderLines: vi.fn(),
  listOnlineOrders: vi.fn(),
  adjustOnlineOrder: vi.fn(),
  setOnlineOrderStatus: vi.fn(),
}));
vi.mock('@dsb-pro/adapters', () => api);
const { OrdersScreen } = await import('./OrdersScreen');

const order = (o: object = {}) => ({
  id: 'o1',
  publicRef: 'ORD-7',
  status: 'NEW',
  contactName: 'Meena',
  contactPhone: '9800000000',
  contactAddress: 'Lane 4',
  customerNote: null,
  cancelReason: null,
  fulfilment: 'delivery',
  deliverySlot: '5-7 pm',
  deliveryFeePaise: 2000,
  totalPaise: 52000,
  expiresAt: new Date(Date.now() + 40 * 60000).toISOString(),
  revision: 3,
  ...o,
});
const line = (qty: string) => ({
  lineNo: 1,
  itemName: 'Toor Dal',
  unitName: 'Pkt',
  qty,
  unitPricePaise: 10000,
  lineTotalPaise: Number(qty) * 10000,
});
const host = document.createElement('div');
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(text))!;
const settle = () => act(async () => new Promise((r) => setTimeout(r, 5)));
const tap = async (text: string) => {
  await act(async () => button(text).click());
  await settle();
};
const mount = async () => {
  await act(async () => render(<OrdersScreen />, host));
  await settle();
};
const sheet = () => host.querySelector('[aria-label="Order detail"]');
beforeEach(() => {
  document.body.append(host);
  vi.clearAllMocks();
  api.listOnlineOrders.mockImplementation(async (_s: string, open: boolean) =>
    open ? [order()] : [],
  );
  api.listOnlineOrderLines.mockResolvedValue([line('5')]);
});
afterEach(async () => {
  await act(async () => render(null, host));
  host.remove();
  vi.unstubAllGlobals();
});

test('an order is one card; it opens as a popup with its items, total and next step', async () => {
  await mount();
  const card = host.querySelector('[data-testid="online-order"]')!;
  expect(card.textContent).toContain('Meena');
  expect(card.textContent).toContain('ORD-7 · Delivery 5-7 pm');
  expect(card.textContent).toContain('₹520.00');
  expect(card.textContent).toContain('New');
  expect(card.textContent).toMatch(/(39|40) min left/);
  expect(api.listOnlineOrderLines).not.toHaveBeenCalled();
  await tap('Meena');
  expect(sheet()!.textContent).toContain('Toor Dal');
  expect(sheet()!.textContent).toContain('5 Pkt × ₹100.00');
  expect(sheet()!.textContent).toContain('Lane 4');
  expect(sheet()!.textContent).toContain('Delivery fee');
  api.setOnlineOrderStatus.mockResolvedValue({ status: 'CONFIRMED' });
  api.listOnlineOrders.mockImplementation(async (_s: string, open: boolean) =>
    open ? [order({ status: 'CONFIRMED', revision: 4 })] : [],
  );
  await tap('Confirm');
  expect(api.setOnlineOrderStatus).toHaveBeenCalledWith('o1', 'CONFIRMED', 3);
  // The popup stays on the same order, with its new step and what happened.
  expect(sheet()!.querySelector('[data-testid="order-status"]')!.textContent).toBe('Confirmed');
  expect(sheet()!.textContent).toContain('Order ORD-7: Confirmed.');
  expect(sheet()!.querySelector('[data-testid="wa-notify"]')).not.toBeNull();
  await tap('Start packing');
  expect(api.setOnlineOrderStatus).toHaveBeenLastCalledWith('o1', 'PREPARING', 4);
});

test('what went wrong on one order is not shown on the next, and a refused change is not told to the customer', async () => {
  vi.stubGlobal('prompt', () => 'Agreed on phone');
  api.listOnlineOrders.mockImplementation(async (_s: string, open: boolean) =>
    open ? [order(), order({ id: 'o2', publicRef: 'ORD-8', contactName: 'Rekha' })] : [],
  );
  await mount();
  await tap('Meena');
  await tap('Change quantities');
  const box = host.querySelector<HTMLInputElement>('.qty-edit')!;
  await act(async () => {
    box.value = '2';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  api.adjustOnlineOrder.mockRejectedValue(new Error('not enough stock'));
  await tap('Save changes');
  expect(sheet()!.querySelector('[role="alert"]')!.textContent).toContain('not enough stock');
  expect(host.querySelector('[data-testid="wa-notify"]')).toBeNull();
  await tap('Close detail');
  await tap('Rekha');
  expect(sheet()!.textContent).toContain('Order ORD-8');
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

test('an answer that comes after another order was opened says which order it is about', async () => {
  api.listOnlineOrders.mockImplementation(async (_s: string, open: boolean) =>
    open ? [order(), order({ id: 'o2', publicRef: 'ORD-8', contactName: 'Rekha' })] : [],
  );
  await mount();
  await tap('Meena');
  let refuse!: (e: Error) => void;
  api.setOnlineOrderStatus.mockImplementation(() => new Promise((_, r) => (refuse = r)));
  await tap('Confirm');
  await tap('Close detail');
  await tap('Rekha');
  await act(async () => refuse(new Error('order changed on another phone')));
  await settle();
  expect(sheet()!.textContent).toContain('Order ORD-8');
  expect(sheet()!.querySelector('[role="alert"]')!.textContent).toBe(
    'Order ORD-7: order changed on another phone',
  );
});

test('a changed quantity is saved with its reason, and the items are read again', async () => {
  vi.stubGlobal('prompt', () => 'Agreed on phone');
  await mount();
  await tap('Meena');
  await tap('Change quantities');
  const box = host.querySelector<HTMLInputElement>('.qty-edit')!;
  await act(async () => {
    box.value = '2';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  api.adjustOnlineOrder.mockResolvedValue({ status: 'NEW', revision: 4, totalPaise: '22000' });
  api.listOnlineOrderLines.mockResolvedValue([line('2')]);
  // The list is slow to come back: the old total must not be offered to the customer meanwhile.
  const read: (() => void)[] = [];
  api.listOnlineOrders.mockImplementation(
    (_s: string, open: boolean) =>
      new Promise((r) =>
        read.push(() => r(open ? [order({ totalPaise: 22000, revision: 4 })] : [])),
      ),
  );
  await tap('Save changes');
  const offer = () => host.querySelector('[data-testid="wa-notify"]')!;
  expect(offer().textContent).toContain('we changed your order ORD-7');
  expect(offer().textContent).not.toContain('520');
  expect(read).toHaveLength(2);
  for (const a of sheet()!.querySelectorAll('a'))
    expect(decodeURIComponent(a.href)).not.toContain('520');
  expect(sheet()!.querySelector('header')!.textContent).toContain('₹220.00');
  await act(async () => read.forEach((r) => r()));
  expect(sheet()!.querySelector('header')!.textContent).toContain('₹220.00');
  expect(api.adjustOnlineOrder).toHaveBeenCalledWith(
    'o1',
    3,
    [{ lineNo: 1, qty: '2' }],
    'Agreed on phone',
  );
  await vi.waitFor(() => expect(sheet()!.textContent).toContain('2 Pkt × ₹100.00'));
});

test('a list asked for before the change, answered after it, does not bring the old total back; hand-over takes the new one', async () => {
  vi.stubGlobal('prompt', () => 'Agreed on phone');
  const asked: string[] = [];
  vi.stubGlobal('confirm', (m: string) => (asked.push(m), true));
  const was = order({ status: 'READY' });
  api.listOnlineOrders.mockImplementation(async (_s: string, open: boolean) => (open ? [was] : []));
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  await mount();
  await tap('Active');
  await tap('Meena');
  // The 30-second refresh asks now and is answered last.
  let late!: () => void;
  const slow = new Promise<void>((r) => (late = r));
  api.listOnlineOrders.mockImplementation(async (_s: string, open: boolean) => {
    await slow;
    return open ? [was] : [];
  });
  await act(async () => void vi.advanceTimersByTime(30000));
  vi.useRealTimers();
  await settle();
  await tap('Change quantities');
  const box = host.querySelector<HTMLInputElement>('.qty-edit')!;
  await act(async () => {
    box.value = '2';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  api.adjustOnlineOrder.mockResolvedValue({ status: 'READY', revision: 4, totalPaise: '22000' });
  api.listOnlineOrders.mockRejectedValue(new Error('no connection'));
  await tap('Save changes');
  await act(async () => late());
  await settle();
  expect(sheet()!.querySelector('header')!.textContent).toContain('₹220.00');
  api.fulfilOnlineOrder.mockResolvedValue({ status: 'DELIVERED' });
  await tap('Hand over');
  expect(asked.at(-1)).toContain('₹220.00');
  expect(api.fulfilOnlineOrder).toHaveBeenCalledWith('o1', 4, [
    { mode: 'cash', amount_paise: 22000 },
  ]);
});

test('an order handed over meanwhile stays open under Done, without any step to press', async () => {
  api.listOnlineOrders.mockImplementation(async (_s: string, open: boolean) =>
    open ? [] : [order({ status: 'DELIVERED' })],
  );
  await mount();
  await tap('Done');
  await tap('Meena');
  expect(sheet()!.textContent).toContain('Handed over');
  expect(sheet()!.querySelectorAll('.bill-actions button')).toHaveLength(0);
  await tap('Close detail');
  expect(sheet()).toBeNull();
});
