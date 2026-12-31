import { expect, test } from 'vitest';
import { fakePage, type Put } from './fakePage';
import type { Known } from './names';
import { readBill } from './readBill';

// Quick writing with the count in front ("3 ky Suji"), the owner's own word behind the amount, and the day without its
// stroke. Seen on a real bill on 31 December, where every amount was read and no line was of any use.
const about = { today: '2026-12-28', shopName: 'My Shop', parties: [], supplierId: 'z', supplierName: null, note: null }; // prettier-ignore
const none: Known = { items: [], bought: [], written: [] };
/** Lines of [writing, amount, word behind it], with the sum under them. */
const paper = (
  lines: [string, number, string?][],
  { head = [], sure = 0.75, foot = [] }: { head?: Put[]; sure?: number; foot?: string[] } = {},
) => {
  const put = [...head];
  lines.forEach(([t, amount, beside], i) => {
    put.push([t, 60, 200 + i * 70, { sure }], [String(amount), 600, 200 + i * 70]);
    if (beside) put.push([beside, 760, 200 + i * 70, { sure }]);
  });
  let y = 200 + lines.length * 70;
  put.push([String(lines.reduce((n, l) => n + l[1], 0)), 600, y]);
  for (const f of foot) put.push([f, 600, (y += 70)]);
  return fakePage(put);
};
const read = (page: ReturnType<typeof paper>, known = none) => readBill([page], about, known)!;
const counts = (page: ReturnType<typeof paper>) =>
  read(page).lines.map((l) => (l.flags.includes('qty_unclear') ? null : l.qty));

const quick: [string, number, string?][] = [
  ['5 pres Badi lal', 245],
  ['3 ky Suji', 120],
  ['314 Maida fin', 126],
  ['1 K Hing dna', 215],
  ['ikg Poha thik', 145],
  ['4 puds Rang pila', 84],
];

test('a count in front of the name, in quick writing', () => {
  const b = read(paper(quick));
  expect(b.lines.map((l) => l.qty)).toEqual([5, 3, 3, 1, 1, 4]);
  expect(b.lines.map((l) => l.source_text)).toEqual([
    'Badi lal 5 pkt',
    'Suji 3 kg',
    'Maida fin 3 kg',
    'Hing dna 1 kg',
    'Poha thik 1 kg',
    'Rang pila 4 pudi',
  ]);
  // Read from the shape of the writing: the owner compares each.
  for (const l of b.lines) {
    expect(l.flags).toContain('check');
    expect(l.flags).not.toContain('qty_unclear');
  }
  expect(b.printed_total_paise).toBe(93500);
});

test('only where the bill is written that way, and where the amount divides by it', () => {
  // One such line among others: it may be a name.
  expect(counts(paper([['5 pres Badi', 245], ['Suji 3 kg', 120], ['Maida 2 kg', 90]]))[0]).toBe(null); // prettier-ignore
  // 100 is no fair price for three.
  expect(counts(paper([['3 ky Suji', 100], ['2 kg Maida', 90], ['4 kg Besan', 400]]))[0]).toBe(null); // prettier-ignore
  // 314 of them, or the amount goes with both: not 3 kg.
  const both = read(
    paper([
      ['310 Suji', 930],
      ['2 kg Maida', 90],
      ['4 kg Besan', 400],
    ]),
  );
  expect(both.lines[0]!.qty === 3 && !both.lines[0]!.flags.includes('qty_unclear')).toBe(false);
  // 314 at ₹3, or 3 kg at ₹314.
  expect(counts(paper([['314 Suji', 942], ['2 kg Maida', 90], ['4 kg Besan', 400]]))[0]).toBe(null); // prettier-ignore
  // Three of seven lines are written that way, and one of two.
  const seven: [string, number][] = [['3 ky Suji', 120], ['2 kg Maida', 90], ['4 kg Besan', 400], ['Badi lal', 30], ['Hing dana', 40], ['Poha tha', 60], ['Kaju tuk', 70]]; // prettier-ignore
  expect(counts(paper(seven))[0]).toBe(null);
  expect(counts(paper([['3 ky Suji', 120], ['Badi lal', 90]]))[0]).toBe(null); // prettier-ignore
  // Without a name behind it, what looks like a unit may be the name.
  const bare = read(paper([['5 pres', 245], ['3ky', 120], ['2 kg Maida', 90], ['4 kg Besan', 400]])); // prettier-ignore
  expect(bare.lines.slice(0, 2).map((l) => l.source_text)).toEqual(['pres 5', 'ky 3']);
  // The unit is clear, the count is not, and the amount does not divide by it.
  const seven7 = read(paper([['7 pkt Badi', 100], ['2 kg Maida', 90], ['4 kg Besan', 400]], { sure: 0.7 })); // prettier-ignore
  expect(seven7.lines.map((l) => l.flags.includes('qty_unclear'))).toEqual([true, false, false]);
  // No kilos on the bill: 214 is no 2 kg.
  expect(counts(paper([['214 Suji', 640], ['2 pkt Maida', 90], ['4 pkt Besan', 400]]))[0]).toBe(null); // prettier-ignore
});

test('names that begin with a figure keep it', () => {
  const b = read(
    paper([['2 Kit Kat', 40], ['5 Star chok', 100], ['3 Roses tea', 90], ['7 Up botl', 80]], { sure: 0.97 }), // prettier-ignore
  );
  for (const l of b.lines) expect(l.source_text).not.toMatch(/\b(?:kg|pkt|pcs|pudi)\b/);
});

test('the word of the line above is not put in front of a name that has its own', () => {
  const b = read(
    paper([
      ['Suji 3 kg', 120],
      ['1 K Hing dna', 215],
      ['Besan 4 kg', 400],
    ]),
  );
  expect(b.lines[1]!.source_text).not.toContain('Suji');
  expect(b.lines[1]!.source_text).toContain('Hing dna');
});

const item = (id: string, name: string) => ({ id, name, units: [{ level: 1 as const, name: 'Kg' }] }); // prettier-ignore
const shop: Known = {
  items: [item('sj', 'Suji Rawa'), item('md', 'Maida Fine'), item('hg', 'Hing Dana'), item('ph', 'Poha Thick')], // prettier-ignore
  bought: [],
  written: [],
};

test("the owner's own word behind the amount says which item it is", () => {
  const b = read(
    paper([
      ['3 ky sxoRp', 120, 'suji rawa'],
      ['2 kg Mqihz', 90, 'maida fine'],
      ['4 kg Besan', 400],
    ]),
    shop,
  );
  expect(b.lines[0]!.item_id).toBe('sj');
  expect(b.lines[1]!.item_id).toBe('md');
  // Not read on the line itself: to be compared.
  expect(b.lines[0]!.flags).toContain('check');
  expect(b.lines[0]!.source_text).toBe('sxoRp 3 kg (suji rawa)');
});

test('another item behind the amount than the one on the line: the owner compares', () => {
  // Both at the price of the last time, so each name alone would be certain.
  const known: Known = { ...shop, bought: ['sj', 'ph'].map((itemId) => ({ itemId, partyId: 'z', level: 1, paise: 4000 })) }; // prettier-ignore
  const line = (beside?: string, name = 'Suji Rawa 3 kg') =>
    read(paper([[name, 120, beside], ['Besan 4 kg', 400]], { sure: 0.97 }), known).lines[0]!; // prettier-ignore
  expect(line()).toMatchObject({ item_id: 'sj', flags: [] });
  expect(line('suji rawa')).toMatchObject({ item_id: 'sj', flags: [] });
  expect(line('poha thick')).toMatchObject({ item_id: 'sj', flags: ['check'] });
  // The same where the name on the line is not word for word that of the item.
  expect(line(undefined, 'Suji Rava 3 kg').item_id).toBe('sj');
  expect(line('poha thick', 'Suji Rava 3 kg')).toMatchObject({ item_id: 'sj', flags: ['check'] });
});

test('"paid" behind an amount is no name', () => {
  for (const w of ['paid', 'cash', 'baki', 'Total']) {
    const b = read(paper([['Suji Rawa 3 kg', 120, w], ['Besan 4 kg', 400]], { sure: 0.97 }), shop); // prettier-ignore
    expect(b.lines[0]!.source_text).toBe('Suji Rawa 3 kg');
  }
});

test('what was remembered from a posted bill holds that word too', () => {
  const known: Known = {
    ...shop,
    written: [{ partyId: 'z', text: '2 Kg Choti rjm - 640 (raajma)', itemId: 'ph', level: 1 }],
  };
  const b = read(paper([['3 ky xqTrn', 1230, 'raajma'], ['2 kg Zzik', 90], ['4 kg Besan', 400]]), known); // prettier-ignore
  expect(b.lines[0]!.item_id).toBe('ph');
});

test('the day without its stroke, beside other writing at the head', () => {
  const head: Put[] = [
    ['M/S', 60, 60],
    ['mono', 200, 60],
    ['2712', 800, 60],
  ];
  const b = read(paper(quick, { head, foot: ['2711L'] }));
  expect(b.bill_date).toBe('2026-12-27');
  expect(b.ai_note).toContain('"2712" is taken as the date');
  // The same day once more under the total is no figure of the bill.
  expect(b.ai_note).not.toContain('2711L');
  // An old one is a number like any other.
  const old = read(
    paper(quick, {
      head: [
        ['M/S', 60, 60],
        ['1012', 800, 60],
      ],
    }),
  );
  expect(old.bill_date).toBeUndefined();
});

test('2712 rupees are no day, and what stands below a sum that does not agree is told', () => {
  // A line above the ones that add up.
  const line: Put[] = [['Kaju tukda', 60, 130], ['2712', 600, 130]]; // prettier-ignore
  const above = read(paper(quick, { head: line }));
  expect(above.bill_date).toBeUndefined();
  expect(above.ai_note).toContain('Kaju tukda');
  const day: Put[] = [['M/S', 60, 60], ['mono', 200, 60], ['2712', 800, 60]]; // prettier-ignore
  const b = readBill([fakePage([...day, ['Badi 5 kg', 60, 200], ['245', 600, 200], ['Suji 3 kg', 60, 270], ['120', 600, 270], ['Total', 300, 340], ['999', 600, 340], ['2711L', 600, 410]])], about, none)!; // prettier-ignore
  expect(b.bill_date).toBe('2026-12-27');
  expect(b.ai_note).toContain('2711L');
});

test('nothing of use on most lines: it waits for Claude, though the amounts add up', () => {
  expect(read(paper(quick)).poor).toBe(true);
  // Read clearly, new names are of use.
  expect(read(paper(quick, { sure: 0.97 })).poor).toBeUndefined();
  // Known goods too.
  const b = read(paper([['3 ky sxoRp', 120, 'suji rawa'], ['2 kg Mqihz', 90, 'maida fine'], ['4 kg Bqsxn', 400]]), shop); // prettier-ignore
  expect(b.poor).toBeUndefined();
});

test('a line left out because the rest adds up is told, also one called "7 Up"', () => {
  // The 40 of the last line was read as a 90: without the first line the sum agrees all the same.
  const b = readBill(
    [fakePage([['7 Up', 60, 200], ['50', 616, 200], ['Kismis', 60, 270], ['360', 600, 270], ['Parle Ji', 60, 340], ['3120', 590, 340], ['Maida Fine', 60, 410], ['90', 616, 410], ['Total', 300, 480], ['3570', 590, 480]])], // prettier-ignore
    about,
    none,
  )!;
  const all = b.lines.length === 4;
  expect(all || /7 Up/.test(b.ai_note!)).toBe(true);
});
