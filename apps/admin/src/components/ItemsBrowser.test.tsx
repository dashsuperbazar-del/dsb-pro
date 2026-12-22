// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, test, vi } from 'vitest';

const api = vi.hoisted(() => ({
  listRetailPrices: vi.fn(),
  listLastPurchases: vi.fn(),
}));
vi.mock('@dsb-pro/adapters', () => api);
import { ItemsBrowser } from './ItemsBrowser';

const items = Array.from({ length: 95 }, (_, n) => ({
  id: `i${n}`,
  name: `Item ${String(n).padStart(2, '0')}`,
  sku: null,
  unit1: 'Bag',
  unit2: 'Pkt',
  unit3: null,
  conv1: 5,
  conv2: null,
  tax_rate_bp: 0,
  min_stock: n < 3 ? 10 : 0,
})) as never[];
const host = document.createElement('div');
const settle = () => act(() => new Promise((r) => setTimeout(r, 260)));
const show = async (o: Record<string, unknown> = {}) => {
  const onOpen = vi.fn();
  await act(async () =>
    render(
      <ItemsBrowser
        items={items}
        stock={new Map([['i0', 60]])}
        shopId="s"
        canSeeCosts
        onOpen={onOpen}
        addForm={null}
        {...o}
      />,
      host,
    ),
  );
  return onOpen;
};
const type = (v: string) =>
  act(async () => {
    const box = host.querySelector<HTMLInputElement>('input[aria-label="Find stock item"]')!;
    box.value = v;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
const rows = () => [...host.querySelectorAll<HTMLButtonElement>('.item-row')];
api.listRetailPrices.mockResolvedValue([
  { item_id: 'i0', kind: 'retail', unit_level: 2, shop_id: null, price_paise: 48000 },
]);
api.listLastPurchases.mockResolvedValue(
  new Map([
    [
      'i0',
      { businessDate: '2026-12-18', partyName: 'Gupta', unitLevel: 1, unitPricePaise: 230000 },
    ],
  ]),
);
afterEach(() => {
  act(() => render(null, host));
  vi.clearAllMocks();
});

test('a row shows price, both costs, supplier and stock; a tap opens that item', async () => {
  const onOpen = await show();
  await settle();
  const text = rows()[0]!.textContent!;
  for (const part of ['Item 00', 'Bag → Pkt (5)', '₹480.00 / Pkt', '₹2,300.00', '₹460.00', 'Gupta'])
    expect(text).toContain(part);
  expect(text).toContain('12 Bag');
  expect(text).toContain('60 Pkt');
  await act(async () => rows()[0]!.click());
  expect(onOpen).toHaveBeenCalledWith('i0');
});
test('only the shown rows are drawn and asked for, once, after typing stops', async () => {
  await show();
  expect(rows()).toHaveLength(40);
  await type('item 9');
  await type('item 91');
  await settle();
  expect(rows()).toHaveLength(1);
  expect(api.listRetailPrices.mock.calls).toEqual([[['i91']]]);
  await type('');
  await settle();
  expect(api.listRetailPrices.mock.calls[1]![0]).toHaveLength(40);
  await act(async () =>
    [...host.querySelectorAll('button')].find((b) => /^Show more/.test(b.textContent!))!.click(),
  );
  expect(rows()).toHaveLength(80);
});
test('low stock has its own tab and banner; unknown stock is never called low or zero', async () => {
  await show();
  expect(host.querySelector('.low-banner')?.textContent).toContain('Low Stock (2 items)');
  await act(async () =>
    [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
      .find((t) => t.textContent === 'Low Stock')!
      .click(),
  );
  expect(rows()).toHaveLength(2);
  await act(async () => render(null, host));
  await show({ stock: null });
  expect(host.querySelector('.low-banner')).toBeNull();
  expect(rows()[1]!.querySelector('.item-qty')!.textContent).toBe('…');
});
test('a cashier never triggers a cost read', async () => {
  await show({ canSeeCosts: false });
  await settle();
  expect(api.listLastPurchases).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain('cost');
});

test('review, 22 Dec: a price changed in the sheet shows on its row at once', async () => {
  await show();
  await settle();
  api.listRetailPrices.mockResolvedValueOnce([
    { item_id: 'i0', kind: 'retail', unit_level: 2, shop_id: null, price_paise: 50000 },
  ]);
  await show({ priceChanged: { id: 'i0', n: 1 } });
  await settle();
  expect(api.listRetailPrices).toHaveBeenLastCalledWith(['i0']); // only that item is read again
  expect(rows()[0]!.textContent).toContain('₹500.00 / Pkt');
});
