import { expect, test } from 'vitest';
import type { Item } from '@dsb-pro/adapters';
import {
  addLineAsCard,
  askItemAgain,
  asksUnit,
  billFromCards,
  cardDrafts,
  cardFromLine,
  cardsFromDraft,
  emptyCard,
  evaluateCard,
  isBlankCard,
  readInUnit,
  summarizeBill,
  switchCostMode,
  unitChoices,
  withItem,
  type BillCard,
  withCorrectedItem,
} from './billCards';
import { purchaseLineTotalPaise } from '@dsb-pro/core';

const A = { id: 'a', name: 'Item A', unit1: 'piece' } as Item;
const C = { id: 'c', name: 'Item C', unit1: 'box', unit2: 'pack', conv1: 12 } as unknown as Item;
const card = (over: Partial<BillCard>): BillCard => ({ ...emptyCard(), ...over });

test('a blank card is skipped; a started card must be complete', () => {
  expect(evaluateCard(emptyCard())).toEqual({ kind: 'blank' });
  expect(isBlankCard(card({ search: ' ' }))).toBe(true);
  expect(evaluateCard(card({ qty: '2' }))).toMatchObject({ kind: 'problem' });
  expect(evaluateCard(card({ item: A, qty: '2' }))).toEqual({
    kind: 'problem',
    message: 'Enter the cost per unit.',
  });
  expect(evaluateCard(card({ item: A, qty: '1.1234567', price: '1' }))).toMatchObject({
    kind: 'problem',
  });
  expect(evaluateCard(card({ item: A, qty: '2', price: 'abc' }))).toMatchObject({
    kind: 'problem',
  });
});

test('per unit: exact paise and exact amount', () => {
  expect(evaluateCard(card({ item: A, qty: '2.50', price: '10.50' }))).toEqual({
    kind: 'ok',
    line: { item: A, unitLevel: 1, qty: '2.5', unitPricePaise: 1050, discountBp: 0, gstBp: null },
    amountPaise: 2625,
    grossPaise: 2625,
  });
});

test('total: exact unit cost when there is one; otherwise the typed total stands and says so', () => {
  expect(
    evaluateCard(card({ item: C, unitLevel: 2, qty: '1.5', price: '30', costMode: 'total' })),
  ).toEqual({
    kind: 'ok',
    line: { item: C, unitLevel: 2, qty: '1.5', unitPricePaise: 2000, discountBp: 0, gstBp: null },
    amountPaise: 3000,
    grossPaise: 3000,
  });
  // Owner, 23 Dec: accepted with the nearest rate; wantPaise makes the bill come to the typed total.
  expect(evaluateCard(card({ item: A, qty: '3', price: '100', costMode: 'total' }))).toEqual({
    kind: 'ok',
    line: {
      item: A,
      unitLevel: 1,
      qty: '3',
      unitPricePaise: 3333,
      discountBp: 0,
      gstBp: null,
      wantPaise: 10000,
    },
    amountPaise: 10000,
    grossPaise: 10000,
  });
  expect(evaluateCard(card({ item: A, qty: '1000', price: '4', costMode: 'total' }))).toMatchObject(
    { kind: 'problem', message: expect.stringContaining('cannot be stored exactly') },
  );
});

test('a unit the item does not have is refused', () => {
  expect(evaluateCard(card({ item: A, unitLevel: 2, qty: '1', price: '1' }))).toMatchObject({
    kind: 'problem',
  });
  expect(unitChoices(C).map((u) => u.name)).toEqual(['box', 'pack']);
  expect(unitChoices(A).map((u) => u.name)).toEqual(['piece']);
});

test('switching per unit and total fills the other figure only when exact', () => {
  const unit = card({ item: A, qty: '3', price: '0.07' });
  const total = switchCostMode(unit, 'total');
  expect(total).toMatchObject({ costMode: 'total', price: '0.21' });
  expect(switchCostMode(total, 'unit')).toMatchObject({ costMode: 'unit', price: '0.07' });
  const inexact = card({ item: A, qty: '3', price: '100', costMode: 'total' });
  expect(switchCostMode(inexact, 'unit')).toMatchObject({ costMode: 'unit', price: '' });
});

test('bill totals add only complete cards and report started ones by position', () => {
  const bill = billFromCards([
    card({ item: A, qty: '2', price: '10.50' }),
    emptyCard(),
    card({ item: C, unitLevel: 2, qty: '1.5', price: '30', costMode: 'total' }),
    card({ item: A, qty: '1' }),
  ]);
  expect(bill.itemsTotalPaise).toBe(5100);
  expect(bill.lines.map((l) => l.item.id)).toEqual(['a', 'c']);
  expect(bill.problems).toEqual([{ index: 3, message: 'Enter the cost per unit.' }]);
});

test('cards round-trip a cart line exactly and tap-to-add fills a trailing empty card', () => {
  const line = { item: A, unitLevel: 1 as const, qty: '3', unitPricePaise: 7 };
  const c = cardFromLine(line);
  expect(evaluateCard(c)).toMatchObject({ kind: 'ok', line });
  const start = [emptyCard()];
  expect(addLineAsCard(start, line)).toHaveLength(1);
  expect(addLineAsCard([c], line)).toHaveLength(2);
});

test('old single-form drafts become cards: cart lines plus the half-typed form, edits applied in place', () => {
  const old = {
    cart: [
      { item: A, unitLevel: 1 as const, qty: '2', unitPricePaise: 100 },
      { item: C, unitLevel: 2 as const, qty: '1', unitPricePaise: 500 },
    ],
    lineItem: A,
    search: 'Item A',
    unitLevel: 1 as const,
    qty: '4',
    price: '1.25',
    costMode: 'unit' as const,
    editingLine: null,
  };
  expect(billFromCards(cardsFromDraft(old)).lines.map((l) => [l.item.id, l.qty])).toEqual([
    ['a', '2'],
    ['c', '1'],
    ['a', '4'],
  ]);
  const editing = cardsFromDraft({ ...old, editingLine: 0 });
  expect(editing).toHaveLength(2);
  expect(editing[0]).toMatchObject({ qty: '4', price: '1.25' });
  const fresh = cardsFromDraft({
    ...old,
    lineItem: null,
    search: '',
    qty: '',
    price: '',
    cart: [],
  });
  expect(fresh).toHaveLength(1);
  expect(isBlankCard(fresh[0]!)).toBe(true);
  const saved = cardDrafts(editing);
  expect(saved[0]).not.toHaveProperty('key');
  expect(cardsFromDraft({ ...old, cards: saved }).map((c) => c.qty)).toEqual(['4', '1']);
});

test('an old draft editing a cart line with a blank form keeps that cart line', () => {
  const cart = [
    { item: A, unitLevel: 1 as const, qty: '2', unitPricePaise: 100 },
    { item: C, unitLevel: 2 as const, qty: '1', unitPricePaise: 500 },
  ];
  const cards = cardsFromDraft({
    cart,
    lineItem: null,
    search: '',
    unitLevel: 1,
    qty: '',
    price: '',
    editingLine: 1,
  });
  expect(billFromCards(cards).lines).toEqual(
    cart.map((l) => ({ ...l, discountBp: 0, gstBp: null })),
  );
});

test('switching total and back keeps the unit cost typed, when it still makes the total exactly', () => {
  // 0.5 x 10.01 = 5.005 -> 5.01 stored; deriving from 5.01 alone would give 10.02.
  const unit = card({ item: A, qty: '0.5', price: '10.01' });
  const total = switchCostMode(unit, 'total');
  expect(total).toMatchObject({ costMode: 'total', price: '5.01' });
  expect(evaluateCard(total)).toMatchObject({ kind: 'ok', line: { unitPricePaise: 1001 } });
  expect(switchCostMode(total, 'unit')).toMatchObject({ costMode: 'unit', price: '10.01' });
  // A changed total no longer matches the kept cost, so the cost is derived from the new total.
  const edited = { ...total, price: '6' };
  expect(evaluateCard(edited)).toMatchObject({ kind: 'ok', line: { unitPricePaise: 1200 } });
  expect(switchCostMode(edited, 'unit')).toMatchObject({ price: '12.00' });
});

test('discount and GST: blank GST is null (price includes GST), 0 is "0% added", totals equal core', () => {
  const base = { item: A, qty: '20', price: '8.71' };
  const blank = evaluateCard(card(base));
  expect(blank).toMatchObject({
    kind: 'ok',
    line: { discountBp: 0, gstBp: null },
    amountPaise: 17420,
  });
  const zero = evaluateCard(card({ ...base, gst: '0' }));
  expect(zero).toMatchObject({ kind: 'ok', line: { gstBp: 0 }, amountPaise: 17420 });
  // Golden case shared with core and the server: 20 x 8.71 + 5% GST = 182.91.
  const five = evaluateCard(card({ ...base, gst: '5' }));
  expect(five).toMatchObject({
    kind: 'ok',
    line: { gstBp: 500 },
    amountPaise: 18291,
    grossPaise: 17420,
  });
  expect(five.kind === 'ok' && five.amountPaise).toBe(
    purchaseLineTotalPaise({ qty: '20', unitPricePaise: 871, gstBp: 500 }),
  );
  // 3 x 99.99, 10% off, 18% GST added = 318.57 (core golden 31857).
  expect(
    evaluateCard(card({ item: A, qty: '3', price: '99.99', discount: '10', gst: '18' })),
  ).toMatchObject({
    kind: 'ok',
    line: { discountBp: 1000, gstBp: 1800 },
    amountPaise: 31857,
  });
  expect(evaluateCard(card({ ...base, discount: '12.5' }))).toMatchObject({
    line: { discountBp: 1250 },
  });
  expect(evaluateCard(card({ ...base, discount: '101' }))).toMatchObject({
    kind: 'problem',
    message: expect.stringContaining('discount'),
  });
  expect(evaluateCard(card({ ...base, gst: '5.555' }))).toMatchObject({
    kind: 'problem',
    message: expect.stringContaining('GST'),
  });
  // A discount typed on an empty card makes it a started card.
  expect(evaluateCard(card({ discount: '5' }))).toMatchObject({ kind: 'problem' });
});

test('a different item drops discount and GST; a different unit keeps them; repeat copies them', () => {
  const c = { ...card({ item: C, qty: '1', price: '1', discount: '5', gst: '12' }) };
  expect(withItem(c, C, 2)).toMatchObject({ discount: '5', gst: '12', qty: '' });
  const other = withItem(c, A, 1);
  expect(other.discount).toBeUndefined();
  expect(other.gst).toBeUndefined();
  expect(
    cardFromLine({
      item: A,
      unitLevel: 1,
      qty: '1',
      unitPricePaise: 100,
      discountBp: 250,
      gstBp: 0,
    }),
  ).toMatchObject({ discount: '2.5', gst: '0' });
  expect(
    cardFromLine({
      item: A,
      unitLevel: 1,
      qty: '1',
      unitPricePaise: 100,
      discountBp: 0,
      gstBp: null,
    }),
  ).not.toHaveProperty('gst');
  // Total mode is the amount before discount and GST (old DSB "TOTAL COST").
  const t = switchCostMode(card({ item: A, qty: '2', price: '10', gst: '5' }), 'total');
  expect(t.price).toBe('20.00');
  expect(evaluateCard(t)).toMatchObject({ amountPaise: 2100 });
});

test('summarizeBill counts ready, not-ready (typed but not in the total) and empty rows', () => {
  const cards = [
    card({ item: A, qty: '2', price: '10' }), // ready
    card({ search: 'New thing', qty: '1', price: '5' }), // name typed, never saved: not ready
    emptyCard(), // empty
    card({ item: A, qty: '1', price: '' }), // no cost: not ready
    emptyCard(),
    card({ item: A, qty: '3', price: '1' }), // ready
  ];
  const bill = billFromCards(cards);
  expect(summarizeBill(bill, cards.length)).toEqual({
    ready: 2,
    notReady: 2,
    blank: 2,
    firstNotReady: 1,
  });
  // The total still holds exactly the ready rows.
  expect(bill.itemsTotalPaise).toBe(2000 + 300);
  expect(summarizeBill(billFromCards([emptyCard()]), 1)).toEqual({
    ready: 0,
    notReady: 0,
    blank: 1,
    firstNotReady: -1,
  });
});

test('a saved card that lost its item name shows the item name again', () => {
  const [restored] = cardsFromDraft({
    cards: [cardDrafts([card({ item: A, search: '', qty: '2', price: '10' })])[0]!],
    cart: [],
    lineItem: null,
    search: '',
    unitLevel: 1,
    qty: '',
    price: '',
    editingLine: null,
  });
  expect(restored).toMatchObject({ item: A, search: 'Item A', qty: '2', price: '10' });
});

test('an AI item: its figures decide the unit while they are there; once cleared, the unit asked for counts', () => {
  const proposed = { unit1: 'box', unit2: 'pack', conv1: '12', level: 2 as const };
  const ai = card({ search: 'Item C', unitLevel: 2, qty: '12', price: '230.5', proposed });
  expect(withItem(ai, C, 1)).toMatchObject({ unitLevel: 2, qty: '12', price: '230.5' });
  // "2 box 2300" said on the emptied card must never become 2 packs.
  expect(withItem({ ...ai, qty: '', price: '' }, C, 1)).toMatchObject({ unitLevel: 1 });
  // A pack count the owner corrected is the one compared with the listed item.
  const typed = { unit1: 'box', unit2: 'pack', conv1: '24', unit3: '', conv2: '' };
  expect(withItem({ ...ai, proposed: { ...proposed, typed } }, C, 1)).toMatchObject({ qty: '' });
  const fixed = { ...ai, proposed: { ...proposed, conv1: '10', typed: { ...typed, conv1: '12' } } };
  expect(withItem(fixed, C, 1)).toMatchObject({ unitLevel: 2, qty: '12' });
});

const plainItem = (over: Partial<Item>) =>
  ({
    id: 'v',
    name: 'Vim',
    unit1: 'ctn',
    unit2: null,
    unit3: null,
    conv1: null,
    conv2: null,
    ...over,
  }) as Item;

test('a corrected item keeps the quantity and rate with the unit they were typed in', () => {
  const card = { ...emptyCard(), item: plainItem({}), search: 'Vim', qty: '2', price: '820' };
  // "ctn" only becomes ctn of 144 pcs: still 2 ctn at 820.
  const pack = withCorrectedItem(card, plainItem({ unit2: 'pcs', conv1: 144 }));
  expect(pack).toMatchObject({ unitLevel: 1, qty: '2', price: '820' });
  // Typed in "pcs", and pcs becomes the small unit: 24 pcs must never become 24 ctn.
  const pcs = { ...card, item: plainItem({ unit1: 'pcs' }), qty: '24', price: '5' };
  const moved = withCorrectedItem(pcs, plainItem({ unit2: 'PCS', conv1: 144 }));
  expect(moved).toMatchObject({ unitLevel: 2, qty: '24', price: '5' });
  // The big unit's pack was wrong: 2 ctn stays 2 ctn.
  expect(
    withCorrectedItem({ ...card, item: plainItem({ unit2: 'pcs', conv1: 12 }) }, pack.item!),
  ).toMatchObject({ unitLevel: 1, qty: '2', price: '820' });
  // "piece" and "pcs" are one unit.
  const word = { ...card, item: plainItem({ unit1: 'piece' }), qty: '288' };
  expect(withCorrectedItem(word, plainItem({ unit2: 'pcs', conv1: 144 }))).toMatchObject({
    unitLevel: 2,
    qty: '288',
  });
  // The unit is gone: 288 pieces must never become 288 boxes at the piece's rate.
  expect(withCorrectedItem(word, plainItem({ unit1: 'box' }))).toMatchObject({
    unitLevel: 1,
    qty: '',
    price: '',
  });
});

test('sale prices typed on the line stay only while every unit is where it was', () => {
  const sale = { level: 1 as const, retail: '10' };
  const card = { ...emptyCard(), item: plainItem({ unit1: 'pcs' }), qty: '1', price: '5', sale };
  expect(withCorrectedItem(card, plainItem({ unit1: 'pcs', name: 'Vim Bar' })).sale).toBe(sale);
  expect(withCorrectedItem(card, plainItem({ unit2: 'pcs', conv1: 12 })).sale).toBeUndefined();
  // The same names with another pack: a carton's price is not the new carton's.
  const ctn = plainItem({ unit2: 'pcs', conv1: 12 });
  expect(
    withCorrectedItem({ ...card, item: ctn }, plainItem({ unit2: 'pcs', conv1: 24 })).sale,
  ).toBeUndefined();
});

test('a line whose paper figures were in a unit that is gone waits for the owner again', () => {
  const read = { text: 'Vim 288', qty: '288', price: '4', totalPaise: null };
  const card = readInUnit(
    { ...emptyCard(), item: plainItem({ unit1: 'pcs' }), read } as BillCard,
    1,
  );
  expect(card.qty).toBe('288');
  const box = withCorrectedItem(card, plainItem({ unit1: 'box' }));
  expect([box.qty, box.price, box.read?.qty]).toEqual(['', '', '288']);
  const pack = withCorrectedItem(card, plainItem({ unit1: 'box', unit2: 'pkt', conv1: 6 }));
  expect([pack.qty, asksUnit(pack)]).toEqual(['', true]);
});

test('a saved line whose item is gone asks for the item and keeps its figures beside it, in their unit', () => {
  const pack = plainItem({ unit2: 'pcs', conv1: 12 });
  const typed = { ...emptyCard(), item: pack, unitLevel: 2 as const, qty: '24', price: '5' };
  const asked = askItemAgain({ ...typed, sale: { level: 2 as const, retail: '10' } });
  expect(asked).toMatchObject({ item: null, qty: '', price: '', search: pack.name });
  expect(asked.sale).toBeUndefined();
  expect(asked.read).toMatchObject({ text: `${pack.name}, 24 pcs`, qty: '24', price: '5' });
  expect(evaluateCard(asked).kind).toBe('problem');
  // The corrected item: 24 of what? is asked, never guessed as 24 ctn.
  const picked = withItem(asked, plainItem({ unit2: 'pcs', conv1: 144 }));
  expect([asksUnit(picked), picked.qty]).toEqual([true, '']);
  expect(readInUnit(picked, 2)).toMatchObject({ unitLevel: 2, qty: '24', price: '5' });
  // One unit, and not the one it was typed in: nothing goes on the line by itself.
  expect(withItem(asked, plainItem({ unit1: 'box' })).qty).toBe('');
  expect(withItem(asked, plainItem({ unit1: 'pcs' })).qty).toBe('24');
  // A typed amount stays the amount.
  const total = askItemAgain({ ...typed, price: '120.50', costMode: 'total' as const });
  expect(total.read).toMatchObject({ price: '', totalPaise: 12050 });
  expect(askItemAgain({ ...emptyCard(), item: pack }).read).toBeUndefined();
  // A line from a photo that still waited for its unit keeps the paper's figures and its strip.
  const read = { text: 'Vim 20', qty: '20', price: '140', totalPaise: 280000 };
  const strip = { page: 1, top: 10, bottom: 14 };
  const waited = askItemAgain({ ...emptyCard(), item: pack, read: { ...read, strip } });
  expect(waited.read).toMatchObject({ ...read, strip, changed: true, otherUnit: true });
  expect(asksUnit(withItem(waited, plainItem({ unit2: 'pcs', conv1: 144 })))).toBe(true);
  // "288, ₹5" said aloud without a unit, beside "2 ctn" on the paper: never 288 ctn on the corrected item.
  const said = { qty: '288', price: '5', costMode: 'unit' as const };
  const spoken = askItemAgain({
    ...emptyCard(),
    item: pack,
    read: { ...read, text: 'Vim 2 ctn', qty: '2', said },
  });
  const ctn = withItem(spoken, plainItem({ unit1: 'ctn' }));
  expect([ctn.qty, ctn.price]).toEqual(['', '']);
  expect(ctn.read).toMatchObject({ state: 'own' });
});

// 0110: an item billed in a group. Its shelf count goes with the bill, once, and changes nothing in it.
const M = {
  id: 'm',
  name: 'Butter biscuit',
  unit1: 'PKT',
  unit2: 'PC',
  conv1: 12,
  group_id: 'g',
} as unknown as Item;
const shelf = (pkt: string, pc: string, all?: true) => ({
  boxes: [
    { per: 12, text: pkt },
    { per: 1, text: pc },
  ],
  at: 5,
  ...(all ? { all } : {}),
});
test('left on the shelf: packets and pieces add up; a count with the delivery has it taken off', () => {
  const line = { item: M, unitLevel: 1 as const, qty: '10', price: '48' };
  const of = (left: BillCard['left'], more: Partial<BillCard> = {}) =>
    billFromCards([card({ ...line, left, ...more })]);
  expect(of(shelf('2', '6')).lines[0]).toMatchObject({ leftBefore: '30', leftAt: 5 });
  expect(of(shelf('12', '6', true)).lines[0]).toMatchObject({ leftBefore: '30' });
  expect(of(shelf('', '0')).lines[0]).toMatchObject({ leftBefore: '0' }); // empty shelf
  expect(of(shelf('', '')).lines[0]).not.toHaveProperty('leftBefore'); // nothing typed
  expect(of(undefined).lines[0]).not.toHaveProperty('leftBefore');
  // Fewer counted than the delivery alone: a slip, said on its item.
  expect(of(shelf('2', '', true)).problems).toHaveLength(1);
  expect(of(shelf('2x', '')).problems).toHaveLength(1);
});
test('the same item on two lines: one count, against all of the delivery', () => {
  const two = billFromCards([
    card({ item: M, unitLevel: 1, qty: '10', price: '48', left: shelf('13', '', true) }),
    card({ item: M, unitLevel: 2, qty: '12', price: '4', left: shelf('1', '') }),
  ]);
  // 156 counted, 120 + 12 came.
  expect(two.lines.map((l) => l.leftBefore)).toEqual(['24', undefined]);
});
test('a count is dropped with its item, and never sent for an item billed by its own name', () => {
  const counted = card({ item: M, unitLevel: 1, qty: '10', price: '48', left: shelf('2', '') });
  expect(withItem(counted, C).left).toBeUndefined();
  expect(askItemAgain(counted).left).toBeUndefined();
  const alone = { ...counted, item: { ...M, group_id: null } as Item };
  expect(billFromCards([alone]).lines[0]).not.toHaveProperty('leftBefore');
});
