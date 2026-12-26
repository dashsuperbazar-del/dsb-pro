import { expect, test } from 'vitest';
import type { Item, Party } from '@dsb-pro/adapters';
import { buildBatchDrafts, type BatchRow } from './batchPurchase';

const item = (id: string, name: string): Item =>
  ({
    id,
    name,
    sku: null,
    unit1: 'case',
    unit2: 'piece',
    unit3: null,
    conv1: 12,
    conv2: null,
    tax_rate_bp: 0,
    min_stock: 0,
    image_path: null,
  }) as Item;
const items = [item('i1', 'Oil'), item('i2', 'Rice')];
const parties = [{ id: 's1', name: 'Acme' }] as Party[];
let n = 0;
let existing: Array<{ supplier: string; billNo: string }> = [];
const newId = () => `req-${++n}`;
const row = (o: Partial<BatchRow> = {}): BatchRow => ({
  billNo: 'B-1',
  supplierId: 's1',
  date: '2026-10-10',
  itemId: 'i1',
  unitLevel: 1,
  qty: '4',
  costMode: 'unit',
  cost: '25',
  ...o,
});
const build = (rows: BatchRow[]) =>
  buildBatchDrafts(rows, items, parties, { now: 1000, newId, today: '2026-10-17', existing });

test('each valid row becomes its own unposted draft with its own posting identity', () => {
  const r = build([row(), row({ billNo: 'B-2', itemId: 'i2', qty: '2.5', cost: '10' })]);
  expect(r.errors).toEqual([]);
  expect(r.drafts).toHaveLength(2);
  const [a, b] = r.drafts;
  expect(a.clientId).not.toBe(b.clientId);
  expect(a).toMatchObject({
    supplier: 's1',
    billNo: 'B-1',
    businessDate: '2026-10-10',
    savedAt: 1000,
  });
  expect(a.cart).toEqual([{ item: items[0], unitLevel: 1, qty: '4', unitPricePaise: 2500 }]);
  expect(b.cart[0]).toMatchObject({ qty: '2.5', unitPricePaise: 1000 });
  expect(a.discount).toBe('');
  expect(a.editingLine).toBeNull();
});

test('line-total rows keep the typed total, also when it does not divide; only a far-off one is refused', () => {
  const ok = build([row({ costMode: 'total', cost: '100', qty: '4' })]);
  expect(ok.drafts[0].cart[0].unitPricePaise).toBe(2500);
  // An even split opens as a rate, and its carton size is still open: the batch never asked for one.
  expect(ok.drafts[0].cards).toMatchObject([{ price: '25.00', costMode: 'unit', packOpen: true }]);
  const kept = build([row({ costMode: 'total', cost: '100', qty: '3' })]);
  expect(kept.errors).toEqual([]);
  expect(kept.drafts[0].cart[0].unitPricePaise).toBe(3333);
  expect(kept.drafts[0].cards).toMatchObject([{ qty: '3', price: '100', costMode: 'total' }]);
  const bad = build([row({ costMode: 'total', cost: '12', qty: '1000' })]);
  expect(bad.drafts).toEqual([]);
  expect(bad.errors[0]).toMatchObject({ row: 1 });
  expect(bad.errors[0].message).toMatch(/exactly/i);
});

test('one bad row saves nothing and names the row and the reason', () => {
  const r = build([
    row(),
    row({ billNo: 'B-2', supplierId: 'nope' }),
    row({ billNo: 'B-3', qty: '0' }),
    row({ billNo: 'B-4', itemId: 'gone' }),
    row({ billNo: 'B-5', unitLevel: 3 }),
    row({ billNo: 'B-6', date: '2026-02-31' }),
    row({ billNo: 'B-7', cost: '-1' }),
    row({ billNo: 'B-8', date: '2026-12-31' }),
  ]);
  expect(r.drafts).toEqual([]);
  expect(r.errors.map((e) => e.row)).toEqual([2, 3, 4, 5, 6, 7, 8]);
});

test('the same supplier and bill number twice in one batch is refused', () => {
  const r = build([row(), row({ itemId: 'i2' })]);
  expect(r.drafts).toEqual([]);
  expect(r.errors[0].message).toMatch(/twice|duplicate/i);
});

test('rows without a real bill number ("NOBILL") are not the same bill', () => {
  existing = [{ supplier: 's1', billNo: 'NOBILL' }];
  const r = build([row({ billNo: 'NOBILL' }), row({ billNo: 'NOBILL', itemId: 'i2' })]);
  existing = [];
  expect(r.errors).toEqual([]);
  expect(r.drafts).toHaveLength(2);
});

test('a blank bill number is allowed once per supplier-date but needs a supplier', () => {
  const r = build([row({ billNo: '' }), row({ billNo: '', supplierId: '' })]);
  expect(r.errors.map((e) => e.row)).toEqual([2]);
});

test('an empty batch is refused', () => {
  expect(build([]).errors[0].message).toMatch(/at least one/i);
});

test('a bill number already saved as a draft for that supplier is refused, so a retry cannot duplicate it', () => {
  existing = [{ supplier: 's1', billNo: 'b-1' }];
  const r = build([row(), row({ billNo: 'B-2' })]);
  existing = [];
  expect(r.drafts).toEqual([]);
  expect(r.errors).toEqual([{ row: 1, message: expect.stringMatching(/already saved/i) }]);
});

test('drafts for other suppliers or other bill numbers do not block, and blank bill numbers are never matched', () => {
  existing = [
    { supplier: 's2', billNo: 'B-1' },
    { supplier: 's1', billNo: '' },
  ];
  const r = build([row(), row({ billNo: '' })]);
  existing = [];
  expect(r.errors).toEqual([]);
  expect(r.drafts).toHaveLength(2);
});

test('a bad quantity on a line-total row is reported once, not once per field', () => {
  const r = build([row({ costMode: 'total', cost: '50', qty: '0' })]);
  expect(r.errors).toHaveLength(1);
  expect(r.errors[0].message).toMatch(/quantity/i);
});
