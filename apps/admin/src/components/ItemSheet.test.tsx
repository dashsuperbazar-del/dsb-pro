// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, test, vi } from 'vitest';

const api = vi.hoisted(() => ({
  listItemPurchasePrices: vi.fn(),
  listParties: vi.fn().mockResolvedValue([{ id: 'p', name: 'Gupta Traders' }]),
  listItemSaleMovements: vi.fn().mockResolvedValue({ sales: [], returns: [], truncated: false }),
}));
vi.mock('@dsb-pro/adapters', async (orig) => ({
  ...(await orig<typeof import('@dsb-pro/adapters')>()),
  ...api,
}));
vi.mock('./StockTimeline', () => ({ StockTimeline: () => null }));
vi.mock('./DemandChart', () => ({ DemandChart: () => null }));
import { ItemSheet } from './ItemSheet';

const item = {
  id: 'i',
  name: 'Atta 10kg',
  sku: null,
  unit1: 'Bag',
  unit2: 'Pkt',
  unit3: null,
  conv1: 5,
  conv2: null,
  tax_rate_bp: 0,
  min_stock: 0,
  image_path: null,
} as never;
const price = (kind: string, unit_level: number, price_paise: number) => ({
  kind,
  unit_level,
  price_paise,
  shop_id: null,
});
const bought = {
  billId: 'b',
  partyId: 'p',
  businessDate: '2026-12-18',
  createdAt: '2026-12-18T10:00:00Z',
  lineNo: 1,
  unitLevel: 1,
  unitName: 'Bag',
  qty: 3,
  baseQty: 15,
  unitPricePaise: 230000,
  lineTotalPaise: 690000,
  costPaise: 230000,
};
api.listItemPurchasePrices.mockResolvedValue([bought]);
const host = document.createElement('div');
const show = (o: Record<string, unknown> = {}) =>
  act(async () => {
    render(
      <ItemSheet
        item={item}
        stock={60}
        shopId="s"
        role="owner"
        today="2026-12-22"
        prices={{ rows: [price('retail', 2, 48000), price('mrp', 2, 50000)] as never, state: 'ok' }}
        onClose={() => undefined}
        {...o}
      />,
      host,
    );
    await new Promise((r) => setTimeout(r, 20));
  });
afterEach(async () => {
  await act(async () => {
    render(null, host);
    await new Promise((r) => setTimeout(r, 40));
  });
  vi.clearAllMocks();
});

test('stock, sale price, cost, margin and supplier are on one page', async () => {
  await show();
  await vi.waitFor(() => expect(host.textContent).toContain('Gupta Traders'));
  const text = host.textContent!.replace(/\u00a0/g, ' ');
  for (const part of ['12 Bag', '₹480.00', 'MRP ₹500.00', '₹2,300.00', '₹460.00 per Pkt'])
    expect(text).toContain(part);
  expect(text).toContain('Profit ₹20.00 (4.2%)');
  expect(text).toContain('Edit item');
  expect(text).not.toContain('Bill rate');
  // One purchase: its own line says it, no "last price" or range above it.
  expect(text).not.toContain('range');
});
test('GST typed on the bill line counts in the cost and the profit, and a loss is said in words', async () => {
  // 3 Bag × ₹2,300 + 5% = ₹7,245: ₹2,415 a Bag, ₹483 a Pkt.
  api.listItemPurchasePrices.mockResolvedValueOnce([
    { ...bought, lineTotalPaise: 724500, costPaise: 241500 },
  ]);
  await show({
    prices: {
      rows: [price('retail', 2, 48000), price('wholesale', 2, 48300)] as never,
      state: 'ok',
    },
  });
  await vi.waitFor(() => expect(host.textContent).toContain('Loss ₹3.00 (0.6%)'));
  expect(host.querySelector('[data-testid="item-rate"]')!.textContent).toBe('₹2,415.00');
  expect(host.textContent).toContain('Bill rate ₹2,300.00, with its GST and discount');
  expect(host.querySelector('.item-wholesale')!.textContent).toContain('No profit');
});
test('no profit is shown while the cost or the price is not known', async () => {
  api.listItemPurchasePrices.mockRejectedValueOnce(new Error('no connection'));
  await show();
  await vi.waitFor(() =>
    expect(host.querySelector('[data-testid="item-rate"]')!.textContent).toBe('—'),
  );
  expect(host.textContent).toContain('₹480.00');
  expect(host.textContent).not.toMatch(/Profit ₹|Loss ₹|No profit/);
});
test('no stock and low stock are marked', async () => {
  await show({ stock: 0 });
  expect(host.querySelector('.item-stock-low')).not.toBeNull();
  await show({ stock: null });
  expect(host.querySelector('.item-stock-low')).toBeNull();
});
test('a cashier sees stock and sale prices, no cost, no margin and no edit buttons', async () => {
  await show({ role: 'cashier' });
  const text = host.textContent!;
  expect(text).toContain('₹480.00');
  expect(api.listItemPurchasePrices).not.toHaveBeenCalled();
  for (const part of [
    '₹2,300.00',
    'Profit',
    'Last cost',
    'Gupta',
    'Edit item',
    'Adjust stock',
    'Change prices',
  ])
    expect(text).not.toContain(part);
});
test('prices that did not load are said to be missing, never shown as “not set”', async () => {
  await show({ prices: { rows: [], state: 'failed' } });
  expect(host.textContent).not.toContain('not set');
  await show({ prices: { rows: [], state: 'loading' } });
  expect(host.textContent).not.toContain('not set');
});
test('edit forms start folded and open on the button', async () => {
  await show({ edit: <p id="forms">forms</p> });
  expect(host.querySelector<HTMLElement>('.item-edit')!.hidden).toBe(true);
  await act(async () =>
    [...host.querySelectorAll('button')].find((b) => /Edit item/.test(b.textContent!))!.click(),
  );
  expect(host.querySelector<HTMLElement>('.item-edit')!.hidden).toBe(false);
});
