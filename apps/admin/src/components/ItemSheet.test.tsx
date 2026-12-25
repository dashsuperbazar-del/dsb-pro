// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, test, vi } from 'vitest';

const api = vi.hoisted(() => ({
  listItemPurchasePrices: vi.fn(),
  listCartonStock: vi.fn().mockResolvedValue(new Map()),
  setCartonStock: vi.fn(),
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

test('stock in two carton sizes is shown per size, and the split can be corrected (0108)', async () => {
  const sizes = (a: number, b: number) =>
    new Map([
      [
        'i',
        [
          { pack: 5, pieces: a, newest: false },
          { pack: 6, pieces: b, newest: true },
        ],
      ],
    ]);
  api.listCartonStock.mockResolvedValue(sizes(48, 12));
  // The last bag held 6: its cost is not the cost of a bag of 5.
  api.listItemPurchasePrices.mockResolvedValueOnce([
    {
      ...bought,
      qty: 2,
      baseQty: 12,
      unitPricePaise: 60000,
      lineTotalPaise: 120000,
      costPaise: 60000,
    },
  ]);
  await show();
  const row = (pack: number) =>
    host.querySelector(`[data-testid="cartons-${pack}"]`)!.textContent!.replace(/\u00a0/g, ' ');
  await vi.waitFor(() => expect(row(5)).toBe('9 Bag of 5 + 3 Pkt · use first'));
  expect(row(6)).toBe('2 Bag of 6');
  expect(host.querySelector('[data-testid="item-stock"]')!.textContent).toBe('60\u00a0Pkt');
  const text = host.textContent!;
  expect(text).toContain('per Bag of 6 Pkt');
  expect(text).toContain('₹500.00 per Bag of 5 Pkt');
  expect(text).toContain('₹100.00 per Pkt');

  const press = (name: string) =>
    act(async () => {
      [...host.querySelectorAll('button')].find((b) => b.textContent === name)!.click();
      await new Promise((r) => setTimeout(r, 10));
    });
  const type = (name: string, value: string) =>
    act(async () => {
      const el = host.querySelector<HTMLInputElement>(`[aria-label="${name}"]`)!;
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  await press('Correct cartons');
  await type('Full Bag of 6', '20');
  expect(host.querySelector('[role="alert"]')!.textContent).toContain('but the stock is 60');
  await type('Full Bag of 5', '6');
  await type('Full Bag of 6', '4');
  // 6 loose packets are one more bag of 5: said before it is saved, as that is how the item will show.
  expect(host.querySelector('[data-testid="carton-loose"]')!.textContent).toBe(
    'Loose: 6 Pkt. Will show as 7 Bag of 5 + 1 Pkt · 4 Bag of 6',
  );
  // No clear answer: the same count goes again under the same id.
  api.setCartonStock.mockResolvedValueOnce({ kind: 'unknown', message: 'timeout' });
  await press('Save cartons');
  expect(host.querySelector('[role="alert"]')!.textContent).toContain('Not confirmed yet');
  api.setCartonStock.mockResolvedValueOnce({ kind: 'committed', value: 'x' });
  api.listCartonStock.mockResolvedValue(sizes(36, 24));
  await press('Save cartons');
  const [first, second] = api.setCartonStock.mock.calls;
  expect(first!.slice(0, 3)).toEqual([
    's',
    'i',
    [
      { pack: 5, pieces: 36 },
      { pack: 6, pieces: 24 },
    ],
  ]);
  expect(second![3]).toBe(first![3]);
  await vi.waitFor(() => expect(row(6)).toBe('4 Bag of 6'));
});
test('a cashier sees the sizes but cannot correct them', async () => {
  api.listCartonStock.mockResolvedValue(new Map([['i', [{ pack: 6, pieces: 60, newest: true }]]]));
  await show({ role: 'cashier' });
  await vi.waitFor(() => expect(host.textContent).toContain('Bag of 6'));
  expect(host.textContent).not.toContain('Correct cartons');
});

// 0110: a member of a billing group has a split stock; the group itself has none of its own.
const group = { ...(item as object), id: 'g', name: 'Atta bags', is_group: true } as never;
const member = { ...(item as object), group_id: 'g' } as never;
test('an item of a group: its stock is a guess and says where to count it', async () => {
  await show({ item: member, items: [member, group], onGroupChanged: vi.fn() });
  const text = host.textContent!.replace(/\u00a0/g, ' ');
  expect(text).toContain('Billed as Atta bags');
  expect(text).toContain('about 12 Bag');
  expect(host.querySelector('a[href*="stock-manager"]')).toBeTruthy();
});
test('the group itself: its items and their stock, no cost and no purchases', async () => {
  await show({ item: group, items: [member, group], onGroupChanged: vi.fn() });
  expect(host.textContent).toContain('Atta 10kg');
  expect(host.textContent).not.toContain('Gupta Traders');
  expect(api.listItemPurchasePrices).not.toHaveBeenCalled();
});
