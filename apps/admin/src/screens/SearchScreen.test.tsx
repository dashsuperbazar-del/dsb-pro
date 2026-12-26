// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { SearchScreen } from './SearchScreen';
import { shopContext } from '../lib/shopContext';
import { resetItemLookupForTests } from '../lib/itemLookup';

const items = Array.from({ length: 25 }, (_, i) => ({
  id: `i${i}`,
  name: `Tea ${String(i).padStart(2, '0')}`,
  sku: null,
  unit1: 'packet',
  unit2: null,
  unit3: null,
  min_stock: 5,
}));
const api = vi.hoisted(() => ({
  getSession: vi.fn(),
  getCurrentMembership: vi.fn(),
  getDefaultShopId: vi.fn(),
  getShopBusinessDate: vi.fn(),
  onAuthStateChange: vi.fn().mockReturnValue(() => {}),
  findBillsByCode: vi.fn().mockResolvedValue([]),
  getSupplierOutstanding: vi.fn().mockResolvedValue([]),
  listCurrentPrices: vi.fn().mockResolvedValue([]),
  listItemPurchasePrices: vi.fn().mockResolvedValue([]),
  listItemSaleMovements: vi.fn().mockResolvedValue({ sales: [], returns: [], truncated: false }),
  listCustomerBalances: vi.fn().mockResolvedValue([]),
  listCustomers: vi.fn().mockResolvedValue([]),
  listItems: vi.fn(),
  listParties: vi.fn().mockResolvedValue([]),
  listPurchaseHistory: vi.fn().mockResolvedValue([]),
  listRecentSales: vi.fn().mockResolvedValue([]),
  listRetailPrices: vi.fn().mockResolvedValue([]),
  listStock: vi.fn().mockResolvedValue([{ item_id: 'i0', qty_base: 3 }]),
  listStockOf: vi.fn().mockResolvedValue([]),
}));
vi.mock('@dsb-pro/adapters', () => api);
vi.mock('../lib/offlineSync', () => ({
  getSyncedOfflineCatalog: vi.fn().mockResolvedValue(null),
  getOfflineCustomers: vi.fn().mockResolvedValue([]),
  getOfflineRuntimeIdentity: vi.fn(() => null),
  waitForOfflineRuntime: vi.fn().mockResolvedValue(undefined),
  runSyncNow: vi.fn().mockResolvedValue(undefined),
  getDeviceItems: vi.fn().mockResolvedValue(null),
  getDevicePrices: vi.fn().mockResolvedValue([]),
}));
const host = document.createElement('div');
beforeEach(() => {
  resetItemLookupForTests();
  api.listItems.mockResolvedValue(items);
  document.body.append(host);
  vi.spyOn(shopContext, 'get').mockResolvedValue({
    membership: { role: 'owner', tenantId: 't' },
    session: { user: { id: 'u1' } },
    shopId: 's1',
  } as never);
  localStorage.clear();
});
afterEach(() => {
  render(null, host);
  host.remove();
  vi.restoreAllMocks();
});
const flush = () => act(() => new Promise((r) => setTimeout(r, 400)));

test('shows 10 rows, "Show 15 more" is not capped to 10, shows stock and a low-stock chip', async () => {
  await act(async () => render(<SearchScreen />, host));
  await flush();
  const box = host.querySelector('input[type="search"]') as HTMLInputElement;
  await act(async () => {
    box.value = 'tea';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush();
  await flush();
  const group = host.querySelector('section[aria-label="Items"]') as HTMLElement;
  expect(group.querySelectorAll('a.result-row')).toHaveLength(10);
  expect(group.textContent).toContain('3 packet');
  expect(group.textContent).toContain('Low stock');
  const more = [...group.querySelectorAll('button')].find((b) =>
    /^Show 15 more/.test(b.textContent ?? ''),
  )!;
  expect(more).toBeTruthy();
  await act(async () => more.click());
  expect(group.querySelectorAll('a.result-row')).toHaveLength(25);
  expect(group.textContent).not.toContain('type more to narrow');
});

test('the first non-empty group is open; clear empties the box; a recent search is kept', async () => {
  await act(async () => render(<SearchScreen />, host));
  await flush();
  const box = host.querySelector('input[type="search"]') as HTMLInputElement;
  await act(async () => {
    box.value = 'tea 1';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush();
  const toggle = host.querySelector('.home-row-toggle') as HTMLButtonElement;
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  await act(async () => {
    host
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  expect(JSON.parse(localStorage.getItem('dsb-pro:recent-searches:u1')!)).toEqual(['tea 1']);
  await act(async () =>
    (host.querySelector('button[aria-label="Clear search"]') as HTMLButtonElement).click(),
  );
  expect(box.value).toBe('');
  expect(host.querySelector('[aria-label="Recent searches"]')?.textContent).toContain('tea 1');
});

test('tapping an item opens its sheet here, not another page; Back closes it', async () => {
  const before = window.location.pathname;
  await act(async () => render(<SearchScreen />, host));
  await flush();
  const box = host.querySelector('input[type="search"]') as HTMLInputElement;
  await act(async () => {
    box.value = 'tea 07';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush();
  await act(async () => (host.querySelector('a.result-row') as HTMLAnchorElement).click());
  await flush();
  expect(host.querySelector('[role="dialog"]')?.textContent).toContain('Tea 07');
  expect(window.location.pathname).toBe(before);
  await act(async () => {
    history.back();
    await new Promise((r) => setTimeout(r, 50));
  });
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(box.value).toBe('tea 07');
});

test('a saved item list that is not up to date yet says so', async () => {
  const sync = await import('../lib/offlineSync');
  vi.mocked(sync.getOfflineRuntimeIdentity).mockReturnValue({
    tenantId: 't',
    userId: 'u1',
    shopId: 's1',
    deviceId: 'd',
  } as never);
  vi.mocked(sync.getDeviceItems).mockResolvedValue({
    key: 't:u1:s1:d',
    tenantId: 't',
    userId: 'u1',
    shopId: 's1',
    role: 'owner',
    items: [],
    stock: new Map(),
    at: Date.now(),
    fresh: false,
    version: '1',
  } as never);
  api.listItems.mockClear();
  await act(async () => render(<SearchScreen />, host));
  await flush();
  const box = host.querySelector('input[type="search"]') as HTMLInputElement;
  await act(async () => {
    box.value = 'brand new item';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush();
  await flush();
  expect(host.textContent).toContain('No matches.');
  expect(host.querySelector('[data-testid="search-saved-note"]')?.textContent).toContain(
    'saved on this phone',
  );
  expect(api.listItems).not.toHaveBeenCalled(); // no catalog download while the phone holds a full copy
});

test('review, 22 Dec: the phone’s copy shows first, then the server’s own stock and price; a failed check says how old it is', async () => {
  const sync = await import('../lib/offlineSync');
  vi.mocked(sync.getOfflineRuntimeIdentity).mockReturnValue({
    tenantId: 't',
    userId: 'u1',
    shopId: 's1',
    deviceId: 'd',
  } as never);
  const price = (price_paise: number) => ({
    item_id: 'i0',
    shop_id: null,
    kind: 'retail',
    unit_level: 1,
    price_paise,
  });
  vi.mocked(sync.getDevicePrices).mockResolvedValue([price(4000)] as never);
  let copy = 1;
  vi.mocked(sync.getDeviceItems).mockImplementation(
    async () =>
      ({
        key: 't:u1:s1:d',
        items: items.slice(0, 1),
        stock: new Map([['i0', 40]]),
        stockAt: new Map([['i0', copy * 10]]),
        at: Date.now(),
        fresh: true,
        version: String(copy),
        incomplete: false,
      }) as never,
  );
  let answer: (v: unknown) => void = () => undefined;
  api.listStockOf.mockImplementationOnce(() => new Promise((r) => (answer = r)));
  api.listRetailPrices.mockResolvedValue([price(4500)]);
  await act(async () => render(<SearchScreen />, host));
  await flush();
  const box = host.querySelector('input[type="search"]') as HTMLInputElement;
  await act(async () => {
    box.value = 'tea';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush();
  expect(host.textContent).toContain('40 packet');
  await flush();
  // A weak line: after 3 seconds without an answer the figure is marked as the saved copy.
  expect(host.querySelector('[data-testid="search-saved-note"]')).toBeNull();
  await act(async () => void (await new Promise((r) => setTimeout(r, 3100))));
  expect(host.querySelector('[data-testid="search-saved-note"]')).not.toBeNull();
  await act(async () => answer([{ item_id: 'i0', qty_base: 12, updated_at: 15 }]));
  await flush();
  expect(host.textContent).toContain('12 packet');
  expect(host.textContent).toContain('₹45.00');
  expect(host.querySelector('[data-testid="search-saved-note"]')).toBeNull();
  // A sync brings a newer row with the same number as before, and the next check fails: the phone's figure, with its age.
  api.listStockOf.mockRejectedValue(new Error('offline'));
  copy = 2; // rows arrived in a sync
  await act(async () => {
    window.dispatchEvent(new CustomEvent('dsb-sync-state'));
  });
  await flush();
  await flush();
  expect(host.textContent).toContain('40 packet');
  expect(host.querySelector('[data-testid="search-saved-note"]')).not.toBeNull();
  vi.mocked(sync.getDeviceItems).mockResolvedValue(null);
  vi.mocked(sync.getOfflineRuntimeIdentity).mockReturnValue(null as never);
}, 15000);
test('review, 22 Dec: a new phone never says "No matches" while the items are still arriving', async () => {
  resetItemLookupForTests();
  let arrive: (v: unknown) => void = () => undefined;
  api.listItems.mockReturnValueOnce(new Promise((r) => (arrive = r)));
  await act(async () => render(<SearchScreen />, host));
  await flush();
  const box = host.querySelector('input[type="search"]') as HTMLInputElement;
  await act(async () => {
    box.value = 'tea';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush(); // stock has answered, items have not
  expect(host.textContent).not.toContain('No matches');
  await act(async () => arrive(items));
  await flush();
  expect(host.textContent).toContain('Tea 00');
});

test('22 Dec: a sale price the phone does not hold says so, at once without signal and after 3 seconds on a weak line', async () => {
  vi.mocked((await import('../lib/offlineSync')).getDevicePrices).mockResolvedValue([]);
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  let answer: (v: unknown) => void = () => undefined;
  api.listCurrentPrices.mockImplementation(() => new Promise((r) => (answer = r)));
  const openTea = async () => {
    await act(async () => render(<SearchScreen />, host));
    await flush();
    const box = host.querySelector('input[type="search"]') as HTMLInputElement;
    await act(async () => {
      box.value = 'tea 07';
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    await act(async () => (host.querySelector('a.result-row') as HTMLAnchorElement).click());
    await flush();
    return () => host.querySelector('[aria-label="Sale prices"]')?.textContent;
  };
  let prices = await openTea();
  expect(prices()).toContain('Unavailable. Check the connection.');
  render(null, host);

  online.mockReturnValue(true);
  prices = await openTea();
  expect(prices()).toContain('Loading…');
  await act(async () => void (await new Promise((r) => setTimeout(r, 3000))));
  expect(prices()).toContain('Unavailable. Check the connection.');
  // The answer still counts when it comes.
  await act(async () =>
    answer([{ item_id: 'i7', shop_id: null, kind: 'retail', unit_level: 1, price_paise: 4500 }]),
  );
  await flush();
  expect(prices()).toContain('₹45.00');
  api.listCurrentPrices.mockResolvedValue([]);
}, 15000);

test('review, 22 Dec: until the sync behind a new item ends, its stock and price stay blank and confirmed figures stay', async () => {
  const sync = await import('../lib/offlineSync');
  vi.mocked(sync.getOfflineRuntimeIdentity).mockReturnValue({
    tenantId: 't',
    userId: 'u1',
    shopId: 's1',
    deviceId: 'd',
  } as never);
  const price = (item_id: string, price_paise: number) => ({
    item_id,
    shop_id: null,
    kind: 'retail',
    unit_level: 1,
    price_paise,
  });
  const copy = (
    n: number,
    stock: Array<[string, number]>,
    incomplete: boolean,
    pricesVersion = '1',
  ) =>
    vi.mocked(sync.getDeviceItems).mockResolvedValue({
      key: 't:u1:s1:d',
      items: items.slice(0, n),
      stock: new Map(stock),
      stockAt: new Map(stock.map(([id]) => [id, 10])),
      at: Date.now(),
      fresh: true,
      incomplete,
      version: `${n}/${stock.length}`,
      pricesVersion,
    } as never);
  const row = (name: string) =>
    [...host.querySelectorAll('a.result-row')].find((a) => a.textContent?.includes(name))
      ?.textContent ?? '';
  const synced = () =>
    act(async () => void window.dispatchEvent(new CustomEvent('dsb-sync-state')));

  copy(1, [['i0', 40]], false);
  vi.mocked(sync.getDevicePrices).mockResolvedValue([price('i0', 4000)] as never);
  api.listStockOf.mockResolvedValue([{ item_id: 'i0', qty_base: 38, updated_at: 20 }]);
  api.listRetailPrices.mockResolvedValue([price('i0', 4500)]);
  await act(async () => render(<SearchScreen />, host));
  await flush();
  const box = host.querySelector('input[type="search"]') as HTMLInputElement;
  await act(async () => {
    box.value = 'tea';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush();
  await flush();
  expect(row('Tea 00')).toContain('38 packet');
  expect(row('Tea 00')).toContain('₹45.00');

  // A second item lands; its stock and price are still on their way, and the server does not answer yet.
  api.listStockOf.mockImplementation(() => new Promise(() => undefined));
  api.listRetailPrices.mockImplementation(() => new Promise(() => undefined));
  copy(2, [['i0', 40]], true);
  await synced();
  await flush();
  await flush();
  expect(row('Tea 01')).not.toBe('');
  expect(row('Tea 01')).not.toMatch(/in stock|No price set|Low stock/);
  expect(row('Tea 00')).toContain('38 packet');
  expect(row('Tea 00')).toContain('₹45.00');

  // The sync ends: a never-stocked item brings no stock row, so only the flag changed. Zero is now true.
  copy(2, [['i0', 40]], false);
  vi.mocked(sync.getDevicePrices).mockResolvedValue([
    price('i0', 4500),
    price('i1', 5000),
  ] as never);
  await synced();
  await flush();
  await flush();
  expect(row('Tea 01')).toContain('0 packet');
  expect(row('Tea 01')).toContain('₹50.00');

  // Another phone changes only a price: an open search shows it too, not the old one.
  copy(2, [['i0', 40]], false, '2');
  vi.mocked(sync.getDevicePrices).mockResolvedValue([
    price('i0', 4500),
    price('i1', 5500),
  ] as never);
  await synced();
  await flush();
  await flush();
  expect(row('Tea 01')).toContain('₹55.00');
  vi.mocked(sync.getDeviceItems).mockResolvedValue(null);
  vi.mocked(sync.getDevicePrices).mockResolvedValue([]);
  vi.mocked(sync.getOfflineRuntimeIdentity).mockReturnValue(null as never);
}, 15000);

test('23 Dec: stock the server confirmed stays when a later check fails; only a newer row on this phone replaces it, and a late answer still counts', async () => {
  const sync = await import('../lib/offlineSync');
  vi.mocked(sync.getOfflineRuntimeIdentity).mockReturnValue({
    tenantId: 't',
    userId: 'u1',
    shopId: 's1',
    deviceId: 'd',
  } as never);
  const copy = (stock: Array<[string, number, number]>, version: string, pricesVersion: string) =>
    vi.mocked(sync.getDeviceItems).mockResolvedValue({
      key: 't:u1:s1:d',
      items: items.slice(0, 2),
      stock: new Map(stock.map(([id, qty]) => [id, qty])),
      stockAt: new Map(stock.map(([id, , at]) => [id, at])),
      at: Date.now(),
      fresh: true,
      incomplete: false,
      version,
      pricesVersion,
    } as never);
  const row = () =>
    [...host.querySelectorAll('a.result-row')].find((a) => a.textContent?.includes('Tea 00'))
      ?.textContent ?? '';
  const synced = async () => {
    await act(async () => void window.dispatchEvent(new CustomEvent('dsb-sync-state')));
    await flush();
    await flush();
  };
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  try {
    // This phone's copy is from before the purchase that brought 40 in.
    copy([], '1', '1');
    api.listStockOf.mockResolvedValue([{ item_id: 'i0', qty_base: 40, updated_at: 20 }]);
    await act(async () => render(<SearchScreen />, host));
    await flush();
    const box = host.querySelector('input[type="search"]') as HTMLInputElement;
    await act(async () => {
      box.value = 'tea 00';
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await flush();
    await flush();
    expect(row()).toContain('40 packet');

    // The signal drops when only the prices of a running sync have landed: 40 was confirmed, 0 never was.
    online.mockReturnValue(false);
    api.listStockOf.mockRejectedValue(new Error('offline'));
    copy([], '1', '2');
    await synced();
    expect(row()).toContain('40 packet');
    expect(host.querySelector('[data-testid="search-saved-note"]')).not.toBeNull();
    await act(async () => (host.querySelector('a.result-row') as HTMLAnchorElement).click());
    await flush();
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain('Stock 40 packet');

    // Another item's stock row lands: this item's is still the old one.
    copy([['i1', 7, 15]], '2', '2');
    await synced();
    expect(row()).toContain('40 packet');

    // Its own row lands, but from before the purchase: older than what the server said.
    copy([['i0', 0, 10]], '3', '2');
    await synced();
    expect(row()).toContain('40 packet');

    // A newer row lands: that one is right.
    copy([['i0', 35, 30]], '4', '2');
    await synced();
    expect(row()).toContain('35 packet');

    // Back online. The answer comes only after another sync step, whose own check then fails: it still counts.
    online.mockReturnValue(true);
    let answer: (v: unknown) => void = () => undefined;
    api.listStockOf.mockImplementationOnce(() => new Promise((r) => (answer = r)));
    copy([['i0', 35, 30]], '5', '2');
    await synced();
    copy([['i0', 35, 30]], '6', '2');
    await synced();
    await act(async () => answer([{ item_id: 'i0', qty_base: 33, updated_at: 40 }]));
    await flush();
    expect(row()).toContain('33 packet');
  } finally {
    api.listStockOf.mockResolvedValue([]);
    vi.mocked(sync.getDeviceItems).mockResolvedValue(null);
    vi.mocked(sync.getOfflineRuntimeIdentity).mockReturnValue(null as never);
  }
}, 15000);

test('the box is named by its own words only; × is outside its name', async () => {
  await act(async () => render(<SearchScreen />, host));
  const box = host.querySelector<HTMLInputElement>('.search-box input')!;
  expect(box.getAttribute('aria-label')).toMatch(/^Search items, customers.*invoices$/);
  expect(box.closest('label')).toBeNull();
});
