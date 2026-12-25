import { afterEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { DsbSyncDb } from './db';
import { completeOfflineSale, queueOfflineSale } from './offlineSale';
import { saveCartonPrices } from './cartonPrices';
import type {
  OfflineSaleLineInput,
  OfflineSaleRecord,
  OutboxEntry,
  SyncedSaleResult,
} from './types';

const open: DsbSyncDb[] = [];
afterEach(async () => {
  for (const db of open.splice(0)) {
    db.close();
    await db.delete();
  }
});

function record(totalPaise: number): OfflineSaleRecord {
  return {
    clientId: 'client-145',
    provisionalDocNo: 'T-device-1',
    officialSaleId: null,
    officialDocNo: null,
    shopId: 'shop',
    customerId: null,
    businessDate: '2026-09-20',
    subtotalPaise: totalPaise,
    discountPaise: 0,
    extraChargesPaise: 0,
    totalPaise,
    payments: [{ amountPaise: totalPaise, mode: 'cash' }],
    lines: [
      {
        itemId: 'item',
        unitLevel: 1,
        qty: '0.145',
        priceKind: 'retail',
        discountPaise: 0,
        expectedUnitPricePaise: 100,
        itemName: 'Tie item',
        unitName: 'Each',
        unitPricePaise: 100,
        baseQty: 0.145,
        lineTotalPaise: totalPaise,
      },
    ],
    status: 'QUEUED',
    createdAt: 1,
    syncedAt: null,
    rejectionReason: null,
    intentFingerprint: 'intent-v1:test',
    reconciliationWarning: null,
    reconciliationReviewedAt: null,
  };
}

function result(totalPaise = 15): SyncedSaleResult {
  return {
    saleId: 'sale-1',
    docNo: 'INV-000001',
    clientId: 'client-145',
    intentFingerprint: 'intent-v1:test',
    stock: [],
    subtotalPaise: totalPaise,
    discountPaise: 0,
    extraChargesPaise: 0,
    totalPaise,
    lines: [
      {
        itemId: 'item',
        unitLevel: 1,
        qty: '0.145',
        priceKind: 'retail',
        unitPricePaise: 100,
        discountPaise: 0,
        lineTotalPaise: totalPaise,
      },
    ],
    payments: [{ amountPaise: totalPaise, mode: 'cash' }],
  };
}

async function seeded(totalPaise: number): Promise<DsbSyncDb> {
  const db = new DsbSyncDb(`sale-reconcile-${crypto.randomUUID()}`);
  open.push(db);
  await db.open();
  const outbox: OutboxEntry = {
    sequence: 1,
    clientId: 'client-145',
    kind: 'financial-rpc',
    target: 'post_sale',
    payload: {},
    createdAt: 1,
    attempts: 1,
    state: 'sending',
    nextAttemptAt: 0,
    lastError: null,
  };
  await db.offlineSales.put(record(totalPaise));
  await db.outbox.put(outbox);
  return db;
}

describe('authoritative offline-sale acknowledgement', () => {
  it('replaces a pre-fix 0.145 × 100 snapshot and preserves a persistent warning', async () => {
    const db = await seeded(14);
    await completeOfflineSale(db, 'client-145', result(15));
    const sale = await db.offlineSales.get('client-145');
    expect(sale).toMatchObject({
      status: 'SYNCED',
      officialSaleId: 'sale-1',
      totalPaise: 15,
      provisionalTotals: { subtotalPaise: 14, totalPaise: 14 },
      reconciliationReviewedAt: null,
    });
    expect(sale?.lines[0].lineTotalPaise).toBe(15);
    expect(sale?.reconciliationWarning).toMatch(/Server totals replaced/);
    expect(await db.outbox.count()).toBe(0);
  });

  it('queues and reconciles the new-format 0.145 × 100 sale without a false warning', async () => {
    const db = new DsbSyncDb(`sale-compound-${crypto.randomUUID()}`);
    open.push(db);
    await db.open();
    await db.items.put({
      id: 'item',
      tenant_id: 'tenant',
      name: 'Tie item',
      sku: null,
      unit1: 'Each',
      unit2: null,
      unit3: null,
      conv1: null,
      conv2: null,
      tax_rate_bp: 0,
      min_stock: 0,
      image_path: null,
      is_active: true,
      updated_at: 1,
      deleted_at: null,
    });
    await db.prices.put({
      id: 'price',
      tenant_id: 'tenant',
      item_id: 'item',
      shop_id: 'shop',
      kind: 'retail',
      unit_level: 1,
      price_paise: 100,
      effective_from: '2026-01-01T00:00:00Z',
      effective_to: null,
      updated_at: 1,
      deleted_at: null,
    });
    await db.stock.put({
      id: 'shop:item',
      key: 'shop:item',
      tenant_id: 'tenant',
      shop_id: 'shop',
      item_id: 'item',
      on_hand: 1,
      reserved: 0,
      available: 1,
      qty_base: 1,
      updated_at: 1,
      deleted_at: null,
    });
    const queued = await queueOfflineSale(
      db,
      {
        clientId: 'client-145',
        shopId: 'shop',
        businessDate: '2026-09-20',
        discountPaise: 0,
        extraChargesPaise: 0,
        lines: [
          { itemId: 'item', unitLevel: 1, qty: '0.145', priceKind: 'retail', discountPaise: 0 },
        ],
        payments: [{ amountPaise: 15, mode: 'cash' }],
      },
      {
        deviceId: 'device',
        role: 'owner',
        policy: {
          allowCashierOfflineFinalization: false,
          allowNegativeStock: false,
          canViewCostPrices: true,
        },
        onlineInitiated: false,
      },
    );
    expect(queued).toMatchObject({ subtotalPaise: 15, totalPaise: 15, status: 'QUEUED' });
    const fingerprint = queued.intentFingerprint!;
    await completeOfflineSale(db, 'client-145', { ...result(15), intentFingerprint: fingerprint });
    expect(await db.offlineSales.get('client-145')).toMatchObject({
      status: 'SYNCED',
      totalPaise: 15,
      reconciliationWarning: null,
    });
    expect(await db.outbox.count()).toBe(0);
  });

  it('rounds an opted-in bill total and requires the rounded payment (R0)', async () => {
    const db = new DsbSyncDb(`sale-round-${crypto.randomUUID()}`);
    open.push(db);
    await db.open();
    await db.items.put({
      id: 'item',
      tenant_id: 'tenant',
      name: 'Round item',
      sku: null,
      unit1: 'Each',
      unit2: null,
      unit3: null,
      conv1: null,
      conv2: null,
      tax_rate_bp: 0,
      min_stock: 0,
      image_path: null,
      is_active: true,
      updated_at: 1,
      deleted_at: null,
    });
    await db.prices.put({
      id: 'price',
      tenant_id: 'tenant',
      item_id: 'item',
      shop_id: 'shop',
      kind: 'retail',
      unit_level: 1,
      price_paise: 1049,
      effective_from: '2026-01-01T00:00:00Z',
      effective_to: null,
      updated_at: 1,
      deleted_at: null,
    });
    await db.stock.put({
      id: 'shop:item',
      key: 'shop:item',
      tenant_id: 'tenant',
      shop_id: 'shop',
      item_id: 'item',
      on_hand: 5,
      reserved: 0,
      available: 5,
      qty_base: 5,
      updated_at: 1,
      deleted_at: null,
    });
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
    const base = {
      shopId: 'shop',
      businessDate: '2026-09-20',
      discountPaise: 0,
      extraChargesPaise: 0,
      lines: [
        {
          itemId: 'item',
          unitLevel: 1 as const,
          qty: '1',
          priceKind: 'retail' as const,
          discountPaise: 0,
        },
      ],
    };
    await expect(
      queueOfflineSale(
        db,
        {
          ...base,
          clientId: 'r-exact',
          roundTotal: true,
          payments: [{ amountPaise: 1049, mode: 'cash' }],
        },
        ctx,
      ),
    ).rejects.toThrow(/exceed/);
    const queued = await queueOfflineSale(
      db,
      {
        ...base,
        clientId: 'r-ok',
        roundTotal: true,
        payments: [{ amountPaise: 1000, mode: 'cash' }],
      },
      ctx,
    );
    expect(queued).toMatchObject({ subtotalPaise: 1049, roundOffPaise: -49, totalPaise: 1000 });
    const legacy = await queueOfflineSale(
      db,
      { ...base, clientId: 'r-old', payments: [{ amountPaise: 1049, mode: 'cash' }] },
      ctx,
    );
    expect(legacy).toMatchObject({ totalPaise: 1049, roundOffPaise: 0 });
  });

  it('does not mutate or acknowledge a response for another intent', async () => {
    const db = await seeded(14);
    await expect(
      completeOfflineSale(db, 'client-145', { ...result(), intentFingerprint: 'intent-v1:wrong' }),
    ).rejects.toThrow(/fingerprint mismatch/);
    expect(await db.offlineSales.get('client-145')).toMatchObject({
      status: 'QUEUED',
      totalPaise: 14,
    });
    expect(await db.outbox.count()).toBe(1);
  });
});

describe('salepricing (0065): typed prices, GST-extra and credit override on the device', () => {
  async function shopDb() {
    const db = new DsbSyncDb(`sale-v2-${crypto.randomUUID()}`);
    open.push(db);
    await db.open();
    for (const [id, rate] of [
      ['priced', 1800],
      ['unpriced', 500],
    ] as const) {
      await db.items.put({
        id,
        tenant_id: 'tenant',
        name: id,
        sku: null,
        unit1: 'Each',
        unit2: null,
        unit3: null,
        conv1: null,
        conv2: null,
        tax_rate_bp: rate,
        min_stock: 0,
        image_path: null,
        is_active: true,
        updated_at: 1,
        deleted_at: null,
      });
      await db.stock.put({
        id: `shop:${id}`,
        key: `shop:${id}`,
        tenant_id: 'tenant',
        shop_id: 'shop',
        item_id: id,
        on_hand: 10,
        reserved: 0,
        available: 10,
        qty_base: 10,
        updated_at: 1,
        deleted_at: null,
      });
    }
    await db.prices.put({
      id: 'price',
      tenant_id: 'tenant',
      item_id: 'priced',
      shop_id: 'shop',
      kind: 'retail',
      unit_level: 1,
      price_paise: 1049,
      effective_from: '2026-01-01T00:00:00Z',
      effective_to: null,
      updated_at: 1,
      deleted_at: null,
    });
    return db;
  }
  const policy = {
    allowCashierOfflineFinalization: true,
    allowNegativeStock: false,
    canViewCostPrices: true,
  };
  const ctx = (role: 'owner' | 'manager' | 'cashier') => ({
    deviceId: 'device',
    role,
    policy,
    onlineInitiated: true,
  });
  const base = {
    shopId: 'shop',
    businessDate: '2026-09-20',
    discountPaise: 0,
    extraChargesPaise: 0,
    saleV2: true as const,
  };

  it('a manager types a price for an unpriced item; the payload carries it and the device total', async () => {
    const db = await shopDb();
    const sale = await queueOfflineSale(
      db,
      {
        ...base,
        clientId: 'v2-m',
        invoiceType: 'gst_included',
        lines: [
          {
            itemId: 'unpriced',
            unitLevel: 1,
            qty: '2',
            priceKind: 'retail',
            discountPaise: 0,
            manualUnitPricePaise: 1250,
          },
        ],
        payments: [{ amountPaise: 2500, mode: 'cash' }],
      },
      ctx('manager'),
    );
    expect(sale.lines[0]).toMatchObject({
      unitPricePaise: 1250,
      priceSource: 'manual',
      listPricePaise: null,
      lineTotalPaise: 2500,
    });
    const out = (await db.outbox.toArray())[0].payload as {
      lines: Array<Record<string, unknown>>;
      expectedTotalPaise: number;
      saleV2: boolean;
    };
    expect(out.saleV2).toBe(true);
    expect(out.expectedTotalPaise).toBe(2500);
    expect(out.lines[0]).toMatchObject({ manualUnitPricePaise: 1250 });
    expect(out.lines[0]).not.toHaveProperty('expectedUnitPricePaise');
  });

  it('a cashier can neither type a price nor sell an unpriced item', async () => {
    const db = await shopDb();
    await expect(
      queueOfflineSale(
        db,
        {
          ...base,
          clientId: 'v2-c1',
          lines: [
            {
              itemId: 'priced',
              unitLevel: 1,
              qty: '1',
              priceKind: 'retail',
              discountPaise: 0,
              manualUnitPricePaise: 900,
            },
          ],
          payments: [{ amountPaise: 900, mode: 'cash' }],
        },
        ctx('cashier'),
      ),
    ).rejects.toThrow(/owner or a manager/);
    await expect(
      queueOfflineSale(
        db,
        {
          ...base,
          clientId: 'v2-c2',
          lines: [
            { itemId: 'unpriced', unitLevel: 1, qty: '1', priceKind: 'retail', discountPaise: 0 },
          ],
          payments: [{ amountPaise: 900, mode: 'cash' }],
        },
        ctx('cashier'),
      ),
    ).rejects.toThrow(/No cached retail price/);
    expect(await db.outbox.count()).toBe(0);
  });

  it('an owner override keeps the list price it replaced', async () => {
    const db = await shopDb();
    const sale = await queueOfflineSale(
      db,
      {
        ...base,
        clientId: 'v2-o',
        lines: [
          {
            itemId: 'priced',
            unitLevel: 1,
            qty: '1',
            priceKind: 'retail',
            discountPaise: 0,
            manualUnitPricePaise: 900,
          },
        ],
        payments: [{ amountPaise: 900, mode: 'cash' }],
      },
      ctx('owner'),
    );
    expect(sale.lines[0]).toMatchObject({
      unitPricePaise: 900,
      priceSource: 'manual',
      listPricePaise: 1049,
    });
    expect(
      ((await db.outbox.toArray())[0].payload as { lines: Array<Record<string, unknown>> })
        .lines[0],
    ).toMatchObject({ manualUnitPricePaise: 900, expectedUnitPricePaise: 1049 });
  });

  it('GST-extra totals match the server fixture and refuse a bill discount', async () => {
    const db = await shopDb();
    const sale = await queueOfflineSale(
      db,
      {
        ...base,
        clientId: 'v2-g',
        invoiceType: 'gst_extra',
        lines: [
          { itemId: 'priced', unitLevel: 1, qty: '2', priceKind: 'retail', discountPaise: 98 },
          {
            itemId: 'unpriced',
            unitLevel: 1,
            qty: '1',
            priceKind: 'retail',
            discountPaise: 0,
            manualUnitPricePaise: 1250,
          },
        ],
        payments: [{ amountPaise: 3700, mode: 'cash' }],
      },
      ctx('owner'),
    );
    expect(sale).toMatchObject({
      subtotalPaise: 3771,
      discountPaise: 98,
      roundOffPaise: 27,
      totalPaise: 3700,
      invoiceType: 'gst_extra',
      taxPaise: 423,
    });
    expect(sale.lines.map((l) => l.taxPaise)).toEqual([360, 63]);
    await expect(
      queueOfflineSale(
        db,
        {
          ...base,
          clientId: 'v2-gd',
          invoiceType: 'gst_extra',
          discountPaise: 100,
          lines: [
            { itemId: 'priced', unitLevel: 1, qty: '1', priceKind: 'retail', discountPaise: 0 },
          ],
          payments: [],
        },
        ctx('owner'),
      ),
    ).rejects.toThrow(/bill discount/i);
  });

  it('a device total that differs from the computed total is refused before queueing', async () => {
    const db = await shopDb();
    await expect(
      queueOfflineSale(
        db,
        {
          ...base,
          clientId: 'v2-t',
          expectedTotalPaise: 1049,
          lines: [
            { itemId: 'priced', unitLevel: 1, qty: '1', priceKind: 'retail', discountPaise: 0 },
          ],
          payments: [{ amountPaise: 1000, mode: 'cash' }],
        },
        ctx('owner'),
      ),
    ).rejects.toThrow(/total changed/);
    expect(await db.outbox.count()).toBe(0);
  });

  it('an old-format payload with a typed price is refused (never silently priced from the list)', async () => {
    const db = await shopDb();
    await expect(
      queueOfflineSale(
        db,
        {
          shopId: 'shop',
          businessDate: '2026-09-20',
          discountPaise: 0,
          extraChargesPaise: 0,
          clientId: 'v1-m',
          roundTotal: true,
          lines: [
            {
              itemId: 'priced',
              unitLevel: 1,
              qty: '1',
              priceKind: 'retail',
              discountPaise: 0,
              manualUnitPricePaise: 900,
            },
          ],
          payments: [{ amountPaise: 900, mode: 'cash' }],
        },
        ctx('owner'),
      ),
    ).rejects.toThrow(/new sale format/);
  });
});

describe('backlog (0070): free-text lines on the device', () => {
  async function shopDb() {
    const db = new DsbSyncDb(`free-text-${crypto.randomUUID()}`);
    open.push(db);
    await db.open();
    return db;
  }
  const ctx = (role: 'owner' | 'manager' | 'cashier') => ({
    deviceId: 'device',
    role,
    policy: {
      allowCashierOfflineFinalization: true,
      allowNegativeStock: false,
      canViewCostPrices: true,
    },
    onlineInitiated: true,
  });
  const ftLine = (over: Record<string, unknown> = {}) => ({
    itemId: '',
    unitLevel: 1 as const,
    qty: '2',
    priceKind: 'retail' as const,
    discountPaise: 100,
    manualUnitPricePaise: 1000,
    freeText: { name: ' Gift wrap ', taxRateBp: 500 },
    ...over,
  });
  const input = (lines: unknown[], over: Record<string, unknown> = {}) =>
    ({
      shopId: 'shop',
      businessDate: '2026-09-20',
      discountPaise: 0,
      extraChargesPaise: 0,
      saleV2: true,
      invoiceType: 'gst_extra',
      clientId: `ft-${crypto.randomUUID()}`,
      lines,
      payments: [{ amountPaise: 2000, mode: 'cash' }],
      ...over,
    }) as never;

  it('queues with no item and no stock, GST at the typed rate, and accepts an item-less server line', async () => {
    const db = await shopDb();
    const sale = await queueOfflineSale(db, input([ftLine()]), ctx('owner'));
    // 2 x 10.00 - 1.00 = 19.00, 5% on top = 0.95 -> 19.95, rounded bill 20.00
    expect(sale.lines[0]).toMatchObject({
      itemId: '',
      itemName: 'Gift wrap',
      taxRateBp: 500,
      taxPaise: 95,
      lineTotalPaise: 1995,
      priceSource: 'manual',
    });
    expect(sale.totalPaise).toBe(2000);
    expect(await db.reservations.count()).toBe(0);
    const out = (await db.outbox.toArray())[0].payload as { lines: Array<Record<string, unknown>> };
    expect(out.lines[0]).toMatchObject({
      itemId: '',
      manualUnitPricePaise: 1000,
      freeText: { name: 'Gift wrap', taxRateBp: 500 },
    });
    await completeOfflineSale(db, sale.clientId, {
      saleId: 'sale-ft',
      docNo: 'INV-000009',
      clientId: sale.clientId,
      intentFingerprint: sale.intentFingerprint!,
      stock: [],
      subtotalPaise: sale.subtotalPaise,
      discountPaise: sale.discountPaise,
      extraChargesPaise: 0,
      totalPaise: sale.totalPaise,
      roundOffPaise: sale.roundOffPaise,
      lines: [
        {
          itemId: null,
          unitLevel: 1,
          qty: '2',
          priceKind: 'retail',
          unitPricePaise: 1000,
          discountPaise: 100,
          lineTotalPaise: 1995,
          taxPaise: 95,
          priceSource: 'manual',
        },
      ],
      payments: [{ amountPaise: 2000, mode: 'cash' }],
      invoiceType: 'gst_extra',
      taxPaise: 95,
    });
    const done = await db.offlineSales.get(sale.clientId);
    expect(done?.status).toBe('SYNCED');
    expect(done?.reconciliationWarning).toBeNull();
  });

  it('refuses a cashier, an old-format sale, a missing price and a bad name, GST or item', async () => {
    const db = await shopDb();
    await expect(queueOfflineSale(db, input([ftLine()]), ctx('cashier'))).rejects.toThrow(
      /owner or a manager/,
    );
    await expect(
      queueOfflineSale(db, input([ftLine()], { saleV2: undefined }), ctx('owner')),
    ).rejects.toThrow(/new sale format/);
    await expect(
      queueOfflineSale(db, input([ftLine({ manualUnitPricePaise: undefined })]), ctx('owner')),
    ).rejects.toThrow(/price above zero/);
    await expect(
      queueOfflineSale(
        db,
        input([ftLine({ freeText: { name: '  ', taxRateBp: 0 } })]),
        ctx('owner'),
      ),
    ).rejects.toThrow(/name/);
    await expect(
      queueOfflineSale(
        db,
        input([ftLine({ freeText: { name: 'X', taxRateBp: 10001 } })]),
        ctx('owner'),
      ),
    ).rejects.toThrow(/GST/);
    await expect(
      queueOfflineSale(db, input([ftLine({ itemId: 'some-item' })]), ctx('owner')),
    ).rejects.toThrow(/Invalid free-text/);
    expect(await db.outbox.count()).toBe(0);
  });
});

describe('cartonprice (0109): a carton of 144 of an item kept as 120', () => {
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
  async function shopDb() {
    const db = new DsbSyncDb(`sale-pack-${crypto.randomUUID()}`);
    open.push(db);
    await db.open();
    const row = { tenant_id: 'tenant', updated_at: 1, deleted_at: null };
    await db.items.put({
      ...row,
      id: 'parle',
      name: 'Parle G',
      sku: null,
      unit1: 'CTN',
      unit2: 'PC',
      unit3: null,
      conv1: 120,
      conv2: null,
      tax_rate_bp: 500,
      min_stock: 0,
      image_path: null,
      is_active: true,
    });
    await db.prices.put({
      ...row,
      id: 'own',
      item_id: 'parle',
      shop_id: 'shop',
      kind: 'wholesale',
      unit_level: 1,
      price_paise: 60000,
      effective_from: '2026-01-01T00:00:00Z',
      effective_to: null,
    });
    await db.stock.put({
      ...row,
      id: 'shop:parle',
      key: 'shop:parle',
      shop_id: 'shop',
      item_id: 'parle',
      on_hand: 300,
      reserved: 0,
      available: 300,
      qty_base: 300,
    });
    await saveCartonPrices(db, 'shop', [
      {
        item_id: 'parle',
        shop_id: 'shop',
        kind: 'wholesale',
        unit_level: 1,
        pack: 144,
        price_paise: 72000,
      },
    ]);
    return db;
  }
  const line = {
    itemId: 'parle',
    unitLevel: 1 as const,
    qty: '1',
    priceKind: 'wholesale' as const,
    discountPaise: 0,
  };
  const sale = (clientId: string, lines: OfflineSaleLineInput[], paise: number) => ({
    clientId,
    shopId: 'shop',
    businessDate: '2026-12-25',
    discountPaise: 0,
    extraChargesPaise: 0,
    saleV2: true,
    lines,
    payments: [{ amountPaise: paise, mode: 'cash' as const }],
  });

  it('takes its own price, its own pieces and its own name, next to a carton of 120', async () => {
    const db = await shopDb();
    const queued = await queueOfflineSale(
      db,
      sale('both', [line, { ...line, pack: 144 }], 132000),
      ctx,
    );
    expect(queued.lines.map((l) => [l.unitName, l.unitPricePaise, l.baseQty, l.pack])).toEqual([
      ['CTN', 60000, 120, undefined],
      ['CTN of 144', 72000, 144, 144],
    ]);
    expect((await db.reservations.get('shop:parle'))?.qty).toBe(264);
    const sent = (await db.outbox.toArray())[0]!.payload as { lines: unknown[] };
    expect(sent.lines[0]).not.toHaveProperty('pack'); // an old request stays exactly as it was
    expect(sent.lines[1]).toMatchObject({ pack: 144, expectedUnitPricePaise: 72000 });

    const answer = (pack?: number): SyncedSaleResult => ({
      ...result(132000),
      clientId: 'both',
      intentFingerprint: queued.intentFingerprint!,
      lines: queued.lines.map((l, i) => ({
        itemId: l.itemId,
        unitLevel: l.unitLevel,
        qty: String(l.qty),
        priceKind: l.priceKind,
        unitPricePaise: l.unitPricePaise,
        discountPaise: 0,
        lineTotalPaise: l.lineTotalPaise,
        ...(i === 1 && pack ? { pack } : {}),
      })),
    });
    // A server that booked something else is not believed: the sale stays queued.
    await expect(completeOfflineSale(db, 'both', answer())).rejects.toThrow(/identity mismatch/);
    await completeOfflineSale(db, 'both', answer(144));
    expect(await db.offlineSales.get('both')).toMatchObject({
      status: 'SYNCED',
      reconciliationWarning: null,
      lines: [{}, { pack: 144, unitName: 'CTN of 144' }],
    });
  });
  it('is never sold at the price of 120, nor from stock that is not there', async () => {
    const db = await shopDb();
    await expect(
      queueOfflineSale(db, sale('no', [{ ...line, pack: 160 }], 60000), ctx),
    ).rejects.toThrow('No cached wholesale price for Parle G (CTN of 160).');
    await expect(
      queueOfflineSale(db, sale('kind', [{ ...line, priceKind: 'retail', pack: 144 }], 1), ctx),
    ).rejects.toThrow(/No cached retail price/);
    await expect(
      queueOfflineSale(db, sale('many', [{ ...line, qty: '3', pack: 144 }], 216000), ctx),
    ).rejects.toThrow(/Insufficient cached stock/);
    await expect(
      queueOfflineSale(db, sale('small', [{ ...line, unitLevel: 2, pack: 144 }], 1), ctx),
    ).rejects.toThrow('The carton size is no longer available for Parle G.');
    const typed = await queueOfflineSale(
      db,
      sale('typed', [{ ...line, pack: 160, manualUnitPricePaise: 80000 }], 80000),
      ctx,
    );
    expect(typed.lines[0]).toMatchObject({ pack: 160, baseQty: 160, listPricePaise: null });
  });
  it("its own size sent as a size is the item's own", async () => {
    const db = await shopDb();
    const queued = await queueOfflineSale(db, sale('own', [{ ...line, pack: 120 }], 60000), ctx);
    expect(queued.lines[0]).toMatchObject({ unitName: 'CTN', unitPricePaise: 60000 });
    expect(queued.lines[0]).not.toHaveProperty('pack');
  });
});
