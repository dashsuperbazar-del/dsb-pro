import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import {
  applySyncPull,
  DsbSyncDb,
  getMeta,
  READER_MEMORY,
  restrictCachedCostPrices,
  setMeta,
  type SyncPullPayload,
} from './index';

// 0113: what the bill reader remembers has costs in it.
describe('costs kept for the bill reader', () => {
  let db: DsbSyncDb;
  beforeEach(async () => {
    db = new DsbSyncDb(`reader-memory-${crypto.randomUUID()}`);
    await db.open();
    await setMeta(db, READER_MEMORY + 'shop', { bought: [['i', null, 1, 100]] });
    await setMeta(db, 'cartonSizes:shop', []);
  });
  afterEach(async () => {
    db.close();
    await db.delete();
  });
  const pull = (canViewCostPrices: boolean): SyncPullPayload => ({
    schemaVersion: 1,
    serverNowMs: 10,
    cutoffMs: 9,
    businessDate: '2026-12-27',
    policy: {
      allowCashierOfflineFinalization: false,
      allowNegativeStock: false,
      canViewCostPrices,
    },
    items: [],
    barcodes: [],
    prices: [],
    customers: [],
    stock: [],
  });

  it('go when a sync says that costs may not be seen any more, and only then', async () => {
    await applySyncPull(db, pull(true));
    expect(await getMeta(db, READER_MEMORY + 'shop')).not.toBeNull();
    await applySyncPull(db, pull(false));
    expect(await getMeta(db, READER_MEMORY + 'shop')).toBeNull();
    expect(await getMeta(db, 'cartonSizes:shop')).toEqual([]);
  });
  it('go before any network sync when the person became a cashier', async () => {
    await restrictCachedCostPrices(db);
    expect(await getMeta(db, READER_MEMORY + 'shop')).toBeNull();
    expect(await getMeta(db, 'cartonSizes:shop')).toEqual([]);
  });
});
