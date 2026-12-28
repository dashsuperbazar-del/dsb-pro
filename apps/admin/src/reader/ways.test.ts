import { expect, test } from 'vitest';
import { fakePage, type Put } from './fakePage';
import { readBill } from './readBill';

// The ways a supplier's bill is written by hand, with random names and figures. The reader was once made to fit a few
// real bills and then misread others that it had always read right: whoever changes it sees that here.
const NAMES =
  'Badi,Papad,Hing Dana,Suji,Maida Fine,Besan,Poha Thick,Jeera,Elaichi,Kismis,Rin Bar,Vim Bar,Dettol,Harpic,Colgate,Agarbatti,Dhoop'.split(
    ',',
  );
const RATES = [5, 10, 12, 18, 25, 28, 35, 48, 60, 85, 95, 110, 165, 210, 260, 450, 640, 1210, 1450];

/** What stands on a line, with where each word starts, or ends (`to`); and what it comes to. */
type Word = [text: string | number, at: number] | [text: string | number, at: number, 'to'];
type Line = { words: Word[]; amount: number };
type Of = { name: string; q: number; r: number; pack: number; row: number; run: number };
const end = (n: string | number): Word => [n, 860, 'to'];
const ways: Record<string, (l: Of) => Line> = {
  'count, rate, amount in columns': ({ name, q, r }) => ({
    words: [[name, 60], [q, 440, 'to'], [r, 580, 'to'], end(q * r)],
    amount: q * r,
  }),
  'count with a unit': ({ name, q, r }) => ({
    words: [[name, 60], [`${q} pkt`, 380], [r, 620, 'to'], end(q * r)],
    amount: q * r,
  }),
  'boxes × pieces, the pieces, amount': ({ name, q, r, pack }) => ({
    words: [[`${name} ${q}x${pack}`, 60], [q * pack, 560, 'to'], end(q * pack * r)],
    amount: q * pack * r,
  }),
  'boxes × pieces, the pieces, rate, amount': ({ name, q, r, pack }) => ({
    words: [[`${name} ${q}x${pack}`, 60], [q * pack, 520, 'to'], [r, 640, 'to'], end(q * pack * r)],
    amount: q * pack * r,
  }),
  'count before the name': ({ name, q, r }) => ({
    words: [[`${q} ${name}`, 60], [r, 600, 'to'], end(q * r)],
    amount: q * r,
  }),
  'count @ rate': ({ name, q, r }) => ({
    words: [[`${name} ${q}@${r}`, 60], end(q * r)],
    amount: q * r,
  }),
  'gross, then net': ({ name, q, r }) => ({
    words: [[`${name} ${q}x${r}`, 60], [q * r, 640, 'to'], end(Math.round(q * r * 0.95))],
    amount: Math.round(q * r * 0.95),
  }),
  'net, then with the GST': ({ name, q, r }) => ({
    words: [[`${name} ${q}x${r}`, 60], [q * r, 640, 'to'], end(Math.round(q * r * 1.05))],
    amount: Math.round(q * r * 1.05),
  }),
  'boxes × pieces, the pieces, a small amount': ({ name, q, r, pack }) => ({
    words: [[`${name} ${q}x${pack}`, 60], [q * pack, 560, 'to'], end(20 + (r % 80))],
    amount: 20 + (r % 80),
  }),
  'gross, a discount, net': ({ name, q, r }) => ({
    words: [
      [`${name} ${q}x${r}`, 60],
      [q * r, 560, 'to'],
      ['10%', 610],
      end(Math.round(q * r * 0.9)),
    ],
    amount: Math.round(q * r * 0.9),
  }),
  'numbered lines': ({ name, q, r, row }) => ({
    words: [[`${row}. ${name}`, 60], [q, 480, 'to'], [r, 600, 'to'], end(q * r)],
    amount: q * r,
  }),
  'the sum so far beside every amount': ({ name, q, r, run }) => ({
    words: [
      [`${name} ${q}x${r}`, 60],
      [q * r, 640, 'to'],
      [run + q * r, 900, 'to'],
    ],
    amount: q * r,
  }),
  'the price on the pack first': ({ name, q, r }) => ({
    words: [
      [name, 60],
      [Math.round(r * 1.2), 440, 'to'],
      [q, 520, 'to'],
      [r, 640, 'to'],
      end(q * r),
    ],
    amount: q * r,
  }),
  'by weight': ({ name, q, r }) => ({
    words: [[`${name} ${q} kg x ${r}`, 60], end(q * r)],
    amount: q * r,
  }),
  'part of a kg': ({ name, q, r }) => ({
    words: [[name, 60], [q + 0.5, 460, 'to'], [r, 600, 'to'], end(Math.round((q + 0.5) * r))],
    amount: Math.round((q + 0.5) * r),
  }),
  'a size and a count': ({ name, q, r, pack }) => ({
    words: [[`${name} ${pack * 10}g x ${q}`, 60], end(q * r)],
    amount: q * r,
  }),
  'a name and an amount': ({ name, q, r }) => ({ words: [[name, 60], end(q * r)], amount: q * r }),
  'rate × count': ({ name, q, r }) => ({
    words: [[`${name} ${r}x${q}`, 60], end(q * r)],
    amount: q * r,
  }),
};
/** What stands under the goods, and what the bill comes to. */
const feet: ((sum: number) => { rows: [string, number][]; total: number | null })[] = [
  (sum) => ({ rows: [['Total', sum]], total: sum }),
  (sum) => ({ rows: [['', sum]], total: sum }),
  () => ({ rows: [], total: null }),
  (sum) => ({ rows: [['Total', sum], ['Freight', 50], ['G Total', sum + 50]], total: sum + 50 }), // prettier-ignore
  (sum) => ({ rows: [['Total', sum], ['Purana bal', 1200], ['Total', sum + 1200]], total: sum }), // prettier-ignore
  (sum) => ({ rows: [['Total', sum], ['Less', 20], ['Net', sum - 20]], total: sum - 20 }), // prettier-ignore
];

const about = {
  today: '2026-12-28',
  shopName: 'My Shop',
  parties: [],
  supplierId: null,
  supplierName: 'Zutra Traders',
  note: null,
};
/** The same figures every time. */
const chance = (seed: number) => {
  let s = seed;
  const next = () => (s = (s * 48271) % 2147483647) / 2147483647;
  return <T>(list: T[]) => list[Math.floor(next() * list.length)]!;
};

test.each(Object.keys(ways))('%s', (way) => {
  const pick = chance(way.length * 7919);
  for (let n = 0; n < 60; n++) {
    const put: Put[] = [['Date 27/12/26', 600, 90]];
    const names = [...NAMES];
    const amounts: number[] = [];
    const add = ([text, at, to]: Word, y: number) => {
      const t = String(text);
      put.push([t, to ? at - t.length * 16.5 : at, y]);
    };
    for (let row = 1; row <= 2 + (n % 6); row++) {
      const name = names.splice(names.indexOf(pick(names)), 1)[0]!;
      const run = amounts.reduce((a, b) => a + b, 0);
      const { words, amount } = ways[way]!({
        name,
        q: pick([1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 24]),
        r: pick(RATES),
        pack: pick([10, 12, 20, 24]),
        row,
        run,
      });
      words.forEach((w) => add(w, 150 + row * 70));
      amounts.push(amount);
    }
    const sum = amounts.reduce((a, b) => a + b, 0);
    const { rows, total } = feet[n % feet.length]!(sum);
    // Without a total nobody can say whether the 32 of "12x10  120  32" is the amount: it is named, not taken.
    if (way.endsWith('a small amount') && !rows.length) continue;
    // Under the last of the figures that go on in every line.
    const right = way.startsWith('the sum') ? 900 : 860;
    rows.forEach(([t, v], i) => {
      const y = 240 + (amounts.length + i) * 70;
      if (t) add([t, 380], y);
      add([v, right, 'to'], y);
    });
    const b = readBill([fakePage(put)], about, { items: [], bought: [], written: [] })!;
    const bill = put.map(([t]) => t).join(' | ');
    expect([(b.printed_total_paise ?? NaN) / 100, b.lines.map((l) => l.printed_line_total_paise! / 100)], bill) // prettier-ignore
      .toEqual([total ?? NaN, amounts]);
    expect(b.ai_note, bill).not.toMatch(/looks like|was read as|left out/);
  }
});
