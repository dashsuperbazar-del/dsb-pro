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
api.listItemPurchasePrices.mockResolvedValue([
  {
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
  },
]);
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
  const text = host.textContent!;
  for (const part of ['12 Bag', '₹480.00', 'MRP ₹500.00', '₹2,300.00', '₹460.00', '4.2%'])
    expect(text).toContain(part);
  expect(text).toContain('Edit item');
});
test('a cashier sees stock and sale prices, no cost, no margin and no edit buttons', async () => {
  await show({ role: 'cashier' });
  const text = host.textContent!;
  expect(text).toContain('₹480.00');
  expect(api.listItemPurchasePrices).not.toHaveBeenCalled();
  for (const part of ['₹2,300.00', 'margin', 'Gupta', 'Edit item', 'Adjust stock', 'Change prices'])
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
