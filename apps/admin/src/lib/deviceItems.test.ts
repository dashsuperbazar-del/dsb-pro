// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, expect, test, vi } from 'vitest';

// The saved item list shown at once after a restart: only a complete copy, only of this shop and user.
const h = vi.hoisted(() => ({ fail: false, user: 'u1', added: false }));
vi.mock('@dsb-pro/adapters', async (orig) => ({
  ...(await orig<typeof import('@dsb-pro/adapters')>()),
  getOrCreateDeviceId: () => 'dev-1',
  getDefaultShopId: async () => 'shop-a',
  subscribeSyncWakeup: () => () => undefined,
  ensureFreshSession: async () => ({ user: { id: h.user } }),
  pullSyncTable: async (a: { table: string; cursors: Record<string, { updatedAt: number }> }) => {
    if (h.fail && a.table !== 'items') throw new Error('network lost');
    const base = { tenant_id: 't', updated_at: 1, deleted_at: null };
    const first = !a.cursors[a.table]?.updatedAt;
    return {
      items:
        a.table === 'items' && first
          ? [{ ...base, id: 'i1', name: 'Atta', unit1: 'Bag', min_stock: 0, is_active: true }]
          : a.table === 'items' && h.added && a.cursors.items.updatedAt < 5
            ? [
                {
                  ...base,
                  updated_at: 5,
                  id: 'i2',
                  name: 'Besan',
                  unit1: 'Bag',
                  min_stock: 0,
                  is_active: true,
                },
              ]
            : [],
      barcodes: [],
      prices: [],
      customers: [],
      stock:
        a.table === 'stock' && first
          ? [
              { ...base, id: 's1', shop_id: 'shop-a', item_id: 'i1', qty_base: '7' },
              { ...base, id: 's2', shop_id: 'shop-b', item_id: 'i1', qty_base: '99' },
            ]
          : [],
      businessDate: '2026-12-22',
      policy: { canViewCostPrices: true },
      serverNowMs: Date.now(),
      schemaVersion: 1,
    };
  },
  pullReturnSources: async () => [],
  ackSync: async () => undefined,
}));
import { getDeviceItems, runSyncNow, startOfflineSync, stopOfflineSync } from './offlineSync';

const start = (shop: string) =>
  startOfflineSync({
    userId: h.user,
    membership: { tenantId: 't', role: 'owner' as const, shopIds: [shop] },
  }).catch(() => undefined);
beforeEach(() => {
  stopOfflineSync();
  h.fail = false;
});

test('nothing is shown until one full sync has finished, then it survives a restart', async () => {
  h.user = 'u1';
  expect(await getDeviceItems()).toBeNull(); // signed out
  h.fail = true; // the item table arrives, then the network drops
  await start('shop-a');
  await runSyncNow().catch(() => undefined);
  expect(await getDeviceItems()).toBeNull();
  h.fail = false;
  await runSyncNow();
  const full = await getDeviceItems();
  expect(full?.items.map((i) => i.name)).toEqual(['Atta']);
  expect(full?.fresh).toBe(true);
  // The app is closed and opened again with no network: the saved copy is there, marked not fresh.
  stopOfflineSync();
  h.fail = true;
  await start('shop-a');
  const saved = await getDeviceItems();
  expect(saved?.items).toHaveLength(1);
  expect(saved?.fresh).toBe(false);
  expect(saved?.at).toBe(full?.at);
  // Unchanged device rows keep the same lists, so screens do not redraw 3,000 items after every sync.
  expect((await getDeviceItems(saved))?.items).toBe(saved?.items);
});
test('stock is this shop’s only, and another shop or user never sees this copy', async () => {
  h.user = 'u1';
  await start('shop-a');
  await runSyncNow();
  const mine = await getDeviceItems();
  expect([...mine!.stock]).toEqual([['i1', 7]]);
  expect(mine!.stockRow.get('i1')).toMatch(/^7@\d+$/); // the row's own version, not only its number
  stopOfflineSync();
  h.fail = true;
  await start('shop-b');
  expect(await getDeviceItems(mine)).toBeNull();
  stopOfflineSync();
  h.user = 'u2';
  await start('shop-a');
  expect(await getDeviceItems(mine)).toBeNull();
});
test('22 Dec: a copy holding items newer than the last full sync says its figures are incomplete, also after a restart', async () => {
  h.user = 'u3';
  await start('shop-a');
  await runSyncNow();
  const full = await getDeviceItems();
  expect(full?.incomplete).toBe(false);
  expect(full?.pricesVersion).toBeTruthy(); // an open search reads prices again when it changes
  h.added = true; // another phone adds an item; the line drops before its stock and price
  h.fail = true;
  await runSyncNow().catch(() => undefined);
  const partial = await getDeviceItems(full);
  expect(partial?.items).toHaveLength(2);
  expect(partial?.incomplete).toBe(true);
  stopOfflineSync();
  await start('shop-a');
  expect((await getDeviceItems())?.incomplete).toBe(true);
  h.fail = false;
  await runSyncNow();
  expect((await getDeviceItems(partial))?.incomplete).toBe(false);
  h.added = false;
});
