import { expect, test } from 'vitest';
import { purchaseBillTotals } from '@dsb-pro/core';
import { billFromCards, emptyCard, type BillCard } from './billCards';
import { billTotals } from './billExtras';

// Owner, 23 Dec: a line total that does not divide into whole paise per unit is accepted. The bill the server
// stores must come to exactly what the typed totals come to, whatever the rounding of each rate.
const item = (id: string) =>
  ({ id, name: id, unit1: 'piece', unit2: null, unit3: null, conv1: null, conv2: null }) as never;
const line = (id: string, qty: string, price: string, o: Partial<BillCard> = {}): BillCard => ({
  ...emptyCard(),
  item: item(id),
  search: id,
  qty,
  price,
  costMode: 'total',
  ...o,
});
/** What the server computes from the request (core purchaseBillTotals = post_purchase_v2). */
const stored = (t: Extract<ReturnType<typeof billTotals>, { ok: true }>, charges = []) =>
  purchaseBillTotals({ lines: t.lines, discountPaise: t.discountPaise, charges });
const rounded = (paise: number) => Math.floor((paise + 50) / 100) * 100;

test('24 pieces for ₹1,250: the line is ready, shows what was typed, and the bill is ₹1,250', () => {
  const bill = billFromCards([line('A', '24', '1250')]);
  expect(bill.problems).toEqual([]);
  expect(bill.itemsTotalPaise).toBe(125000);
  expect(bill.lines[0]).toMatchObject({ unitPricePaise: 5208, wantPaise: 125000 });
  const t = billTotals(bill.lines, '', []);
  if (!t.ok) throw new Error(t.message);
  expect(t).toMatchObject({ totalPaise: 125000, roundOffPaise: 0, lineRoundingPaise: 0 });
  // The bill's own rupee rounding covers the 8 paise: nothing else is added.
  expect(t.discountPaise).toBe(0);
  expect(stored(t)).toMatchObject({ subtotalPaise: 124992, roundOffPaise: 8, totalPaise: 125000 });
});

test('when the paise add up to more than the rupee rounding covers, the exact difference is taken off', () => {
  // 1,000 pieces for ₹1,254: ₹1.25 each is ₹1,250 and ₹1.26 each is ₹1,260.
  const bill = billFromCards([line('A', '1000', '1254')]);
  const t = billTotals(bill.lines, '10', []);
  if (!t.ok) throw new Error(t.message);
  expect(t.totalPaise).toBe(124400);
  expect(t.lines[0]!.unitPricePaise).toBe(126);
  expect(t.lineRoundingPaise).toBe(600);
  expect(t.discountPaise).toBe(1000 + 600);
  expect(stored(t).totalPaise).toBe(124400);
});

test('discount and GST on the line are worked out on the typed total', () => {
  const bill = billFromCards([line('A', '24', '1250', { discount: '10', gst: '5' })]);
  expect(bill.lines[0]!.wantPaise).toBe(118125);
  const t = billTotals(bill.lines, '', []);
  if (!t.ok) throw new Error(t.message);
  expect(t.totalPaise).toBe(rounded(118125));
  expect(stored(t).totalPaise).toBe(t.totalPaise);
});

test('a total far from any whole-paise rate is still refused, never stored as a wrong cost', () => {
  for (const [qty, price] of [
    ['1000', '4'],
    ['1000000', '0.01'],
    ['1000', '12'],
  ] as const) {
    const bill = billFromCards([line('A', qty, price)]);
    expect(bill.lines).toEqual([]);
    expect(bill.problems[0]!.message).toContain('cannot be stored exactly');
  }
});

test('2,000 random bills: the stored bill always comes to the typed totals, and costs stay within a paisa', () => {
  let seed = 7;
  const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  let inexact = 0;
  let adjusted = 0;
  for (let i = 0; i < 2000; i++) {
    const cards = Array.from({ length: 1 + rnd(14) }, (_, k) => {
      const qty = [3, 6, 7, 12, 24, 30, 36, 48, 72, 144, 2.5, 0.75][rnd(12)]!;
      const rupee = Math.ceil(qty * (1 + rnd(300)));
      return line(`i${k}`, String(qty), rnd(4) ? String(rupee) : `${rupee}.${10 + rnd(89)}`, {
        ...(rnd(6) ? {} : { discount: String(rnd(20)) }),
        ...(rnd(6) ? {} : { gst: '5' }),
      });
    });
    const bill = billFromCards(cards);
    expect(bill.problems).toEqual([]);
    const t = billTotals(bill.lines, '', []);
    if (!t.ok) throw new Error(t.message);
    const s = stored(t);
    const typed = bill.lines.reduce(
      (sum, l) => sum + (l.wantPaise ?? purchaseBillTotals({ lines: [l] }).subtotalPaise),
      0,
    );
    expect(bill.itemsTotalPaise).toBe(typed);
    expect(t.totalPaise).toBe(rounded(typed));
    expect(s.totalPaise).toBe(t.totalPaise);
    expect(t.lineRoundingPaise).toBeGreaterThanOrEqual(0);
    t.lines.forEach((l, k) => {
      const up = l.unitPricePaise - bill.lines[k]!.unitPricePaise;
      expect(up === 0 || (up === 1 && bill.lines[k]!.wantPaise !== undefined)).toBe(true);
    });
    if (bill.lines.some((l) => l.wantPaise !== undefined)) inexact++;
    if (t.lineRoundingPaise) adjusted++;
  }
  expect(inexact).toBeGreaterThan(1000);
  expect(adjusted).toBeGreaterThan(10);
});

test('a bill with only exact lines is untouched', () => {
  const bill = billFromCards([line('A', '4', '100'), line('B', '3', '10', { costMode: 'unit' })]);
  const t = billTotals(bill.lines, '1.50', [{ label: 'Transport', amountPaise: 2000 }]);
  if (!t.ok) throw new Error(t.message);
  expect(bill.lines.every((l) => !('wantPaise' in l))).toBe(true);
  expect(t).toMatchObject({
    subtotalPaise: 13000,
    discountPaise: 150,
    lineRoundingPaise: 0,
    totalBeforeRoundOffPaise: 14850,
    roundOffPaise: 50,
    totalPaise: 14900,
  });
  expect(t.lines).toEqual(bill.lines);
});

// Review findings, 23 Dec.
test('a bill discount up to the typed total is accepted, also when the stored rates come to a little less', () => {
  const bill = billFromCards([line('A', '24', '1250')]);
  const t = billTotals(bill.lines, '1250', []);
  expect(t).toMatchObject({ ok: true, totalPaise: 0 });
  expect(billTotals(bill.lines, '1250.01', [])).toMatchObject({ ok: false });
});

test('the line that is furthest short gets the paisa, so each item keeps its own cost', () => {
  const bill = billFromCards([line('A', '5000', '2500.60'), line('B', '5000', '2524')]);
  const t = billTotals(bill.lines, '', []);
  if (!t.ok) throw new Error(t.message);
  expect(t.lines.map((l) => l.unitPricePaise)).toEqual([50, 51]);
  expect(t.totalPaise).toBe(502500);
});
