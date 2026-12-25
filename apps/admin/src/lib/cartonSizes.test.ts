import type { Item } from '@dsb-pro/adapters';
import { expect, test, vi } from 'vitest';
vi.mock('./routeSnapshot', () => ({}));
import {
  evaluateCard,
  hasSizes,
  lineUnitName,
  packOf,
  askItemAgain,
  pickPack,
  pickUnit,
  sentPack,
  settledPack,
  sizedItem,
  startPack,
  withCorrectedItem,
  withItem,
  dropItem,
  cardDrafts,
  type BillCard,
} from './billCards';
import { draftVersion } from './purchaseDraft';
import { itemsToCsv } from './itemExport';
import { cartonCount, sizeStock, stockWords } from './cartonSizes';
import { lastCosts } from './itemView';

// Owner, 25 Dec 2026: Parle G came in cartons of 120; the new ones hold 144. Both are one item.
const parle = {
  id: 'p',
  name: 'Parle G',
  unit1: 'CTN',
  unit2: 'PC',
  unit3: null,
  conv1: 120,
  conv2: null,
} as unknown as Item;
const kg = { ...parle, unit1: 'Kg', unit2: 'g', conv1: 1000 } as Item;
const sizes = [
  { pack: 120, pieces: 240, newest: false },
  { pack: 144, pieces: 144, newest: true },
];
const card = (more: Partial<BillCard> = {}): BillCard => ({
  key: 'k',
  item: parle,
  search: 'Parle G',
  unitLevel: 1,
  qty: '1',
  price: '600',
  costMode: 'unit',
  ...more,
});
const line = (c: BillCard) => {
  const r = evaluateCard(c);
  if (r.kind !== 'ok') throw new Error(JSON.stringify(r));
  return r.line;
};

test('a size is sent only for a big unit, and only when it is not the own size', () => {
  expect(line(card({ pack: 144 })).pack).toBe(144);
  expect(line(card({ pack: 120 }))).not.toHaveProperty('pack');
  expect(line(card())).not.toHaveProperty('pack');
  // Bought by the piece: the carton chosen a moment ago is not on this line.
  expect(line(card({ pack: 144, unitLevel: 2 }))).not.toHaveProperty('pack');
  expect(sentPack({ ...parle, unit2: null } as Item, 1, 144)).toEqual({});
});
test('a line starts in the size this supplier sent last, else in the size bought last', () => {
  expect(startPack(parle, sizes)).toBe(144);
  expect(startPack(parle, sizes, { unitLevel: 1, conv1: 120 })).toBe(120);
  expect(startPack(parle, sizes, { unitLevel: 2, conv1: 120 })).toBe(144);
  // Not known, or one size only: the line stays without one, which is the item's own.
  expect(startPack(parle, undefined)).toBeUndefined();
  expect(startPack(parle, undefined, { unitLevel: 1, conv1: 120 })).toBeUndefined();
  expect(startPack(parle, undefined, { unitLevel: 1, conv1: 144 })).toBe(144);
  expect(startPack(kg, sizes)).toBeUndefined();
});
test('a measure is not a carton', () => {
  expect([hasSizes(parle), hasSizes(kg)]).toEqual([true, false]);
  for (const unit1 of ['KG', 'Kgs', 'Ltr', 'dozen', 'Dz'])
    expect([unit1, hasSizes({ ...parle, unit1 } as Item)]).toEqual([unit1, false]);
});
test('the size leaves with its item and its units, and stays in a saved draft', () => {
  const other = { ...parle, id: 'q', name: 'Tiger' } as Item;
  expect(withItem(card({ pack: 144 }), other, 1).pack).toBeUndefined();
  expect(withItem(card({ pack: 144 }), parle, 2).pack).toBe(144);
  expect(dropItem(card({ pack: 144 }), 'par').pack).toBeUndefined();
  expect(withCorrectedItem(card({ pack: 144 }), { ...parle, conv1: 100 }).pack).toBeUndefined();
  expect(withCorrectedItem(card({ pack: 144 }), { ...parle, name: 'Parle-G' }).pack).toBe(144);
  // PC is only written another way: 2 cartons of 144 are not 2 of 120.
  expect(withCorrectedItem(card({ pack: 144 }), { ...parle, unit2: 'PCS' }).pack).toBe(144);
  expect(withCorrectedItem(card({ pack: 144 }), { ...parle, unit2: null, conv1: null }).pack).toBe(
    undefined,
  );
  expect(cardDrafts([card({ pack: 144 })])[0]!.pack).toBe(144);
});
test('figures are shown for the carton of the line, and its unit says so', () => {
  expect(packOf(parle, 144)).toBe(144);
  expect(packOf(parle, undefined)).toBe(120);
  expect(sizedItem(parle, 144).conv1).toBe(144);
  expect(parle.conv1).toBe(120);
  expect(lineUnitName(parle, 1, 144)).toBe('CTN of 144 PC');
  expect(lineUnitName(parle, 1, 120)).toBe('CTN');
  expect(lineUnitName(parle, 2, 144)).toBe('PC');
});

test('the stock is shown per size, never when the split and the stock disagree', () => {
  expect(sizeStock(parle, 384, sizes).map((s) => [s.pack, s.text])).toEqual([
    [120, '2 CTN of 120'],
    [144, '1 CTN of 144'],
  ]);
  expect(sizeStock(parle, 383, sizes)).toEqual([]);
  expect(sizeStock(parle, null, sizes)).toEqual([]);
  expect(sizeStock(parle, 384, undefined)).toEqual([]);
  // The old size ran out: what is left is not in the item's own size, so it is still said.
  const left = [
    { pack: 144, pieces: 150, newest: true },
    { pack: 120, pieces: 0, newest: false },
  ];
  expect(sizeStock(parle, 150, left).map((s) => s.text)).toEqual(['1 CTN of 144 + 6 PC']);
  const opened = [
    { pack: 120, pieces: 96, newest: false },
    { pack: 144, pieces: 288, newest: true },
  ];
  expect(stockWords(parle, 384, opened)).toBe('96 PC from a CTN of 120 · 2 CTN of 144');
  // The new size ran out: one own size again.
  const own = [
    { pack: 120, pieces: 130, newest: false },
    { pack: 144, pieces: 0, newest: true },
  ];
  expect(sizeStock(parle, 130, own)).toEqual([]);
});
test('a count of full cartons keeps the stock: the rest is loose from the carton in use', () => {
  const rows = (a: string, b: string) => [
    { pack: 120, cartons: a },
    { pack: 144, cartons: b },
  ];
  expect(cartonCount(parle, 384, rows('1', '1'))).toEqual({
    sizes: [
      { pack: 120, pieces: 240 },
      { pack: 144, pieces: 144 },
    ],
    loose: 120,
  });
  expect(cartonCount(parle, 384, rows('', '2'))).toMatchObject({ loose: 96 });
  expect(cartonCount(parle, 384, rows('2', '2'))).toMatchObject({
    problem: expect.stringMatching(/528 PC, but the stock is 384/),
  });
  expect(cartonCount(parle, 384, rows('1.5', '0'))).toHaveProperty('problem');
  // Three units: 1 box = 12 strip = 120 tablets.
  const box = { unit1: 'Box', unit2: 'Strip', unit3: 'Tab', conv2: 10 };
  expect(cartonCount(box, 250, [{ pack: 12, cartons: '2' }])).toMatchObject({
    sizes: [{ pack: 12, pieces: 250 }],
    loose: 10,
  });
});
test('the last cost of a carton of 144 is not the cost of 120 pieces', () => {
  // ₹720 for 144 is ₹5 a piece, so ₹600 for the item's own carton.
  const at = lastCosts(parle, { unitLevel: 1, costPaise: 72000, per: 144 });
  expect(at.map((c) => [c.unit, c.paise])).toEqual([
    ['CTN', 60000],
    ['PC', 500],
  ]);
  expect(lastCosts(parle, { unitLevel: 1, costPaise: 60000, per: 120 })[0]!.paise).toBe(60000);
});

test('which size a line without one gets', () => {
  const known = [
    { pack: 144, pieces: 144, newest: true },
    { pack: 120, pieces: 240, newest: false },
  ];
  // Nothing typed: the size bought last.
  expect(settledPack(card({ qty: '', price: '' }), known)).toBe(144);
  // Figures typed under the item's own size keep it, also after the sizes are known: an old draft, a refused bill.
  expect(settledPack(card({ qty: '2', price: '600' }), known)).toBe(120);
  expect(settledPack(card({ qty: '2', price: '600' }), undefined)).toBe(120);
  // Read from paper, spoken or from a batch: nobody saw a size yet.
  const read = card({ qty: '2', price: '720', packOpen: true });
  expect(settledPack(read, undefined)).toBeUndefined();
  expect(settledPack(read, known)).toBe(144);
  // Never one that has a size, and never a small unit.
  expect(settledPack(card({ pack: 120, packOpen: true }), known)).toBeUndefined();
  expect(settledPack(card({ unitLevel: 2, qty: '5' }), known)).toBeUndefined();
});
test('putting an item on a line leaves its size open, also in a saved draft; the same item again does not', () => {
  const blank = { ...card(), item: null, search: '', qty: '2', price: '' };
  const put = withItem(blank, parle, 1);
  expect(put.packOpen).toBe(true);
  expect(cardDrafts([put])[0]).toMatchObject({ packOpen: true });
  expect(withItem(card({ qty: '2' }), parle, 1)).not.toHaveProperty('packOpen');
  expect(dropItem(put, 'x').packOpen).toBeUndefined();
});
test('an item asked for again keeps the carton size its figures were typed in', () => {
  const again = askItemAgain(card({ qty: '2', price: '600', pack: 144 }));
  expect(again.read).toMatchObject({ text: 'Parle G, 2 CTN of 144 PC', qty: '2', price: '600' });
  const saved = { ...cardDrafts([{ ...again, key: 'k' }])[0]!, key: 'k' };
  // Its own size was changed to 150 meanwhile, and the last bill was of 160.
  const now = { ...parle, id: 'p2', conv1: 150 } as Item;
  const put = pickUnit(withItem(saved, now, 1), 1);
  expect(put).toMatchObject({ pack: 144, qty: '2', price: '600' });
  expect(settledPack(put, [{ pack: 160, newest: true }])).toBeUndefined();
  // Typed under the own size: that one, by number.
  const own = askItemAgain(card({ qty: '2' }));
  expect(own.read!.text).toBe('Parle G, 2 CTN of 120 PC');
  expect(withItem(own, now, 1).pack).toBe(120);
  // The size was never shown, or the item has no such unit: nothing to keep.
  expect(withItem(askItemAgain(card({ packOpen: true })), now, 1)).toMatchObject({
    packOpen: true,
  });
  expect(withItem(again, { ...now, unit2: 'Box' } as Item, 1).pack).toBeUndefined();
  expect(askItemAgain(card({ unitLevel: 2, pack: 144 })).read!.text).toBe('Parle G, 1 PC');
});
test('a draft with a carton size of its own is one an older app refuses', () => {
  expect(draftVersion([card(), card({ pack: 120 }), card({ pack: 144, unitLevel: 2 })])).toBe(2);
  expect(draftVersion([card(), card({ pack: 144 })])).toBe(3);
  expect(draftVersion([askItemAgain(card({ pack: 144 }))])).toBe(3);
});
test('a rate suggested for one size does not stay on another; a typed one does', () => {
  const s = card({ pack: 144, price: '720', suggested: { date: '2026-12-01', price: '720' } });
  expect(pickPack(s, 120)).toMatchObject({ pack: 120, price: '', suggested: undefined });
  expect(pickPack(s, 144)).toMatchObject({ pack: 144, price: '720', suggested: s.suggested });
  expect(pickPack({ ...s, price: '725' }, 120)).toMatchObject({ pack: 120, price: '725' });
});
test("the CSV gives the cost of a carton of 144 for the item's own units", () => {
  const csv = itemsToCsv(
    [{ ...parle, sku: null, tax_rate_bp: 0 }],
    [
      { item_id: parle.id, kind: 'retail', unit_level: 1, price_paise: 66000 },
      { item_id: parle.id, kind: 'retail', unit_level: 2, price_paise: 600 },
      { item_id: parle.id, kind: 'cost_last', unit_level: 1, price_paise: 72000, per: 144 },
    ],
    { includeCost: true },
  ).split('\r\n');
  expect(csv[1]).toContain('CTN,660.00,,600.00');
  expect(csv[2]).toContain('PC,6.00,,5.00');
});
