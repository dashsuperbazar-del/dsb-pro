import { describe, expect, test } from 'vitest';
import { fakePage, type Put } from './fakePage';
import type { Known } from './names';
import { readBill, type About } from './readBill';

// The same line is written in many ways: "24 pcs Soap 45", "Soap qty 24 rate 45", "Soap (24 pcs)", "4. Soap 24+2 pcs". The
// words are put into the one order that the rest of the reader knows. Every name and figure is made up.
const about: About = {
  today: '2026-12-28',
  shopName: 'My Shop',
  parties: [],
  supplierId: null,
  supplierName: 'Zutra Traders',
  note: null,
};
type Unit = [name: string, holds?: number];
type Item = [name: string, units: Unit[], rupees?: number, level?: 1 | 2 | 3];
const shop = (items: Item[], written: [text: string, item: string][] = []): Known => ({
  items: items.map(([name, units]) => ({
    id: name,
    name,
    units: units.map(([n, holds], i) => ({
      level: (i + 1) as 1 | 2 | 3,
      name: n,
      ...(holds ? { holds } : {}),
    })),
  })),
  bought: items.flatMap(([itemId, , rupees, level = 1]) =>
    rupees ? [{ itemId, partyId: null, level, paise: Math.round(rupees * 100) }] : [],
  ),
  written: written.map(([text, itemId]) => ({ partyId: null, text, itemId, level: 1 as const })),
});
const by = { sure: 0.9 };
/** The line between two plain ones, and the total. */
const bill = (text: string, amount: number, known: Known, more: Put[3] = by) =>
  readBill(
    [
      fakePage([
        ['Date 27/12/26', 600, 60],
        ['Hing dabba 4x90', 80, 300, by],
        ['360', 800, 300, by],
        [text, 80, 380, more],
        [String(amount), 800, 380, by],
        ['Haldi 2x75', 80, 460, by],
        ['150', 800, 460, by],
        [String(510 + amount), 800, 540, by],
      ]),
    ],
    about,
    known,
  )!;
/** Item, count, unit, flags. An item or a count that is asked for is null. */
const read = (text: string, amount: number, known: Known, more?: Put[3]) => {
  const l = bill(text, amount, known, more).lines[1]!;
  return [
    l.flags.includes('name_unclear') ? null : l.item_id,
    l.flags.includes('qty_unclear') ? null : l.qty,
    l.unit_level,
    l.flags.join(),
  ];
};
const pkt: Unit[] = [['Pkt']];
const pc: Unit[] = [['Pc']];
const kg: Unit[] = [['Kg']];
const dozen: Unit[] = [['Dozen', 12], ['Pc']];

/** A whole bill of the given lines, one below the other. */
const list = (lines: [string, number][], known: Known) => {
  const puts: Put[] = [['Date 27/12/26', 600, 60]];
  lines.forEach(([text, amount], i) =>
    puts.push([text, 80, 220 + i * 60, by], [String(amount), 800, 220 + i * 60, by]),
  );
  const total = lines.reduce((sum, [, amount]) => sum + amount, 0);
  puts.push([String(total), 800, 260 + lines.length * 60, by]);
  const b = readBill([fakePage(puts)], about, known)!;
  return b.lines.map((l) => [l.item_id, l.qty, l.flags.join()]);
};

describe('one line written in many ways', () => {
  const known = shop([['Tiffin xl', pkt, 47], ['Dal 5/-', pkt, 45], ['Dal', kg, 90], ['5 Star', pc, 4.5], ['5 Star 20', pc, 18], ['Atta 5kg', pkt, 230], ['5 Star gold', pc, 6], ['Mug box 5', pc, 60], ['555 bidi', pc, 18]]); // prettier-ignore
  const all = (item: string, qty: number, amount: number, texts: string[], flags = '') => {
    for (const text of texts) expect([text, ...read(text, amount, known)]).toEqual([text, item, qty, 1, flags]); // prettier-ignore
  };

  test('the count in front of the name', () => {
    all('Tiffin xl', 24, 1128, ['24 pkt Tiffin xl', '24pkt Tiffin xl', '24 Tiffin xl', '24 pkt Tiffin xl 47', '24 Tiffin xl x 47', '24 Tiffin xl @47', '24 Tiffin xl 47/-']); // prettier-ignore
  });
  test('and the name ends in a figure or begins with one', () => {
    all('Dal 5/-', 12, 540, [
      '12 pkt Dal 5/- 45',
      '12 Dal 5/-',
      '12 Dal 5/- x 45',
      '12 Dal 5/- @ 45',
    ]);
    all('Mug box 5', 6, 360, ['6p Mug box 5', '6 Mug box 5 @ 60']);
    all('555 bidi', 24, 432, ['24 pcs 555 bidi 18']);
  });
  test('but what an item is called is no count', () => {
    all('5 Star 20', 10, 180, ['5 Star 20 - 10']);
    all('555 bidi', 24, 432, ['555 bidi 24', '555 bidi 24 x 18']);
    all('5 Star gold', 12, 72, ['5 Star gold pcs-12', '5 Star gold 12']);
    // Five kilos is the size here.
    all('Atta 5kg', 10, 2300, ['5 kg Atta 10', '5 kg Atta 10 x 230']);
    // Two figures give the amount: the one in front is no count.
    all('Tiffin xl', 24, 1128, ['6 Tiffin xl 24 x 47'], 'check');
  });
  test('words that say what a figure is', () => {
    all('Tiffin xl', 24, 1128, ['Tiffin xl qty 24 rate 47', 'Tiffin xl qty:24 rate:47', 'Tiffin xl Qty 24 Rate 47/-', 'Tiffin xl 24 pkt Rs 47', 'Tiffin xl 24 Rs.47', 'Tiffin xl 24 pkt 47 each']); // prettier-ignore
    all('Tiffin xl', 24, 1128, ['Tiffin xl 24 x 50 less 6%', 'Tiffin xl 24 x 50 disc 6 %'], 'check'); // prettier-ignore
  });
  test('the rate first', () => {
    all('Tiffin xl', 24, 1128, ['Tiffin xl 47/- x 24']);
    all('Tiffin xl', 24, 1128, ['Tiffin xl 47 @ 24'], 'check');
  });
  test('a discount on these goods alone, with its word', () => {
    all('Tiffin xl', 24, 1128, ['Tiffin xl 24 x 50 disc 6%', 'Tiffin xl 24 x 50 Disc. 6 %', 'Tiffin xl 24 pkt 50 discount 6%'], 'check'); // prettier-ignore
    // That of the whole bill is no goods.
    for (const text of [
      'Disc 4%',
      'Cash disc 4%',
      'Less 2% disc 4%',
      'Soap disc 4%',
      'Amount 1200 disc 4%',
    ])
      expect([text, bill(text, 46, known).lines.length]).toEqual([text, 2]);
  });
  test('the unit in front of its figure', () => {
    all('Tiffin xl', 24, 1128, ['Tiffin xl pkt 24', 'Tiffin xl pkt-24', 'Tiffin xl pkt:24', 'Tiffin xl pkt 24 47']); // prettier-ignore
    // A box may be a part of the name.
    all('Mug box 5', 6, 360, ['Mug box 5 - 6']);
  });
  test('brackets around the count', () => {
    all('Tiffin xl', 24, 1128, ['Tiffin xl (24 pkt)', 'Tiffin xl (24) x 47', 'Tiffin xl (24 x 47)']); // prettier-ignore
  });
  test('free goods without a unit', () => {
    all('Tiffin xl', 24, 1128, ['Tiffin xl 24+2', 'Tiffin xl 24 +2'], 'qty_from_amount,check');
  });
  test('the number of the line', () => {
    all('Tiffin xl', 24, 1128, ['4. Tiffin xl 24', '4) Tiffin xl 24', '4 . Tiffin xl 24', '4.Tiffin xl 24', '(4) Tiffin xl 24']); // prettier-ignore
  });
  test('free goods are told, not counted', () => {
    for (const text of [
      'Tiffin xl 24+2 pkt',
      'Tiffin xl 24 + 2 pkt',
      'Tiffin xl 24 +2pkt',
      'Tiffin xl 24+2pkt x 47',
      'Tiffin xl 24+2 x 47',
      'Tiffin xl 24 pkt +2',
    ]) {
      // prettier-ignore
      const b = bill(text, 1128, known);
      const l = b.lines[1]!;
      expect([text, l.item_id, l.qty, l.flags]).toEqual([text, 'Tiffin xl', 24, ['check']]);
      expect(b.ai_note).toMatch(/\+2 stands behind the count and is not entered/);
    }
  });
});

test('"Frame 6x9" is a name, "1x16=16x20" says what the 16 is made of', () => {
  const known = shop([
    ['B2 Frame', pc, 25],
    ['B2 Frame 6x9', pc, 25],
  ]);
  expect(read('B2 Frame 6x9 5x25', 125, known)).toEqual(['B2 Frame 6x9', 5, 1, '']);
  expect(read('B2 Frame 6x9 6 x 25', 150, known)).toEqual(['B2 Frame 6x9', 6, 1, '']);
  expect(read('B2 Frame 2x8=16x25', 400, known)).toEqual(['B2 Frame', 16, 1, '']);
});

test('"Rs 5" with a figure behind it is of the name', () => {
  const known = shop([['Sew no 2', pc, 20], ['Sew no 2 Rs 5', pc, 24], ['Sew no 2 Rs.20', pc, 26.5]]); // prettier-ignore
  expect(read('500 ps Sew no 2 Rs 5 24', 12000, known)).toEqual(['Sew no 2 Rs 5', 500, 1, '']);
  expect(read('18 pcs Sew no 2 Rs.20 26.5', 477, known)).toEqual(['Sew no 2 Rs.20', 18, 1, '']);
});

describe('a column that numbers the lines', () => {
  const known = shop([['Tiffin xl', pkt, 47], ['Sonal soap', pc, 9], ['Haldi gol', kg, 200], ['Mug', pc, 30], ['Mug 3', pc, 40]]); // prettier-ignore
  test('is no count', () => {
    expect(
      list([['1 Tiffin xl 24', 1128], ['2 Sonal soap 10', 90], ['3 Mug 4 x 30', 120], ['4 Haldi gol 2 kg', 400]], known), // prettier-ignore
    ).toEqual([['Tiffin xl', 24, ''], ['Sonal soap', 10, ''], ['Mug', 4, ''], ['Haldi gol', 2, '']]); // prettier-ignore
  });
  test('and counts that go up by themselves are counts', () => {
    expect(
      list([['3 Tiffin xl', 141], ['5 Sonal soap', 45], ['2 Mug', 60], ['4 Haldi gol', 800]], known), // prettier-ignore
    ).toEqual([['Tiffin xl', 3, ''], ['Sonal soap', 5, ''], ['Mug', 2, ''], ['Haldi gol', 4, '']]); // prettier-ignore
  });
});

describe('parts of a kilo or a dozen', () => {
  const known = shop([['Jeera', kg, 240], ['Dhania gol', [['Kg']], 120], ['Rin bar', dozen, 120], ['Doodh', [['Ltr']], 60], ['Mirch 100g', pkt, 25], ['Mirch', kg, 250], ['Pin 1/2', pc, 6], ['Kachi tel', [['Tin', 15], ['Ltr']], 1500], ['Dhara 1/2 ltr', pkt, 70]]); // prettier-ignore
  const one = (text: string, amount: number, ...is: [string | null, number | null, string?]) =>
    expect([text, ...read(text, amount, known).filter((_v, i) => i !== 2)]).toEqual([text, is[0], is[1], is[2] ?? '']); // prettier-ignore

  test('written as a fraction', () => {
    one('Jeera 1/2 kg', 120, 'Jeera', 0.5);
    one('Jeera ½ kg', 120, 'Jeera', 0.5);
    one('Jeera 1/2 kg x 240', 120, 'Jeera', 0.5);
    one('Jeera 1 1/2 kg', 360, 'Jeera', 1.5);
    one('Jeera 1½ kg', 360, 'Jeera', 1.5);
    one('Jeera 3/4 kg', 180, 'Jeera', 0.75);
    one('1/4 kg Jeera', 60, 'Jeera', 0.25);
    one('1/2 kg Jeera', 120, 'Jeera', 0.5);
    one('Doodh 1/2 ltr', 30, 'Doodh', 0.5);
    one('Rin bar 1/2 dz', 60, 'Rin bar', 0.5);
    one('Rin bar 1 1/2 dz', 180, 'Rin bar', 1.5);
  });
  test('or in grams', () => {
    one('Jeera 250 gm', 60, 'Jeera', 0.25);
    one('Jeera 250g', 60, 'Jeera', 0.25);
    one('Jeera 500 gm 240', 120, 'Jeera', 0.5);
    one('250 gm Jeera', 60, 'Jeera', 0.25);
    one('Dhania gol 750 gm', 90, 'Dhania gol', 0.75);
    one('Doodh 500 ml', 30, 'Doodh', 0.5);
    expect(read('Kachi tel 500 ml', 50, known)).toEqual(['Kachi tel', 0.5, 2, 'check']);
  });
  test('while a packet by weight stays a packet', () => {
    one('Mirch 100g 10', 250, 'Mirch 100g', 10);
    one('Mirch 100 g 10 x 25', 250, 'Mirch 100g', 10);
    // Of 200 g there is no packet: it is a fifth of a kilo.
    one('Mirch 200g', 50, 'Mirch', 0.2);
    // Ten packets of something the shop does not have.
    one('Jeera 100g 10 x 24', 240, null, 10, 'name_unclear');
    expect(read('Jeera 100g 10', 240, known)[3]).not.toBe('');
  });
  test('and a fraction in a name is of the name', () => {
    one('Pin 1/2 24', 144, 'Pin 1/2', 24);
    one('Dhara 1/2 ltr 12', 840, 'Dhara 1/2 ltr', 12);
    one('Dhara 500 ml 12 x 70', 840, 'Dhara 1/2 ltr', 12);
  });
});

describe('the name above once more', () => {
  const known = shop([['Sonal soap 5/-', pc, 4.5], ['Sonal soap 10/-', pc, 9], ['Sonal soap 20/-', pc, 18], ['Chai patti', pkt, 45], ['Do brush', pc, 12]]); // prettier-ignore
  test('-do-, ditto and quotation marks', () => {
    for (const mark of ['-do-', 'do', 'Do', '--do--', 'ditto', 'same', '"', '" "', '-"-', ',,', '``']) // prettier-ignore
      expect([mark, ...list([['Sonal soap 5/- 24 x 4.5', 108], [`${mark} 10/- 12 x 9`, 108], [`${mark} 20/- 10`, 180], ['Chai patti 2 x 45', 90]], known)]) // prettier-ignore
        .toEqual([mark, ['Sonal soap 5/-', 24, ''], ['Sonal soap 10/-', 12, ''], ['Sonal soap 20/-', 10, ''], ['Chai patti', 2, '']]); // prettier-ignore
  });
  test('only behind another line, and never a name that begins like it', () => {
    const first = list(
      [
        ['" 10 x 9', 90],
        ['Do brush 12', 144],
        ['Chai patti 2', 90],
      ],
      known,
    );
    expect(first.map((l) => l.slice(0, 2))).toEqual([[undefined, 10], ['Do brush', 12], ['Chai patti', 2]]); // prettier-ignore
    expect(first[0]![2]).toContain('name_unclear');
  });
  test('behind a line that was not read it is not read either', () => {
    const l = list([['Qwerty zz 5/- 7', 70], ['-do- 10/- 10 x 9', 90], ['Chai patti 2', 90]], known); // prettier-ignore
    expect(l[1]![2]).toContain('name_unclear');
  });
});
