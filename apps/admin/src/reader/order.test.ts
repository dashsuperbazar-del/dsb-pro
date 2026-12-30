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
const ltr: Unit[] = [['Ltr']];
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

const one = (known: Known, text: string, amount: number, ...is: unknown[]) =>
  expect([text, ...read(text, amount, known)]).toEqual([text, ...is]);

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
      'Cash 24 pcs disc 4%',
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
  test('with a size or a price of its own, below a line that ends in a count', () => {
    const known = shop([['Zeni bulb 100w', pc, 58], ['Zeni bulb 60w', pc, 58], ['Zeni chips 5/-', pc, 4.5], ['Zeni chips 10/-', pc, 9], ['Zeni jar 60', pc, 58]]); // prettier-ignore
    expect(list([['Zeni bulb 100w 12 pcs', 696], ['" 60w 24 pcs', 1392], ['Zeni chips 5/- 24 pcs', 108], ['" 10/- 12 pcs', 108]], known)) // prettier-ignore
      .toEqual([['Zeni bulb 100w', 12, ''], ['Zeni bulb 60w', 24, ''], ['Zeni chips 5/-', 24, ''], ['Zeni chips 10/-', 12, '']]); // prettier-ignore
    // A shop without the 60w: the 60 is no price of the 100w.
    const bulb = shop([['Zeni bulb 100w', pc, 58]]);
    expect(list([['Zeni bulb 100w 12 pcs', 696], ['" 60w 24 pcs', 1392]], bulb)[1]![2]).not.toBe(''); // prettier-ignore
    const atta = shop([['Zeni atta 5kg', pkt, 210], ['Zeni atta 10kg', pkt, 400], ['Zeni atta', kg, 42]]); // prettier-ignore
    expect(list([['Zeni atta 5 kg 4', 840], ['" 10 kg 2', 800]], atta)[1]).toEqual(['Zeni atta 10kg', 2, '']); // prettier-ignore
    const chips = shop([
      ['Zeni chips 5', pc, 4.5],
      ['Zeni chips 10', pc, 9],
    ]);
    const under = (text: string, amount: number) => list([['Zeni chips 10 24 pcs', 216], [text, amount]], chips)[1]; // prettier-ignore
    expect(under('" 5 24', 108)).toEqual(['Zeni chips 5', 24, '']);
    expect(under('" 5', 45)).toEqual(['Zeni chips 10', 5, '']);
    expect(under('" 5 x 9', 45)).toEqual(['Zeni chips 10', 5, '']);
    // 48 at 5 of the one above, or 48 of the "Zeni chips 5": nobody can say.
    expect(under('" 5 - 48 pcs', 240)[2]).toContain('check');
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

describe('what a fourth look at it found', () => {
  const mug = shop([['Zeni mug', pc, 45], ['Zeni mug 10', pc, 9], ['Bela soap', pc, 10], ['Rin', pc, 3], ['Rin Rs 10', pc, 10], ['Mug', pc, 8]]); // prettier-ignore
  test('a count in front, whatever stands before the rate', () => {
    for (const rs of [
      'Rs 45',
      'Rs. 45',
      'Rs.45',
      '₹ 45',
      '₹45',
      'Rs 45/-',
      'Rs 45 each',
      '45/- each',
    ])
      for (const n of ['24 pcs', '24pcs', '24'])
        one(mug, `${n} Zeni mug ${rs}`, 1080, 'Zeni mug', 24, 1, '');
    // It cost ten and there are ten of them, at eleven now.
    one(mug, '10 pcs Bela soap Rs 11', 110, 'Bela soap', 10, 1, 'check');
    one(mug, '10 Bela soap 11', 110, 'Bela soap', 10, 1, 'check');
    // A price first: five-rupee pens.
    one(shop([['Zeni pen', pc, 5]]), '5 Zeni pen 24', 120, 'Zeni pen', 24, 1, 'check');
  });
  test('"Rs" between two figures', () => {
    const five = shop([['Kurkure 5', pc, 4.5], ['Wafer Rs 5', pc, 5], ['Zeni pen', pc, 5], ['Zeni mug', pc, 12]]); // prettier-ignore
    for (const rs of ['5 rs 24', '5rs 24', '(5 rs) 24', '5 Rs. 24']) {
      one(five, `Kurkure ${rs}`, 108, 'Kurkure 5', 24, 1, '');
      one(five, `Wafer ${rs}`, 120, 'Wafer Rs 5', 24, 1, '');
    }
    for (const pcs of ['24 pcs', '24pcs']) one(five, `Zeni pen 5 rs ${pcs}`, 120, 'Zeni pen', 24, 1, ''); // prettier-ignore
    one(five, 'Zeni mug 12 Rs 13', 156, 'Zeni mug', 12, 1, 'check');
  });
  test('a count in front never completes a name', () => {
    const tel = shop([
      ['Bela tel', pkt, 30],
      ['Bela tel 10', pkt, 10],
      ['Bela tel 5', pkt, 5],
    ]);
    one(tel, '10 pkt Bela tel 3', 30, 'Bela tel', 10, 1, 'check');
    one(tel, 'Bela tel qty 10 pkt rate 3', 30, 'Bela tel', 10, 1, 'check');
    one(tel, '10 pkt Bela tel 5 5', 50, 'Bela tel 5', 10, 1, '');
  });
  test('halves of what holds pieces', () => {
    const cola = shop([['Zeni cola', [['Peti', 24], ['Pc']], 480], ['Bela chai', pkt, 40]]); // prettier-ignore
    for (const t of [
      '1.5 peti x 480',
      '1.5 x 480',
      '1 1/2 peti x 480',
      '1.1/2 peti',
      '1½ peti',
      '1.5 peti',
    ])
      one(cola, `Zeni cola ${t}`, 720, 'Zeni cola', 1.5, 1, '');
    one(cola, 'Zeni cola 1/2 peti', 240, 'Zeni cola', 0.5, 1, '');
    one(cola, 'Bela chai 2.5 pkt x 40', 100, 'Bela chai', 2.5, 1, '');
  });
  test('a unit that is a part of the name', () => {
    const tea = shop([
      ['Tea pkt 10', pkt, 9],
      ['Tea pkt', pkt, 45],
      ['Cup dozen 6', pkt, 72],
    ]);
    one(tea, 'Tea pkt 10 24', 216, 'Tea pkt 10', 24, 1, '');
    one(tea, 'Tea pkt 24 pkt x 45', 1080, 'Tea pkt', 24, 1, '');
    one(tea, 'Cup dozen 6 7', 504, 'Cup dozen 6', 7, 1, '');
  });
  test('names of three letters are names too', () => {
    // Ten of the Rin at 3, or three of the "Rin Rs 10" at 10.
    expect(read('Rin 10 ps x 3', 30, mug)[3]).toContain('name_unclear');
    const rin = shop([['Rin 1/2 kg', pkt, 55], ['Rin 1 kg', pkt, 105], ['Mug', pc, 8], ['Jug', pc, 8]]); // prettier-ignore
    one(rin, 'Rin 1/2 kg 10', 550, 'Rin 1/2 kg', 10, 1, '');
    one(rin, 'Mug 12 x 8', 96, 'Mug', 12, 1, '');
  });
  test('an × or a bracket around the count, and a stray +', () => {
    one(mug, '24 x Zeni mug 45', 1080, 'Zeni mug', 24, 1, '');
    one(mug, '(24 pcs) Zeni mug 45', 1080, 'Zeni mug', 24, 1, '');
    one(mug, '(24pcs) Zeni mug 45', 1080, 'Zeni mug', 24, 1, '');
    one(mug, 'Zeni mug + 24 x 45', 1080, 'Zeni mug', 24, 1, '');
    one(mug, 'Zeni mug qty. 24 pcs rate Rs. 45/-', 1080, 'Zeni mug', 24, 1, '');
    one(mug, '24+2 pcs Bela soap 10', 240, 'Bela soap', 24, 1, 'check');
  });
  test('1, 2, 3 in front are counts where they give the amounts', () => {
    const three = shop([
      ['Bela cream', pc],
      ['Moti pen', pc],
      ['Kiran jug', pc],
    ]);
    const l = list([['1 Bela cream 20', 20], ['2 Moti pen 30', 60], ['3 Kiran jug 35', 105]], three); // prettier-ignore
    expect(l.map((x) => x.slice(0, 2))).toEqual([['Bela cream', 1], ['Moti pen', 2], ['Kiran jug', 3]]); // prettier-ignore
    const soap = shop([
      ['Zeni soap', pc, 20],
      ['Moti pen', pc, 5],
      ['Kiran jug', pc, 35],
    ]);
    expect(list([['1 5 pcs Zeni soap 20', 100], ['2 12 Moti pen 5', 60], ['3 Kiran jug 3 x 35', 105]], soap)) // prettier-ignore
      .toEqual([['Zeni soap', 5, ''], ['Moti pen', 12, ''], ['Kiran jug', 3, '']]); // prettier-ignore
  });
  test('"-do-" behind a line that was left out asks for the name', () => {
    const dal = shop([['Chana dal 1kg', pkt, 80], ['Chana dal 500g', pkt, 42], ['Toor dal 1kg', pkt, 82], ['Toor dal 500g', pkt, 42]]); // prettier-ignore
    const puts = (between: string): Put[] => [['Date 27/12/26', 600, 60], ['Chana dal 1kg 5 x 80', 80, 220, by], ['400', 800, 220, by], ...(between ? [[between, 80, 280, by] as Put] : []), ['-do- 500g 4 x 42', 80, 340, by], ['168', 800, 340, by], ['568', 800, 420, by]]; // prettier-ignore
    const names = (between: string) => readBill([fakePage(puts(between))], about, dal)!.lines.map((l) => (l.flags.includes('name_unclear') ? null : l.item_id)); // prettier-ignore
    expect(names('')).toEqual(['Chana dal 1kg', 'Chana dal 500g']);
    expect(names('Toor dal 1kg 5').at(-1)).toBeNull();
  });
  test('a figure that begins the name is no count, whichever way round the line is written', () => {
    const star = shop([
      ['7 Star jug', pc, 45],
      ['555 Bidi', pkt, 42],
    ]);
    one(star, '7 Star jug 45 x 48 p', 2160, '7 Star jug', 48, 1, '');
    one(star, '555 Bidi 42 x 8 pkt', 336, '555 Bidi', 8, 1, '');
    one(star, '7 Star jug 48 pcs x 45', 2160, '7 Star jug', 48, 1, '');
  });
  test('the figure with the unit is the count, also behind the rate', () => {
    const many = shop([['Zeni toffee 6x9', pkt, 40.5], ['Zeni poha', kg, 99.75], ['Zeni copy 60 page', pc, 74], ['Zeni match', pkt, 36], ['Zeni oil', pc, 210]]); // prettier-ignore
    one(many, 'Zeni toffee 6x9 40.5x40 pkt', 1620, 'Zeni toffee 6x9', 40, 1, '');
    one(many, 'Zeni poha 99.75 x 100 kilo', 9975, 'Zeni poha', 100, 1, '');
    one(many, 'Zeni copy 60 page 74 x 72 pcs', 5328, 'Zeni copy 60 page', 72, 1, '');
    // One of the two is what it cost before and the other nearly so.
    one(many, 'Zeni match 37 x 36 pkt', 1332, 'Zeni match', 37, 1, 'check');
    one(many, 'Zeni oil 24 210 pcs', 5040, 'Zeni oil', 24, 1, 'check');
    const half = shop([
      ['Dodo ata 500ml', pkt, 97],
      ['Dodo ata 1/2 kg', pkt, 89],
    ]);
    one(half, 'Dodo ata 1/2 kg 93 x 10', 930, 'Dodo ata 1/2 kg', 10, 1, 'check');
    // A hundred of the "Zeni bar 1", or of the Zeni bar at 1.
    const bar = shop([
      ['Zeni bar', pkt, 0.9],
      ['Zeni bar 1', pc, 1],
    ]);
    expect(read('Zeni bar 1 x 500 pkt', 500, bar)[3]).not.toBe('');
  });
  test('the Rs behind a count, an x or a figure of the name', () => {
    const at = shop([
      ['Zeni mug', pc, 45],
      ['Zeni pen', pc, 24],
    ]);
    one(at, 'Zeni mug 24 pcs x Rs 45', 1080, 'Zeni mug', 24, 1, '');
    one(at, 'Zeni mug 24 x Rs. 45', 1080, 'Zeni mug', 24, 1, '');
    // The Rs goes with the 5: the count has its unit.
    one(at, 'Zeni pen 5 rs 24 pcs', 120, 'Zeni pen', 24, 1, 'check');
    const five = shop([['Zeni mug 5', pc, 12]]);
    one(five, '12 Zeni mug 5 Rs.14', 168, 'Zeni mug 5', 12, 1, 'check');
    const ten = shop([
      ['Zeni mug 10', pc, 92],
      ['Zeni mug Rs 10', pc, 0],
    ]);
    one(ten, '24 pcs Zeni mug Rs 10 120', 2880, 'Zeni mug Rs 10', 24, 1, 'check');
  });
  test('5 kg in front is the size of the bag, or five loose kilos', () => {
    const atta = shop([
      ['Zeni atta', kg, 48],
      ['Zeni atta 5kg', pkt, 250],
    ]);
    one(atta, '5 kg Zeni atta', 250, 'Zeni atta 5kg', 1, 1, 'qty_from_amount,check');
    one(atta, '5 kg Zeni atta 48', 240, 'Zeni atta', 5, 1, '');
  });
  test('rate and qty on every line are no heading of a table', () => {
    const known = shop([
      ['Zeni besan no 1', pkt, 24],
      ['Zeni maida', pkt, 262],
    ]);
    expect(list([['Zeni besan no 1 rate 24 qty 12', 288], ['Zeni maida rate 262 qty 3', 786]], known)) // prettier-ignore
      .toEqual([['Zeni besan no 1', 12, ''], ['Zeni maida', 3, '']]); // prettier-ignore
  });
  test('a count that the rate does not give is asked, unless the old price settles it', () => {
    const bag = shop([
      ['Zeni besan', pkt, 0],
      ['Zeni maida', pkt, 262],
    ]);
    for (const text of ['4 pkt Zeni besan 262/-', 'Zeni besan 4 pkt 262/-', '4 pkt Zeni besan 262'])
      expect([text, read(text, 786, bag)[3]]).toEqual([text, 'qty_unclear,check']);
    one(bag, '4 pkt Zeni maida 262/-', 786, 'Zeni maida', 3, 1, 'check');
    one(bag, '2 pkt Zeni maida 262/-', 3144, 'Zeni maida', 12, 1, 'check');
    // The 10/- is what stands on the packet: 24 at 15.
    one(bag, '24 pkt Zeni besan 10/-', 360, 'Zeni besan', 24, 1, 'check');
    // The rate gives it: nothing was misread. A price that does not go into the amount says nothing.
    one(bag, '3 pkt Zeni maida 262/-', 786, 'Zeni maida', 3, 1, '');
    // The 10/- stands on the wrapper, and 5 at 8 is what it always cost.
    one(shop([['Zeni soap', pkt, 8]]), 'Zeni soap 10/- 5', 40, 'Zeni soap', 5, 1, 'check');
    one(bag, '4 pkt Zeni maida 250/-', 1048, 'Zeni maida', 4, 1, 'check');
  });
  test('lines numbered one to the end without a count are asked', () => {
    const names = ['Zeni soap', 'Hing dabba', 'Moti pen', 'Haldi pow'];
    const known = shop(names.map((n) => [n, pkt, 0]));
    const lines = names.map((n, i): [string, number] => [`${i + 1} ${n}`, 120 * (i + 1)]);
    for (const [, , flags] of list(lines, known)) expect(flags).toContain('qty_unclear');
  });
  test('a short name is as good as a long one', () => {
    const at = shop([
      ['Rin', pkt, 20],
      ['Mug', pc, 5],
    ]);
    one(at, 'Rin 5 pkt 22', 110, 'Rin', 5, 1, 'check');
    one(at, 'Mug 6 x 5', 30, 'Mug', 6, 1, '');
  });
  test('qty and its unit count, whatever the name ends in', () => {
    const tea = shop([
      ['Tea pkt', pc, 48],
      ['Tea pkt 20', pkt, 92],
    ]);
    one(tea, 'Tea pkt qty. 10 pcs rate Rs. 48/-', 480, 'Tea pkt', 10, 1, '');
    // Ten of the pen, and nothing to compare: the 10 is told to be the count, so it is not that of the "Zeni pen Rs 10".
    const pen = shop([
      ['Zeni pen', pkt, 12],
      ['Zeni pen Rs 10', pkt, 0],
    ]);
    one(pen, 'Zeni pen qty. 10 pkt rate Rs. 12/-', 120, 'Zeni pen', 10, 1, '');
  });
  test('five of the Star jug, or a jug of 5 Star', () => {
    const star = shop([
      ['5 Star', pc, 18],
      ['Star jug', pc, 18],
    ]);
    expect(read('5 Star jug 18', 90, star)[3]).toContain('name_unclear');
    one(star, '5 pcs Star jug 18', 90, 'Star jug', 5, 1, '');
  });
  test('the 500 ml is not taken for a part of the loose oil', () => {
    const oil = shop([['Dodo tel', ltr, 120], ['Dodo tel 1 ltr', pc, 118], ['Dodo tel 500 ml', pc, 62]]); // prettier-ignore
    one(oil, 'Dodo tel 500 ml 10 x 62', 620, 'Dodo tel 500 ml', 10, 1, '');
    one(oil, 'Dodo tel 750 ml', 90, 'Dodo tel', 0.75, 1, '');
  });
  test('a lone 6 behind a figure is six of them, not a kg', () => {
    const jug = shop([
      ['Kiran jug', pc, 18],
      ['Kiran jug 20', pc, 60],
    ]);
    one(jug, 'Kiran jug 20 6', 360, 'Kiran jug 20', 6, 1, '');
    one(shop([['Kiran jug', kg, 18]]), 'Kiran jug - 20 6', 360, 'Kiran jug', 20, 1, '');
  });
  test('the part of 10.5 kg is no 10 in the name', () => {
    const two = shop([
      ['Mug', kg, 120],
      ['Mug 10', pkt, 120],
    ]);
    for (const t of ['Mug 10.5 kg', '10.5 kg Mug'])
      expect(read(t, 1260, two)[0]).not.toBe('Mug 10');
  });
  test('"12 Mug Rs 5" may be the plain one at 5', () => {
    const two = shop([
      ['Mug', pc],
      ['Mug 5', pc, 5],
    ]);
    expect(read('12 Mug Rs.5', 60, two)[3]).not.toBe('');
  });
  test('a discount on all the goods stays under them', () => {
    const bills = (t: string) =>
      readBill([fakePage([['Date 27/12/26', 600, 60], ['Zeni mug 12 x 45', 80, 220, by], ['540', 800, 220, by], ['Bela soap 46 x 10', 80, 280, by], ['460', 800, 280, by], [t, 80, 340, by], ['50', 800, 340, by], ['950', 800, 400, by]])], about, mug)!; // prettier-ignore
    for (const t of ['Goods 1000 disc 5%', 'Nag 58 disc 5%', 'Trade 1 disc 5%'])
      expect([t, bills(t).lines.length]).toEqual([t, 2]);
  });
});

describe('a size behind a name', () => {
  const known = shop([['Zeni atta 5kg', pkt, 210], ['Moti rice 25 kg', pkt, 1250], ['Zeni salt 1kg', pkt, 22], ['Zeni salt', kg, 18], ['Zeni dal', kg, 90]]); // prettier-ignore
  test('is no count, also where a letter was misread', () => {
    one(known, 'Zeni atta 5 kg 4', 840, 'Zeni atta 5kg', 4, 1, '');
    one(known, 'Zeni ata 5 kg 4', 840, 'Zeni atta 5kg', 4, 1, 'check');
    one(known, 'Moti ricc 25 kg 2', 2500, 'Moti rice 25 kg', 2, 1, '');
    // Nothing here holds five kilos of dal: the 1 is a stroke of the pen.
    one(known, '5 kg Zeni dal', 450, 'Zeni dal', 5, 1, '');
    one(known, 'Zeni dal 5 kg 1', 450, 'Zeni dal', 5, 1, 'check');
  });
  test('and "22/pkt" is the price of one, before or behind the count', () => {
    one(known, 'Zeni salt 1kg 22/pkt 20 pkt', 440, 'Zeni salt 1kg', 20, 1, '');
    one(known, 'Zeni salt 1kg 22/pkt 20', 440, 'Zeni salt 1kg', 20, 1, '');
    one(known, 'Zeni salt 1kg 22/pkt x 20', 440, 'Zeni salt 1kg', 20, 1, '');
    // Never bought before, and still no 22 of them at 20.
    one(shop([['Zeni salt', pkt, 0]]), 'Zeni salt 22/pkt x 20', 440, 'Zeni salt', 20, 1, 'check');
    one(known, 'Zeni salt 1kg 20 pkt 22/pkt', 440, 'Zeni salt 1kg', 20, 1, '');
  });
  test('a count in front is never shortened to fit a price', () => {
    const two = shop([
      ['Zeni dal 10', pkt, 9],
      ['Zeni dal', kg, 90],
    ]);
    expect(read('10 pkt Zeni dal', 90, two)[3]).toContain('qty_unclear');
  });
});

describe('what the shop taught', () => {
  const both = shop([['Zeni atta 5kg', pkt, 210], ['Zeni atta', kg, 42], ['Ghadi powder', kg, 60], ['Ghadi powder 1.5kg', pkt, 90], ['No 1 Agarbatti', pc, 7], ['No 1 Agarbatti 10', pc, 9]]); // prettier-ignore
  const wrote = (...w: [string, string][]) => ({ ...both, written: w.map(([text, itemId]) => ({ partyId: null, text, itemId, level: 1 as const })) }); // prettier-ignore
  test('is a name like any other, with its size', () => {
    const known = wrote(['Zn ata 5 kg', 'Zeni atta 5kg'], ['Zn ata', 'Zeni atta']);
    one(known, 'Zn ata 5 kg 4', 840, 'Zeni atta 5kg', 4, 1, '');
    // A packet, or five loose kilos at the same price: never without a word.
    expect(read('Zn ata 5 kg', 210, known)[3]).toContain('check');
  });
  test('without the kilos that were bought then', () => {
    const known = wrote(['Zn ata 10.5 kg', 'Zeni atta']);
    one(known, 'Zn ata 6 kg', 252, 'Zeni atta', 6, 1, '');
  });
  test('a size of 1.5 kg or a figure behind another one is kept', () => {
    const known = wrote(['Ghd pow', 'Ghadi powder'], ['Ghd pow 1.5 kg', 'Ghadi powder 1.5kg'], ['No1 dhup', 'No 1 Agarbatti'], ['No1 dhup 10', 'No 1 Agarbatti 10']); // prettier-ignore
    expect(read('Ghd pow 10 x 90', 900, known)[3]).not.toBe('');
    expect(read('No1 dhup 12 x 9', 108, known)[3]).not.toBe('');
  });
});
