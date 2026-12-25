import { afterEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { DsbSyncDb } from './db';
import { queueOfflineSale } from './offlineSale';
import { queueOfflineReturn } from './offlineReturn';
import { poolAvailable, stockPool } from './itemGroups';

const open: DsbSyncDb[] = [];
afterEach(async () => {
  for (const db of open.splice(0)) {
    db.close();
    await db.delete();
  }
});
const row = { tenant_id: 'tenant', updated_at: 1, deleted_at: null };
const ctx = {
  deviceId: 'device',
  role: 'owner' as const,
  policy: {
    allowCashierOfflineFinalization: false,
    allowNegativeStock: false,
    canViewCostPrices: true,
  },
  onlineInitiated: false,
};

// Biscuits 5 = butter 3 + cream 20 + Marie 7; soap is on its own.
async function shopDb() {
  const db = new DsbSyncDb(`groups-${crypto.randomUUID()}`);
  open.push(db);
  await db.open();
  const item = (id: string, extra: object) =>
    db.items.put({
      ...row,
      id,
      name: id,
      sku: null,
      unit1: 'PKT',
      unit2: 'PC',
      unit3: null,
      conv1: 12,
      conv2: null,
      tax_rate_bp: 500,
      min_stock: 0,
      image_path: null,
      is_active: true,
      ...extra,
    });
  await item('biscuits', { is_group: true, group_id: null });
  for (const [id, qty] of [
    ['butter', 3],
    ['cream', 20],
    ['marie', 7],
    ['soap', 5],
  ] as const) {
    await item(id, id === 'soap' ? {} : { is_group: false, group_id: 'biscuits' });
    await db.stock.put({
      ...row,
      id: `shop:${id}`,
      key: `shop:${id}`,
      shop_id: 'shop',
      item_id: id,
      on_hand: qty,
      reserved: 0,
      available: qty,
      qty_base: qty,
    });
  }
  for (const id of ['biscuits', 'butter', 'soap'])
    await db.prices.put({
      ...row,
      id: `p-${id}`,
      item_id: id,
      shop_id: 'shop',
      kind: 'retail',
      unit_level: 2,
      price_paise: 500,
      effective_from: '2026-01-01T00:00:00Z',
      effective_to: null,
    });
  return db;
}
const sell = (db: DsbSyncDb, clientId: string, lines: [string, number][]) =>
  queueOfflineSale(
    db,
    {
      clientId,
      shopId: 'shop',
      businessDate: '2026-12-25',
      discountPaise: 0,
      extraChargesPaise: 0,
      saleV2: true,
      lines: lines.map(([itemId, qty]) => ({
        itemId,
        unitLevel: 2 as const,
        qty: String(qty),
        priceKind: 'retail' as const,
        discountPaise: 0,
      })),
      payments: [{ amountPaise: lines.reduce((s, l) => s + l[1] * 500, 0), mode: 'cash' as const }],
    },
    ctx,
  );

describe('billinggroup (0110): Biscuits 5 billed without internet', () => {
  it('has the stock of its items together', async () => {
    const db = await shopDb();
    expect(await poolAvailable(db, 'shop', 'biscuits')).toBe(30);
    expect(await poolAvailable(db, 'shop', 'soap')).toBe(5);
    expect(stockPool((await db.items.get('butter'))!)).toBe('biscuits');
    expect(stockPool((await db.items.get('soap'))!)).toBe('soap');
  });

  it('is billed up to that, and a waiting bill counts whichever way it was billed', async () => {
    const db = await shopDb();
    await sell(db, 'b1', [['biscuits', 25]]);
    expect(await poolAvailable(db, 'shop', 'biscuits')).toBe(5);
    await expect(sell(db, 'b2', [['biscuits', 6]])).rejects.toThrow('Insufficient cached stock');
    // Butter by name: the split said 3, all of them have 5 left.
    await sell(db, 'b3', [['butter', 4]]);
    await expect(
      sell(db, 'b4', [
        ['biscuits', 1],
        ['butter', 1],
      ]),
    ).rejects.toThrow('Insufficient cached stock');
    await sell(db, 'b5', [['biscuits', 1]]);
    expect(await poolAvailable(db, 'shop', 'biscuits')).toBe(0);
  });

  it('an item that left it is still in it until it is counted: the split is a guess', async () => {
    const db = await shopDb();
    await db.items.update('butter', { group_id: null, left_group_id: 'biscuits' });
    expect(stockPool((await db.items.get('butter'))!)).toBe('biscuits');
    expect(await poolAvailable(db, 'shop', 'biscuits')).toBe(30);
    await sell(db, 'l1', [['butter', 4]]);
    expect(await poolAvailable(db, 'shop', 'biscuits')).toBe(26);
  });

  it('leaves other items as they were', async () => {
    const db = await shopDb();
    await expect(sell(db, 's1', [['soap', 6]])).rejects.toThrow('Insufficient cached stock');
    await sell(db, 's2', [['soap', 5]]);
    await expect(sell(db, 's3', [['soap', 1]])).rejects.toThrow('Insufficient cached stock');
  });

  it('rows kept from before groups existed are ordinary items', async () => {
    const db = await shopDb();
    expect((await db.items.get('soap'))!.group_id).toBeUndefined();
    expect(await poolAvailable(db, 'shop', 'soap')).toBe(5);
  });

  it('goods of one item go back to the supplier as long as all of them together have the pieces', async () => {
    const db = await shopDb();
    const src = {
      ...row,
      id: 'bill',
      key: 'PURCHASE:bill',
      type: 'PURCHASE' as const,
      shop_id: 'shop',
      lines: [
        { id: 'l1', item_id: 'butter', qty: 40, base_qty: 40, remaining_qty: 40, amount_paise: 1 },
      ],
    };
    await db.returnSources.put(src as never);
    const back = (clientId: string, qty: number) =>
      queueOfflineReturn(
        db,
        {
          clientId,
          type: 'PURCHASE',
          shopId: 'shop',
          sourceId: 'bill',
          businessDate: '2026-12-25',
          lines: [{ sourceLineId: 'l1', qty, disposition: 'SUPPLIER_RETURN' }],
        } as never,
        ctx as never,
      );
    await expect(back('r1', 31)).rejects.toThrow('Insufficient cached stock');
    await back('r2', 10);
    expect(await poolAvailable(db, 'shop', 'biscuits')).toBe(20);
  });
});
