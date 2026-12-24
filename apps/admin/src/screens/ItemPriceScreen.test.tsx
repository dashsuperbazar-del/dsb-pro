// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';

const api = vi.hoisted(() => ({
  addItemBarcode: vi.fn(),
  createItem: vi.fn(),
  getItemDemand: vi.fn().mockResolvedValue([]),
  getItemImage: vi.fn(),
  getShopBusinessDate: vi.fn().mockResolvedValue('2026-12-24'),
  listCurrentPrices: vi.fn(),
  listItemBarcodes: vi.fn().mockResolvedValue([]),
  listItemPriceHistory: vi.fn().mockResolvedValue([]),
  listItemPurchasePrices: vi.fn(),
  listItems: vi.fn(),
  listParties: vi.fn().mockResolvedValue([]),
  replaceItemImage: vi.fn(),
  setItemPrice: vi.fn(),
}));
vi.mock('@dsb-pro/adapters', async (original) => ({
  ...(await original<typeof import('@dsb-pro/adapters')>()),
  ...api,
}));
vi.mock('../lib/offlineSync', async (original) => ({
  ...(await original<typeof import('../lib/offlineSync')>()),
  waitForOfflineRuntime: vi.fn().mockResolvedValue(undefined),
  getOfflineRuntimeIdentity: () => ({ role: 'owner', shopId: 'shop', tenantId: 't' }),
}));
vi.mock('../components/DemandChart', () => ({ DemandChart: () => null }));
vi.mock('../components/PriceHistory', () => ({ PriceHistory: () => null }));

const host = document.createElement('div');
beforeEach(() => {
  document.body.append(host);
  window.history.replaceState(null, '', '/item-price?id=i');
  api.listItems.mockResolvedValue([
    { id: 'i', name: 'Papad', unit1: 'Pkt', unit2: null, unit3: null, conv1: null, conv2: null },
  ]);
  api.listCurrentPrices.mockResolvedValue([
    {
      item_id: 'i',
      kind: 'retail',
      unit_level: 1,
      price_paise: 12000,
      effective_from: '2026-11-01T00:00:00Z',
    },
  ]);
});
afterEach(async () => {
  await act(async () => render(null, host));
  host.remove();
});
/** One purchase of 10 Pkt: bill date, when it was typed, the rate typed and the line total. */
const buy = (
  billId: string,
  businessDate: string,
  typed: string,
  rate: number,
  total = rate * 10,
) => ({
  billId,
  lineNo: 1,
  createdAt: `${typed}T10:00:00Z`,
  businessDate,
  partyId: null,
  unitName: 'Pkt',
  unitLevel: 1,
  qty: 10,
  baseQty: 10,
  unitPricePaise: rate,
  lineTotalPaise: total,
  costPaise: total / 10,
});
async function open(buys: ReturnType<typeof buy>[]) {
  api.listItemPurchasePrices.mockResolvedValue(buys);
  const { ItemPriceScreen } = await import('./ItemPriceScreen');
  await act(async () => render(<ItemPriceScreen />, host));
  await vi.waitFor(() => expect(host.textContent).toContain('Retail ₹120.00'));
  return host.textContent!;
}

test('an old bill typed late never counts as the newest cost, nor offers a price below it', async () => {
  const text = await open([
    buy('late', '2026-12-01', '2026-12-20', 8000),
    buy('new', '2026-12-10', '2026-12-10', 10000),
  ]);
  expect(text).toContain('Cost ₹80.00 → ₹100.00 on 2026-12-10');
  expect(text).toContain('Use ₹150.00');
  expect(text).not.toContain('Use ₹96.00');
});
test('the cost change counts the GST typed on the line and leaves free pieces out', async () => {
  const text = await open([
    buy('free', '2026-12-12', '2026-12-12', 0),
    buy('gst', '2026-12-10', '2026-12-10', 10000, 105000), // ₹100 + 5% = ₹105 each
    buy('old', '2026-12-01', '2026-12-01', 10000),
  ]);
  expect(text).toContain('Cost ₹100.00 → ₹105.00 on 2026-12-10');
  expect(text).toContain('Use ₹126.00');
});
