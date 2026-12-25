// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';

// A shop change on the running loop: one shop for the whole cycle, and every table pulled from the
// beginning so rows scoped to the new shop are not skipped by the old shop's cursors.
const h = vi.hoisted(() => ({
  pulls: [] as Array<{ table: string; shopId: string }>,
  meta: [] as Array<[string, unknown]>,
  disk: new Map<string, unknown>(),
  wake: (() => undefined) as () => void,
  newItems: [] as unknown[],
  prices: (async () => []) as () => Promise<unknown[]>,
  slow: null as Promise<void> | null, // every table but the items waits for this
  ahead: 0 as number | null, // how far the server's clock is ahead of this device's; null: no internet
}));
const fakeDb = { outbox: { orderBy: () => ({ toArray: async () => [] }) } };
vi.mock('@dsb-pro/sync', async (orig) => ({
  ...(await orig<typeof import('@dsb-pro/sync')>()),
  openSyncDb: async () => fakeDb,
  restrictCachedCostPrices: async () => undefined,
  recoverInterruptedOutbox: async () => 0,
  recoverInterruptedAttempts: async () => 0,
  getSyncCursors: async () => ({}),
  applySyncPull: async () => undefined,
  cacheReturnSources: async () => undefined,
  setMeta: async (_db: unknown, key: string, value: unknown) => {
    h.meta.push([key, value]);
    h.disk.set(key, value);
  },
  getMeta: async (_db: unknown, key: string) => h.disk.get(key),
  getCachedItems: async () => [],
  readCartonPrices: async (_db: unknown, shop: string) => h.disk.get(`cartonPrices:${shop}`) ?? [],
  saveCartonPrices: async (_db: unknown, shop: string, rows: unknown) => {
    h.disk.set(`cartonPrices:${shop}`, rows);
  },
  queueOfflinePurchase: async () => ({}),
  queueOfflineItem: async () => ({}),
  queueOfflineBillChange: async () => ({}),
  queueOfflineSupplierPayment: async () => ({}),
  renameRefusedItem: async () => ({ held: [] }),
  useExistingItemForRefused: async () => ({ kind: 'done', requeued: ['bill'] }),
}));
vi.mock('@dsb-pro/adapters', async (orig) => ({
  ...(await orig<typeof import('@dsb-pro/adapters')>()),
  getOrCreateDeviceId: () => 'dev-1',
  getDefaultShopId: async () => 'shop-default',
  subscribeSyncWakeup: (wake: () => void) => {
    h.wake = wake;
    return () => undefined;
  },
  ensureFreshSession: async () => ({ user: { id: 'u1' } }),
  pullSyncTable: async (a: { table: string; shopId: string }) => {
    h.pulls.push({ table: a.table, shopId: a.shopId });
    if (a.table !== 'items') await h.slow;
    const items = a.table === 'items' ? h.newItems.splice(0) : [];
    if (h.ahead === null) throw new Error('no internet');
    const serverNowMs = Date.now() + h.ahead;
    return { serverNowMs, items, barcodes: [], prices: [], customers: [], stock: [] };
  },
  pullReturnSources: async () => [],
  listCartonPrices: () => h.prices(),
  setCartonPrice: async () => 'price',
  ackSync: async () => undefined,
}));

import {
  cartonPricesNow,
  cartonPricesOf,
  saveCartonPrice,
  getSyncedOfflineCatalog,
  queueBillChangeOffline,
  queueItemOffline,
  queuePurchaseOffline,
  queueSupplierPaymentOffline,
  renameAndCreateItem,
  runSyncNow,
  serverTime,
  startOfflineSync,
  stopOfflineSync,
  useExistingItem,
} from './offlineSync';

const resets = () =>
  h.meta
    .map(([k]) => k)
    .filter((k) => k.startsWith('cursor:'))
    .sort();
const membership = (shop: string) => ({ tenantId: 't', role: 'owner' as const, shopIds: [shop] });
beforeEach(() => {
  stopOfflineSync();
  h.pulls.length = 0;
  h.meta.length = 0;
  h.disk.clear();
  h.ahead = 0;
});

test('a shop change pulls with the new shop and resets every table cursor once', async () => {
  await startOfflineSync({ userId: 'u1', membership: membership('shop-a') });
  expect(new Set(h.pulls.map((p) => p.shopId))).toEqual(new Set(['shop-a']));
  expect(resets()).toEqual([]); // first cycle: nothing to reset
  h.pulls.length = 0;
  await startOfflineSync({ userId: 'u1', membership: membership('shop-b') });
  await runSyncNow();
  expect(h.pulls.length).toBeGreaterThan(0);
  expect(new Set(h.pulls.map((p) => p.shopId))).toEqual(new Set(['shop-b']));
  expect(resets()).toEqual(
    ['items', 'barcodes', 'prices', 'customers', 'stock'].map((t) => `cursor:${t}`).sort(),
  );
  // a later cycle for the same shop does not reset again
  h.meta.length = 0;
  await runSyncNow();
  expect(resets()).toEqual([]);
});

test('a phone whose clock is set wrong sends the time the server had', async () => {
  expect(serverTime(5_000)).toBe(5_000); // nothing known yet
  h.ahead = 7 * 60_000;
  await startOfflineSync({ userId: 'u1', membership: membership('shop-a') });
  expect(Math.abs(serverTime(5_000) - 425_000)).toBeLessThan(2_000);
  h.ahead = 20_000; // the network's seconds are left alone
  await runSyncNow();
  expect(serverTime(5_000)).toBe(5_000);
  stopOfflineSync();
  h.disk.set('clockOffsetMs', -600_000); // kept on the device for a start without internet
  h.ahead = null;
  await startOfflineSync({ userId: 'u1', membership: membership('shop-a') });
  expect(serverTime(1_000_000)).toBe(400_000);
});

test('moved to another shop while the app was closed: every table starts again there', async () => {
  await startOfflineSync({ userId: 'u1', membership: membership('shop-a') });
  stopOfflineSync(); // the app is closed; the device keeps shop-a's cursors
  h.meta.length = 0;
  await startOfflineSync({ userId: 'u1', membership: membership('shop-a') });
  expect(resets()).toEqual([]);
  stopOfflineSync();
  await startOfflineSync({ userId: 'u1', membership: membership('shop-b') });
  expect(resets()).toHaveLength(5);
});

test('audit, 22 Dec: a change on the server is pulled once the server’s one-second cut-off is over, never before', async () => {
  await startOfflineSync({ userId: 'u1', membership: membership('shop-a') });
  h.pulls.length = 0;
  vi.useFakeTimers();
  try {
    h.wake();
    h.wake(); // more rows of the same bill
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.pulls).toHaveLength(0); // now it would miss the row that woke it
    await vi.advanceTimersByTimeAsync(250);
    expect(h.pulls.filter((p) => p.table === 'items')).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1250);
    expect(h.pulls.filter((p) => p.table === 'items')).toHaveLength(2); // for the later rows
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.pulls.filter((p) => p.table === 'items')).toHaveLength(2);
    h.wake();
    stopOfflineSync();
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.pulls.filter((p) => p.table === 'items')).toHaveLength(2); // signed out: nothing runs
  } finally {
    vi.useRealTimers();
  }
});
test('audit, 22 Dec: a cycle begun within that second of our own write is not taken as complete', async () => {
  await startOfflineSync({ userId: 'u1', membership: membership('shop-a') });
  const now = Date.now();
  expect(await getSyncedOfflineCatalog({ notBefore: now - 500 })).toBeNull();
  expect(await getSyncedOfflineCatalog({ notBefore: now - 5000 })).not.toBeNull();
});

test('22 Dec: new items on the phone are announced at once, not after the slower tables behind them', async () => {
  await startOfflineSync({ userId: 'u1', membership: membership('shop-a') });
  const said: string[] = [];
  const hear = () => said.push(h.pulls.map((p) => p.table)[0] ?? 'start');
  window.addEventListener('dsb-sync-state', hear);
  let go = () => undefined as void;
  const run = () => {
    h.pulls.length = said.length = 0;
    h.slow = new Promise<void>((done) => (go = done));
    return runSyncNow();
  };
  try {
    h.newItems = [{ id: 'i1' }];
    let cycle = run();
    await vi.waitFor(() => expect(h.pulls).toHaveLength(5)); // prices, stock … still on their way
    expect(said).toEqual(['start', 'items']);
    go();
    await cycle;
    // Nothing new: no extra signal for the screens to read again.
    cycle = run();
    await vi.waitFor(() => expect(h.pulls).toHaveLength(5));
    expect(said).toEqual(['start']);
    go();
    await cycle;
  } finally {
    h.slow = null;
    window.removeEventListener('dsb-sync-state', hear);
  }
});

test.each([
  ['a purchase', () => queuePurchaseOffline({} as never)],
  ['a new item', () => queueItemOffline({} as never)],
  ['a bill change', () => queueBillChangeOffline({} as never)],
  ['a supplier payment', () => queueSupplierPaymentOffline({} as never)],
  ['a refused item, renamed', () => renameAndCreateItem('c', {} as never)],
  ['a refused item, existing one used', () => useExistingItem('c', {} as never, true)],
])(
  '22 Dec: %s queued while a sync is running is sent right after it, not 30 seconds later',
  async (_what, queue) => {
    await startOfflineSync({ userId: 'u1', membership: membership('shop-a') });
    h.pulls.length = 0;
    let go = () => undefined as void;
    h.slow = new Promise<void>((done) => (go = done));
    try {
      const cycle = runSyncNow();
      await vi.waitFor(() => expect(h.pulls).toHaveLength(5)); // this cycle has already sent what was waiting
      await queue();
      go();
      await cycle;
      await vi.waitFor(() => expect(h.pulls.filter((p) => p.table === 'items')).toHaveLength(2));
    } finally {
      h.slow = null;
    }
  },
);

test('a carton price is set over the price on the server, never over an old copy; a late read changes nothing', async () => {
  const row = (price_paise: number) => ({ item_id: 'p', kind: 'retail', pack: 144, price_paise });
  const paise = (rows: unknown[]) => (rows as { price_paise: number }[]).map((r) => r.price_paise);
  h.prices = async () => [row(72000)];
  await startOfflineSync({ userId: 'u1', membership: membership('shop-a') });
  await vi.waitFor(async () => expect(paise(await cartonPricesOf('p'))).toEqual([72000]));
  // No answer: a bill still has the copy, a price box says that it could not read.
  h.prices = async () => Promise.reject(new Error('offline'));
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 11_000 });
  try {
    await expect(cartonPricesNow('shop-a', 'p')).rejects.toThrow('offline');
    expect(paise(await cartonPricesOf('p'))).toEqual([72000]);
    // Asked again at once, not after the ten seconds of a good answer.
    let slow!: (rows: unknown[]) => void;
    h.prices = () => new Promise((r) => (slow = r));
    const late = cartonPricesNow('shop-a', 'p');
    h.prices = async () => [row(71500)];
    await saveCartonPrice({} as never);
    slow([row(72000)]);
    await late;
    expect(paise(await cartonPricesOf('p'))).toEqual([71500]);
    expect(paise(await cartonPricesNow('shop-a', 'p'))).toEqual([71500]);
  } finally {
    vi.useRealTimers();
    h.prices = async () => [];
  }
});
