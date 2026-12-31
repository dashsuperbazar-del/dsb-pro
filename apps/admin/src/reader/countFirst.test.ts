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

const counted = (page: ReturnType<typeof paper>, known = none) =>
  read(page, known).lines.map((l) => [l.qty, l.source_text, l.item_id ?? null, l.flags.join(' ')]);
const sold: Known = {
  items: [item('hg', 'Hing'), item('lg', 'LG Hing'), item('co', 'Cola'), item('kc', 'K Cola'), item('oi', 'Oil'), item('dr', 'Dr Oil'), item('ri', 'Rin Soap')], // prettier-ignore
  bought: [{ itemId: 'ri', partyId: 'z', level: 1, paise: 375 }],
  written: [],
};

test('what a name of the shop begins with is no unit, however badly it was read', () => {
  for (const [name, id] of [
    ['LG Hing', 'lg'],
    ['K Cola', 'kc'],
    ['Dr Oil', 'dr'],
  ] as const)
    // prettier-ignore
    for (const sure of [0.7, 0.8, 0.97]) {
      const b = counted(paper([[`5 ${name}`, 250], ['2 kg Suji', 90], ['4 kg Besan', 400]], { sure }), sold); // prettier-ignore
      expect([name, sure, b[0]![2], / kg/.test(String(b[0]![1]))]).toEqual([name, sure, id, false]); // prettier-ignore
    }
});

test('a word that was read clearly is a word of the name', () => {
  // None of them is an item yet.
  for (const name of [
    'LG Hing',
    'Dr Oil',
    'Pic pen',
    'Pie cake',
    'Per fume',
    'Pkg tape',
    'HQ blade',
    'KP namkin',
  ]) {
    // prettier-ignore
    const b = counted(paper([[`5 ${name}`, 250], ['2 kg Suji', 90], ['4 kg Besan', 400]], { sure: 0.95 })); // prettier-ignore
    expect(b[0]![1]).toBe(`${name} 5`);
  }
});

test('every line that was turned into a count and a unit is compared by the owner', () => {
  // The item, its price and the word are all right, and yet the unit was only guessed.
  const known: Known = { ...sold, bought: [{ itemId: 'hg', partyId: 'z', level: 1, paise: 5000 }] }; // prettier-ignore
  const b = counted(paper([['5 ky Hing', 250], ['2 kg Suji', 90], ['4 kg Besan', 400]], { sure: 0.88 }), known); // prettier-ignore
  expect(b[0]).toEqual([5, 'Hing 5 kg', 'hg', 'check']);
  // Written out it is as sure as ever.
  const plain = counted(paper([['5 kg Hing', 250], ['2 kg Suji', 90], ['4 kg Besan', 400]], { sure: 0.97 }), known); // prettier-ignore
  expect(plain[0]).toEqual([5, 'Hing 5 kg', 'hg', '']);
});

test('24 of them are no 2 kg, 144 no 1 kg', () => {
  const kilos: [string, number][] = [['2 kg Suji', 90], ['4 kg Besan', 400], ['3 kg Maida', 126]]; // prettier-ignore
  // The usual price explains the 24.
  const b = counted(paper([['24 Rin soap', 90], ...kilos], { sure: 0.7 }), sold);
  expect(b[0]!.slice(0, 3)).toEqual([24, 'Rin soap 24', 'ri']);
  // Read clearly.
  for (const [t, a] of [
    ['24 Lux soap', 90],
    ['144 Toffee', 100],
  ] as [string, number][])
    expect(counted(paper([[t, a], ...kilos], { sure: 0.95 }))[0]![1]).not.toContain('kg');
});

test('"Ino" is a name', () => {
  const b = counted(
    paper([
      ['Ino Regular 10', 90],
      ['2 kg Suji', 90],
      ['4 kg Besan', 400],
    ]),
  );
  expect(b[0]![1]).toBe('Ino Regular 10');
});

test('"Haldi Pudi 24 kg": the Pudi is of the name, "4 pudi Rang" is a count', () => {
  const b = counted(paper([['Haldi Pudi 24 ky', 5280], ['Jeera 12 Kg', 2400], ['Rang 4 pudi', 84]])); // prettier-ignore
  expect(b.map((l) => l.slice(0, 2))).toEqual([
    [24, 'Haldi Pudi 24 kg'],
    [12, 'Jeera 12 kg'],
    [4, 'Rang 4 pudi'],
  ]);
});

test('a number in the head is no date: only one that stands by itself there', () => {
  const day = (...head: Put[]) => read(paper(quick, { head })).bill_date;
  for (const t of [
    'Bill No 2712',
    'Ph 0663 2712',
    'PIN 75 2712',
    'Old bal 2712',
    'Baki 2712',
    'Advance 2712',
    'Shop No 2712',
  ]) {
    // prettier-ignore
    expect([t, day([t, 60, 60])]).toEqual([t, undefined]);
    // Its figure written apart.
    expect([t, day([t.slice(0, -5), 60, 60], ['2712', 800, 60])]).toEqual([t, undefined]);
  }
  expect(day(['Date 2712', 60, 60])).toBe('2026-12-27');
  expect(day(['Raju', 60, 60], ['2712', 800, 60])).toBe('2026-12-27');
  // Written on to a word it is no date.
  expect(day(['Raju 2712', 60, 60])).toBeUndefined();
  // The same day twice is that day, two days are none.
  expect(day(['Raju', 60, 60], ['2712', 800, 60], ['2712', 60, 130])).toBe('2026-12-27');
  expect(day(['Raju', 60, 60], ['2712', 800, 60], ['2612', 60, 130])).toBeUndefined();
});

test('a figure under the total that is no day is told', () => {
  const head: Put[] = [['Raju', 60, 60], ['2712', 800, 60]]; // prettier-ignore
  for (const foot of [
    '2710',
    '27.50',
    '2712.00',
    '2712/-',
    '₹2712',
    '(2712)',
    '2712/=',
    '27112/-',
    '2712-',
  ])
    expect(read(paper(quick, { head, foot: [foot] })).ai_note).toContain(foot);
  for (const foot of ['27l2', '2711L', '27/12', '27-12'])
    expect([foot, read(paper(quick, { head, foot: [foot] })).ai_note!.includes(foot)]).toEqual([foot, false]); // prettier-ignore
});

test('2712 under the total: the day where the bill has no other, a figure where it has', () => {
  const alone = read(paper(quick, { foot: ['2712'] }));
  expect(alone.bill_date).toBe('2026-12-27');
  expect(alone.ai_note).not.toContain('Also written');
  const dated = read(paper(quick, { head: [['Date 27/12/26', 60, 60]], foot: ['2712'] }));
  expect(dated.bill_date).toBe('2026-12-27');
  expect(dated.ai_note).toContain('Also written under the items: 2712');
});

test('short codes that were read clearly are of use: no wait for Claude', () => {
  const codes: [string, number][] = [
    ['K1 6 Dz', 1812],
    ['T14 4 Dz', 960],
    ['G2 3 Dz', 750],
  ];
  expect(read(paper(codes, { sure: 0.97 })).poor).toBeUndefined();
  expect(read(paper(codes, { sure: 0.7 })).poor).toBe(true);
});

test('a word behind the amount is looked for behind an amount only', () => {
  // "Poha Thick" stood behind a line of Suji once: it is no other name of Suji.
  const known: Known = {
    ...shop,
    bought: [],
    written: [{ partyId: 'z', text: 'Suji Rawa 3 kg (poha thick)', itemId: 'sj', level: 1 }],
  };
  const b = counted(
    paper(
      [
        ['Poha Thick 2 kg', 90],
        ['Besan 4 kg', 400],
      ],
      { sure: 0.97 },
    ),
    known,
  );
  expect(b[0]![2]).toBe('ph');
  // The owner writes the same word for the goods of every supplier.
  const other: Known = { ...shop, written: [{ partyId: 'y', text: 'Choti rjm 2 kg (raajma)', itemId: 'ph', level: 1 }] }; // prettier-ignore
  expect(counted(paper([['3 ky xqTrn', 1230, 'raajma'], ['2 kg Zzik', 90], ['4 kg Besan', 400]]), other)[0]![2]).toBe('ph'); // prettier-ignore
});

test('"Oil (Refined)" learnt once does not take the Oil away, nor a packet the loose goods', () => {
  const units = (n: string) => [{ level: 1 as const, name: n }];
  const known: Known = {
    items: [{ id: 'oi', name: 'Oil', units: units('Kg') }, { id: 're', name: 'Oil (Refined)', units: units('Kg') }, { id: 'be', name: 'Besan', units: units('Kg') }, { id: 'b1', name: 'Besan 1 kg', units: units('Pkt') }], // prettier-ignore
    bought: [['oi', 85], ['re', 120], ['be', 90], ['b1', 91]].map(([itemId, r]) => ({ itemId: String(itemId), partyId: 'z', level: 1, paise: Number(r) * 100 })), // prettier-ignore
    written: [['Oil (Refined)', 're'], ['1 kg Besan 10 - 910', 'b1']].map(([text, itemId]) => ({ partyId: 'z', text: text!, itemId: itemId!, level: 1 })), // prettier-ignore
  };
  const b = counted(
    paper(
      [
        ['Oil 2 kg', 170],
        ['Besan 5 kg', 450],
      ],
      { sure: 0.97 },
    ),
    known,
  );
  expect(b.map((l) => [l[0], l[2], l[3]])).toEqual([[2, 'oi', ''], [5, 'be', '']]); // prettier-ignore
});

test('writing that had a word behind it once is known without it too, unless it is the name of another item', () => {
  const units = [{ level: 1 as const, name: 'Kg' }];
  const shopOf = (names: Record<string, string>, text: string, itemId: string): Known => ({
    items: Object.entries(names).map(([id, name]) => ({ id, name, units })),
    bought: [],
    written: [{ partyId: 'z', text, itemId, level: 1 }],
  });
  const first = (line: string, known: Known) => counted(paper([[line, 170], ['Suji 3 kg', 120]], { sure: 0.97 }), known)[0]![2]; // prettier-ignore
  expect(first('Choti rjm 2 kg', shopOf({ ra: 'Raajma' }, 'Choti rjm 3 kg (raajma)', 'ra'))).toBe('ra'); // prettier-ignore
  expect(first('Tel 2 kg', shopOf({ ms: 'Mustard Oil', te: 'Tel' }, 'Tel 3 kg (sarson)', 'ms'))).toBe('te'); // prettier-ignore
});

test('an item that is only called "Pudi"', () => {
  const known: Known = { items: [item('pu', 'Pudi')], bought: [{ itemId: 'pu', partyId: 'z', level: 1, paise: 5000 }], written: [] }; // prettier-ignore
  for (const t of ['5 pkt Pudi', '5 kg Pudi', '5 Pudi', 'Pudi 5 kg']) {
    const b = counted(
      paper(
        [
          [t, 250],
          ['Suji 3 kg', 120],
        ],
        { sure: 0.97 },
      ),
      known,
    );
    expect([t, b[0]![0], b[0]![2]]).toEqual([t, 5, 'pu']);
  }
});

test('"ramu wala" once behind the poha: a name that was read clearly is no poha', () => {
  const known: Known = { ...shop, written: [{ partyId: 'z', text: 'Ph thk 2 kg (ramu wala)', itemId: 'ph', level: 1 }] }; // prettier-ignore
  const line = (sure: number) => counted(paper([['Kaju Tukda 3 kg', 1230, 'ramu wala'], ['Besan 4 kg', 400]], { sure }), known)[0]!; // prettier-ignore
  expect(line(0.95)[2]).toBe(null);
  expect(line(0.7)[2]).toBe('ph');
  expect(line(0.7)[3]).toContain('check');
});

test('a line that Claude wrote down as it stands is remembered without its count and amount', () => {
  const known: Known = { ...shop, written: [{ partyId: 'z', text: '12 Pkt Jra - 1310', itemId: 'ph', level: 1 }] }; // prettier-ignore
  expect(counted(paper([['3 ky Jra', 930], ['2 kg Zzik', 90], ['4 kg Besan', 400]]), known)[0]![2]).toBe('ph'); // prettier-ignore
});

test('what a line is ticked off with is no name', () => {
  for (const w of ['each', 'loose', 'free', 'return', 'not come', 'done', 'dues', 'jama', 'only']) {
    const b = read(paper([['Suji Rawa 3 kg', 120, w], ['Besan 4 kg', 400]], { sure: 0.97 }), shop); // prettier-ignore
    expect(b.lines[0]!.source_text).toBe('Suji Rawa 3 kg');
  }
});

test('"L Blue" is another size of the name above', () => {
  const b = read(paper([['Baniyan M White 5', 500], ['L Blue 5', 550], ['Besan 4 kg', 400]], { sure: 0.97 })); // prettier-ignore
  expect(b.lines[1]!.source_text).toContain('Baniyan');
});

test('the unit read clearly on one line vouches for the quick one on the next', () => {
  const put: Put[] = [['5 ky Hing', 60, 200, { sure: 0.7 }], ['250', 600, 200], ['2 kg Suji', 60, 270, { sure: 0.97 }], ['90', 600, 270], ['4 kg Besan', 60, 340, { sure: 0.97 }], ['400', 600, 340], ['740', 600, 410]]; // prettier-ignore
  expect(counted(fakePage(put))[0]!.slice(0, 2)).toEqual([5, 'Hing 5 kg']);
});

test('a K is no name of the shop, though one of them begins with a K', () => {
  const known: Known = { ...sold, items: [...sold.items, item('ki', 'Kismis')] };
  expect(counted(paper([['3 K Suji', 120], ['2 kg Maida', 90], ['4 kg Besan', 400]]), known)[0]!.slice(0, 2)).toEqual([3, 'Suji 3 kg']); // prettier-ignore
  // Without a space between.
  expect(counted(paper([['5K Cola', 250], ['2 kg Suji', 90], ['4 kg Besan', 400]], { sure: 0.7 }), sold)[0]![1]).not.toContain('kg'); // prettier-ignore
});

test('600 made-up bills of names that begin like a unit: no wrong item and no wrong count without a mark', () => {
  let s = 31;
  const next = () => (s = (s * 48271) % 2147483647) / 2147483647;
  const pick = <T>(l: readonly T[]) => l[Math.floor(next() * l.length)]!;
  const names = ['LG Hing', 'Hing', 'K Cola', 'Cola', 'Dr Oil', 'Oil Tin', 'Pic Pen', 'Pie Cake', 'Per Fume', 'Pari Soap', 'Rin Soap', 'HQ Blade', 'KP Namkin', 'Ino Regular', '3 Roses Tea', '5 Star', '7 Up', '50 50', 'Haldi Pudi', 'Haldi', 'Jeera', 'Besan']; // prettier-ignore
  const price = names.map((_, i) => 5 + ((i * 37) % 60) * 2.5);
  const all: Known = {
    items: names.map((n, i) => ({ id: `i${i}`, name: n, units: [{ level: 1, name: pick(['Kg', 'Pcs', 'Pkt']) }] })), // prettier-ignore
    bought: names.map((_, i) => ({ itemId: `i${i}`, partyId: 'z', level: 1, paise: price[i]! * 100 })), // prettier-ignore
    written: [],
  };
  const wrong: string[] = [];
  let right = 0;
  for (let n = 0; n < 600; n++) {
    const want = Array.from({ length: pick([2, 3, 4, 6]) }, () => {
      const i = Math.floor(next() * names.length);
      const q = pick([1, 2, 3, 5, 6, 10, 12, 24, 144]);
      const text = pick([`${q} ${names[i]}`, `${q} ${pick(['kg', 'ky', 'K', 'pkt', 'pres', 'ps'])} ${names[i]}`]); // prettier-ignore
      return { i, q, text, amount: q * price[i]! };
    });
    const b = read(paper(want.map((w) => [w.text, w.amount]), { sure: pick([0.7, 0.8, 0.89, 0.97]) }), all); // prettier-ignore
    if (b.lines.length !== want.length) continue;
    b.lines.forEach((l, k) => {
      const w = want[k]!;
      const item = !l.item_id || l.item_id === `i${w.i}`;
      const count = l.flags.includes('qty_unclear') || l.qty === w.q;
      if (item && count && l.item_id) right++;
      if ((!item || !count) && !l.flags.length) wrong.push(`${w.text} ${w.amount}: ${l.qty} ${l.source_text}`); // prettier-ignore
    });
  }
  expect(wrong).toEqual([]);
  expect(right).toBeGreaterThan(1500);
});
