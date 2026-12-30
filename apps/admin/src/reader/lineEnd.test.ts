import { describe, expect, test } from 'vitest';
import { fakePage, type Put } from './fakePage';
import type { Known } from './names';
import { readBill, type About } from './readBill';

// Where a line by hand ends its name, and which figure is the count: "Good Day 5 x 20" is 20 of "Good Day 5" or 5 of
// "Good Day" at 20. A review found that the reader settled the name first and the count after it, and took the wrong one
// without a word. Every name and figure is made up.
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

describe('a part of a kilo', () => {
  const known = shop([['Haldi gol', kg, 200], ['Sugar', kg, 42], ['Rin bar', pc, 10]]); // prettier-ignore
  test('times the rate, whichever is whole', () => {
    for (const [text, amount, qty] of [
      ['Haldi gol 2.5 x 200', 500, 2.5],
      ['Haldi gol 2.5x200', 500, 2.5],
      ['Haldi gol 1.5 @ 200', 300, 1.5],
      ['Haldi gol 0.5 x 200', 100, 0.5],
      ['Haldi gol 2.5 200', 500, 2.5],
      ['Haldi gol 12.5 x 200/-', 2500, 12.5],
    ] as const)
      expect([text, ...read(text, amount, known)]).toEqual([text, 'Haldi gol', qty, 1, '']);
    expect(read('Sugar 12.5 x 42', 525, known)).toEqual(['Sugar', 12.5, 1, '']);
  });
  test('alone, with all of its figures', () => {
    for (const [text, amount, qty] of [
      ['Haldi gol 2.5 kg', 500, 2.5],
      ['Haldi gol 2.500 kg', 500, 2.5],
      ['Haldi gol 1.250 kg', 250, 1.25],
    ] as const)
      expect([text, ...read(text, amount, known)]).toEqual([text, 'Haldi gol', qty, 1, '']);
    // At another price, or without its unit, it is to be compared.
    expect(read('Haldi gol 2.5 kg', 520, known)).toEqual(['Haldi gol', 2.5, 1, 'check']);
    expect(read('Haldi gol 2.5', 500, known)).toEqual(['Haldi gol', 2.5, 1, 'check']);
  });
  test('pieces are counted whole: there the part is the rate', () => {
    expect(read('Rin bar 9.5 x 10', 95, known)).toEqual(['Rin bar', 10, 1, 'check']);
    expect(read('Rin bar 9.75 x 10', 97.5, known)).toEqual(['Rin bar', 10, 1, '']);
    expect(read('Rin bar 9.50 x 10', 95, known)).toEqual(['Rin bar', 10, 1, 'check']);
  });
  test('a rate that stands apart: the count before it is no part of the name, also with a 3 in the line below', () => {
    const l = readBill(
      [fakePage([['Haldi gol 3 x', 80, 300, by], ['190/-', 520, 300, by], ['570', 800, 300, by], ['3', 80, 380, by], ['Hing dabba', 160, 380, by], ['120/-', 520, 380, by], ['360', 800, 380, by], ['930', 800, 460, by]])], // prettier-ignore
      about,
      known,
    )!.lines[0]!;
    expect([l.item_id, l.qty, l.unit_price_paise]).toEqual(['Haldi gol', 3, 19000]);
    expect(l.source_text).toMatch(/^Haldi gol 3 x 190/);
  });
  test('the rate behind a count and its unit', () => {
    expect(read('Rin bar 5 pcs 8', 40, known)).toEqual(['Rin bar', 5, 1, 'check']);
    expect(bill('Rin bar 5 pcs 8', 40, known).lines[1]!.unit_price_paise).toBe(800);
  });
  test('"/-" stands behind money', () => {
    expect(read('Rin bar 10x54/-', 540, known)).toEqual(['Rin bar', 10, 1, 'check']);
  });
});

describe('something behind the count and its unit', () => {
  const known = shop([['Badi bowl', dozen, 1020], ['Agarbatti', pc, 10], ['Agarbatti 12 pcs', [['Pkt']], 120]]); // prettier-ignore
  const note = (text: string, amount: number) => bill(text, amount, known).ai_note;
  test('"+1" came free: told, never dropped', () => {
    for (const text of ['Badi bowl 10 dz +1', 'Badi bowl 10+1', 'Badi bowl 10+1 x 1020']) {
      expect([text, read(text, 10200, known)[3]]).toEqual([text, expect.stringContaining('check')]);
      expect([text, note(text, 10200)]).toEqual([text, expect.stringContaining('Badi bowl: +1 stands behind the count and is not entered')]); // prettier-ignore
    }
    expect(bill('Badi bowl 10 dz +1', 10200, known).lines[1]!.source_text).toContain('+1');
  });
  test('five dozen and one piece, where the price says so', () => {
    expect(read('Badi bowl 5 dz 1', 5185, known)).toEqual(['Badi bowl', 61, 2, 'check']);
    expect(read('Badi bowl 5 dz 1', 5100, known)).toEqual(['Badi bowl', 5, 1, 'check']);
    expect(note('Badi bowl 5 dz 1', 5100)).toContain('1 stands behind the count');
  });
  test('two dozen and four pieces are 28, at any price', () => {
    expect(read('Badi bowl 2 dz 4 pc', 2380, known)).toEqual(['Badi bowl', 28, 2, 'check']);
    expect(read('Badi bowl 2 dz 4 pc', 3080, known)).toEqual(['Badi bowl', 28, 2, 'check']);
    // Sold by the piece alone, nothing says how many are in a dozen.
    expect(read('Agarbatti 2 dz 4 pc', 280, known)[1]).toBeNull();
  });
  test('a count behind a dash is the count, what stands before it is of the name', () => {
    expect(read('Agarbatti 12 pcs - 5', 600, known)).toEqual(['Agarbatti 12 pcs', 5, 1, '']);
    // Also where a letter was misread.
    expect(read('Agarbati 12 pcs - 5', 600, known).slice(0, 2)).toEqual(['Agarbatti 12 pcs', 5]);
    // One packet of twelve or twelve loose ones cost the same: to be compared.
    expect(read('Agarbatti 12 pcs', 120, known)[3]).toBe('check');
  });
});

describe('a size or a price point that may be of the name', () => {
  const known = shop([
    ['Besan', kg, 90], ['Besan 1kg', [['Pkt']], 92], ['Sun oil', [['Tin', 15], ['Ltr']], 130, 2], ['Sun oil 1 ltr', pc, 135],
    ['Good Day', pc, 9], ['Good Day 5', pc, 4.5], ['Zutra 10', pc, 8.5], ['Zutra 20', pc, 17], ['Badi namkin', pc, 57], ['Badi namkin 10', pc, 10],
  ]); // prettier-ignore
  test('is of it where the shop has an item of that name and the count follows', () => {
    expect(read('Besan 1kg x 10', 900, known)).toEqual(['Besan 1kg', 10, 1, 'check']);
    expect(read('Sun oil 1 ltr x 12', 1620, known)).toEqual(['Sun oil 1 ltr', 12, 1, '']);
    expect(read('Good Day 5 x 20', 90, known)).toEqual(['Good Day 5', 20, 1, '']);
    expect(read('Good Day Rs 5 x 20', 90, known)).toEqual(['Good Day 5', 20, 1, '']);
    expect(read('Badi namkin 10-36', 360, known)).toEqual(['Badi namkin 10', 36, 1, '']);
  });
  test('is the count where the price says so', () => {
    expect(read('Besan 2 kg', 180, known)).toEqual(['Besan', 2, 1, '']);
    expect(read('Good Day 5 x 9', 45, known)).toEqual(['Good Day', 5, 1, 'check']);
    expect(read('Zutra 20 pcs x 17', 340, known)[1]).toBe(20);
    expect(read('Zutra 10 pkt x 17', 170, known)[1]).toBe(10);
  });
  test('a figure that is neither count nor rate is of the name', () => {
    const two = shop([['Hing jeera', pc, 24], ['Hing jeera 10', pc]]); // prettier-ignore
    expect(read('Hing jeera 10 24', 576, two)).toEqual(['Hing jeera 10', 24, 1, 'check']);
  });
  test('a size that no item of the shop has is asked, it is not left out', () => {
    expect(read('Besan 500g x 10', 460, known)[0]).toBeNull();
  });
  test('the plain name at quite another price, and the longer one costs just that: asked', () => {
    const two = shop([['Zutra', pc, 40], ['Zutra 10', pc, 8.5]]); // prettier-ignore
    expect(read('Zutra 10 x 8.5', 85, two)[0]).toBeNull();
    expect(read('Zutra 5 x 40', 200, two)).toEqual(['Zutra', 5, 1, '']);
  });
  test('a letter misread, and the shop has it with and without the figure: the price alone does not say which', () => {
    const two = shop([['Tikha masala', pc], ['Tikha masala 10', pc, 22]]); // prettier-ignore
    expect(read('Tekha masala 24 pcs x 22', 528, two)[0]).toBeNull();
  });
  test('two of the very same name at the same price: asked', () => {
    const two = shop([['Badi sew', pc, 50], ['Badi Sew', pc, 50]]); // prettier-ignore
    expect(read('Badi sew 10 pcs', 500, two)[0]).toBeNull();
  });
  test('the plain name and the longer one cost the same: asked', () => {
    const two = shop([['Zutra', pc, 10], ['Zutra 10', pc, 10]]); // prettier-ignore
    expect(read('Zutra 10 x 10', 100, two).slice(0, 2)).toEqual([null, 10]);
  });
  test('a letter misread in "Badi bowl 12 pcs", and five cartons of it', () => {
    const two = shop([['Badi bowl', pc], ['Badi bowl 12 pcs', [['Ctn', 24], ['Pkt']]]]); // prettier-ignore
    expect(read('Bodi bowl 12 pcs 5 ctn', 2500, two).slice(0, 2)).toEqual(['Badi bowl 12 pcs', 5]);
  });
  test('two items of the very same name: the price chooses, and it is to be compared', () => {
    const two = shop([['Badi sew 10/-', pc, 72], ['Badi sew 10', pc, 51]]); // prettier-ignore
    expect(read('Badi sew 10/- 20 pcs x 50', 1000, two)).toEqual(['Badi sew 10', 20, 1, 'check']);
    expect(read('Badi sew 10 20 pcs x 72', 1440, two)).toEqual(['Badi sew 10/-', 20, 1, 'check']);
  });
  test('a letter misread: the nearest name stands before a price that happens to fit', () => {
    const two = shop([['Hing jeera', pc], ['Chana jeera', pc, 38]]); // prettier-ignore
    expect(read('Hong jeera 24 pcs', 912, two)[0]).not.toBe('Chana jeera');
  });
});

describe('what the owner taught for a writing', () => {
  const known = shop(
    [['Badi bowl', pc, 118], ['Steel bowl heavy', pc, 120], ['Sugar', [['Bag', 50], ['Kg']], 42, 2], ['Sugar S30', [['Bag', 50], ['Kg']], 2150]],
    [['Badi bowl 5 pcs', 'Steel bowl heavy'], ['Sugar 2 bag', 'Sugar S30']],
  ); // prettier-ignore
  test('comes before an item that is only called so', () => {
    expect(read('Badi bowl 6 pcs', 720, known).slice(0, 2)).toEqual(['Steel bowl heavy', 6]);
    expect(read('Badi bowl 6 x 120', 720, known).slice(0, 2)).toEqual(['Steel bowl heavy', 6]);
    expect(read('Sugar 3 bag', 6450, known).slice(0, 3)).toEqual(['Sugar S30', 3, 1]);
  });
  test('a name that ends in an x keeps it', () => {
    const max = shop([['Steel bowl heavy', pc, 120], ['Rin', pc, 10]], [['Zu Max 10 pcs', 'Steel bowl heavy']]); // prettier-ignore
    expect(read('Zu Max 6 pcs', 720, max)).toEqual(['Steel bowl heavy', 6, 1, '']);
    // Also where a letter was misread.
    const two = shop([['Surf Ma', pc, 30], ['Surf Max', pc, 30]]); // prettier-ignore
    expect(bill('Sorf Max 6 x 30', 180, two).lines[1]!.item_id).toBe('Surf Max');
    expect(bill('Sorf Max 6', 180, two).lines[1]!.item_id).toBe('Surf Max');
  });
  test('at quite another price it is asked', () => {
    expect(read('Badi bowl 6 pcs', 3000, known)[0]).toBeNull();
  });
  test('a size or a price point of the item stays in the writing', () => {
    const sized = shop([['Good Day', pc, 9], ['Good Day 5', pc, 4.5]], [['Good Day 5 x 20', 'Good Day 5']]); // prettier-ignore
    expect(read('Good Day 6 pcs', 54, sized)).toEqual(['Good Day', 6, 1, '']);
  });
});

describe('a count read clearly', () => {
  const known = shop([['Papad jeera', dozen, 142.86, 2], ['Badi mix', pc, 70]]); // prettier-ignore
  test('stays, though the amount does not divide by it', () => {
    expect(read('Papad jeera - 7 pcs', 1000, known).slice(0, 3)).toEqual(['Papad jeera', 7, 2]);
  });
  test('another reading of a digit is told, and gives way to the usual price', () => {
    const more: Put[3] = { sure: 0.75, or: { 14: '3' } };
    const none = shop([['Papad jeera', dozen]]);
    expect(bill('Papad jeera -68pcs', 567, none, more).ai_note).toContain('looks like 68 pcs, 63 goes into ₹567'); // prettier-ignore
    const usual = shop([['Papad jeera', dozen, 8.34, 2]]); // prettier-ignore
    expect(bill('Papad jeera -68pcs', 567, usual, more).lines[1]!.qty).toBe(68);
  });
  test('a far-fetched reading of a digit is none', () => {
    const none = shop([['Papad jeera', dozen]]);
    const l = bill('Papad jeera -68pcs', 567, none, { sure: 0.95, or: { 14: '3' } }).lines[1]!;
    expect(l.qty).toBe(68);
  });
  test('stays also where the usual price is only near', () => {
    const more: Put[3] = { sure: 0.75, or: { 14: '3' } };
    const usual = shop([['Papad jeera', dozen, 8.6, 2]]); // prettier-ignore
    const l = bill('Papad jeera -68pcs', 567, usual, more).lines[1]!;
    expect([l.qty, l.unit_level, l.flags]).toEqual([68, 2, ['check']]);
  });
  test('is not worked out anew from the usual price where it gives a price too', () => {
    // 10 at ₹98, up from ₹70: not 14.
    expect(read('Badi mix - 10', 980, known)[1]).toBeNull();
    expect(read('Badi mix - 14', 980, known)[1]).toBe(14);
  });
});

describe('a figure or a word that nothing on the line explains', () => {
  const known = shop([
    ['Besan', kg, 45], ['Besan 1kg', pkt, 46], ['Good Day', pc, 9], ['Good Day 10', pc, 8.5], ['Suji', kg, 45], ['Suji 500g', pkt, 23],
    ['Rin bar', pc, 10], ['Atta mini', kg, 72], ['Atta mini Rs 5', pc, 72],
  ]); // prettier-ignore
  test('is never left out without a word: a sign of the size or the price point was misread', () => {
    for (const [text, amount] of [
      ['Suji 5009 10 x 45', 450],
      ['Suji 1K9 10 x 45', 450],
      ['Good Day 1O 12 x 9', 108],
      ['Rin bar 72 24 pcs x 10', 240],
      ['Atta mini Rs S 24', 1728],
    ] as const)
      expect([text, read(text, amount, known)[3]]).toEqual([text, expect.stringMatching(/./)]);
  });
  test('while a line of which all is known needs no look', () => {
    expect(read('Suji 10 x 45', 450, known)).toEqual(['Suji', 10, 1, '']);
    expect(read('Rin bar 24 pcs x 10', 240, known)).toEqual(['Rin bar', 24, 1, '']);
  });
  test('the packet of one kilo at a new price is no loose kilo', () => {
    // Ten packets at ₹90, or ten loose kilos: the 1 of "1kg" is no box of ten.
    const two = shop([['Besan', kg, 90], ['Besan 1kg', pkt]]); // prettier-ignore
    const [item, qty, , flags] = read('Besan 1kg 10 x 90', 900, two);
    expect([item, qty, flags]).toEqual(['Besan 1kg', 10, expect.stringContaining('check')]);
  });
  test('the longer name stands there too, though the short one costs just that', () => {
    const two = shop([['Bulb gold', pc, 5], ['Bulb gold Rs 5', pc, 3]]); // prettier-ignore
    expect(read('Bulb gold Rs 5 100 pcs', 500, two)[3]).toContain('check');
  });
});

describe('what was remembered of an earlier bill', () => {
  const known: Item[] = [
    ['Besan', kg, 90], ['Besan 1kg', pkt, 92], ['Good Day', pc, 9], ['Good Day 10', pc, 8.5], ['Jumbo wash', pc, 5], ['Jumbo wash Rs 10', pc, 8.5],
    ['Lota masala', pkt, 10], ['Lota masala 1 ltr', pc, 10], ['Tel plain', pc, 22], ['Steel bowl', pc, 40],
  ]; // prettier-ignore
  test('"Besan 1kg" is all of that name: a later "Besan" is not the packet', () => {
    const after = shop(known, [['Besan 1kg', 'Besan 1kg'], ['Good Day 10', 'Good Day 10'], ['Good Day 10 Pcs', 'Good Day 10']]); // prettier-ignore
    expect(read('Besan 10 x 90', 900, after)).toEqual(['Besan', 10, 1, '']);
    expect(read('Good Day 12 x 9', 108, after)).toEqual(['Good Day', 12, 1, '']);
  });
  test('the figure of the name stays with it, what was bought does not', () => {
    const after = shop(known, [['Jum wash Rs 10 100-17', 'Jumbo wash Rs 10'], ['Lota masa 1 lt 36 @ 12', 'Lota masala 1 ltr']]); // prettier-ignore
    expect(read('Jum wash Rs 10 5', 50, after)[3]).toContain('check');
    expect(read('Lota masala 20 pkts x 10', 200, after)).toEqual(['Lota masala', 20, 1, '']);
  });
  test('a figure in the middle of a name, and its last one', () => {
    const two = shop([['Zutra 2 min', pc, 12], ['Zutra 2 min 10', pc, 13]], [['Zutra 2 min 10', 'Zutra 2 min 10']]); // prettier-ignore
    expect(read('Zutra 2 min - 5', 60, two).slice(0, 2)).toEqual(['Zutra 2 min', 5]);
  });
  test('its size is that of the item, however it was written', () => {
    const after = shop(known, [['Lota masa 1 lt 36 @ 12', 'Lota masala 1 ltr']]);
    expect(read('Lota masa 1 ltr - 5', 50, after)).toEqual(['Lota masala 1 ltr', 5, 1, '']);
    // Read less clearly, no name counts as exact. The litre costs just this, and is still not on the paper.
    const two = shop([['Lotas Masala', [['Ctn', 12], ['Pkt']], 120], ['Lotas Masala 1 ltr', pc, 10]], [['lotas masa 1 lt 36 @ 12', 'Lotas Masala 1 ltr']]); // prettier-ignore
    expect(read('Lotas Masala 20 pkts X 10', 200, two, { sure: 0.82 })[3]).toContain(
      'name_unclear',
    );
  });
  test('what was taught comes before a name that is only written alike', () => {
    const after = shop([['Dahi 500g', pc], ['Nim dahi', pc]], [['Dahi 500gm 5', 'Nim dahi']]); // prettier-ignore
    expect(read('Dahi 500gms - 12', 480, after)[0]).toBe('Nim dahi');
    // The very name of the item stands before a writing like it.
    expect(read('Dahi 500g - 12', 480, after)[0]).toBe('Dahi 500g');
  });
  test('a pick that went wrong once does not beat an item of just that name', () => {
    const after = shop(known, [['Tel plain 40x22', 'Steel bowl']]);
    expect(read('Tel plain - 20', 800, after)[3]).toContain('check');
  });
});

describe('a rate with its paise apart', () => {
  const known = shop([['Rin bar', pc, 10.25], ['Badi namkin', pc, 52.5]]); // prettier-ignore
  test('is one figure, and its paise are no count', () => {
    for (const text of [
      'Rin bar 24 pcs 10-25',
      'Rin bar 24 pcs 10 25',
      'Rin bar 24 pcs 10,25',
      'Rin bar 24 pcs 10=25',
    ])
      // prettier-ignore
      expect([text, ...read(text, 246, known)]).toEqual([text, 'Rin bar', 24, 1, '']);
    expect(bill('Rin bar 24 pcs 10-25', 246, known).lines[1]!.unit_price_paise).toBe(1025);
    expect(read('Badi namkin 48 pcs 52-50', 2520, known).slice(0, 2)).toEqual(['Badi namkin', 48]);
  });
  test('money is never the count, whichever of the two comes first', () => {
    // 288 pieces at ₹17 would come to the same.
    const piece = shop([['Masala', dozen, 17, 2], ['Rin bar', pc, 10]]); // prettier-ignore
    expect(read('Masala 17 dozen 288/-', 4896, piece).slice(0, 3)).toEqual(['Masala', 17, 1]);
    expect(read('Badi namkin 52.5/- 12', 630, known).slice(0, 2)).toEqual(['Badi namkin', 12]);
    // 15 came to ₹120, where one is ₹12: something was misread.
    const [, qty, , flags] = read('Rin bar 15 pcs 12/-', 120, piece);
    expect(qty).not.toBe(12);
    expect(flags).not.toBe('');
    // 12 at ₹10 would be just right, but the figure with the unit is the count.
    expect(read('Rin bar 15 pcs 12', 120, piece)[1]).not.toBe(12);
    // The 10 was read as letters: 12 at ₹10 would come to the same.
    expect(read('Rin bar IO 12/-', 120, piece)[1]).not.toBe(12);
    const none = shop([['Rin bar', pc]]);
    expect(read('Rin bar 12/- 15', 180, none).slice(0, 2)).toEqual(['Rin bar', 15]);
    // At the price of the last time nothing is left to ask.
    expect(read('Rin bar 12/- 15', 180, shop([['Rin bar', pc, 12]]))).toEqual([
      'Rin bar',
      15,
      1,
      '',
    ]);
    // Also where the count is about what one cost before.
    const usual = shop([['Rin bar', pc, 100]]);
    expect(read('Rin bar 95/- 100', 9500, usual).slice(0, 2)).toEqual(['Rin bar', 100]);
    expect(bill('Rin bar 12/- 15', 180, none).lines[1]!.unit_price_paise).toBe(1200);
    expect(read('Rin bar 15 12/-', 200, none)[1]).toBe(15);
    expect(read('Rin bar 15 pcs 12', 200, none)[1]).toBe(15);
  });
});

describe('the amount gives a price that nobody writes', () => {
  test('one of its figures may be another: to be compared', () => {
    const known = shop([['Badi pen', pc, 92], ['Papad lal', pc, 18]]); // prettier-ignore
    expect(read('Badi pen 100', 9200, known)[3]).toBe('');
    expect(read('Badi pen 100', 9206, known)[3]).toBe('check');
    expect(read('Papad lal 43', 768, known)[3]).toBe('check');
  });
  test('but the very price of the last bill is one', () => {
    const known = shop([['Badi pen', pc, 76.39]]);
    expect(read('Badi pen 72', 5500, known)[3]).toBe('');
  });
  test('"pk" is a packet and "dn" a dozen', () => {
    const known = shop([['Tikona poha', pkt, 22], ['Badi mix', dozen, 144]]); // prettier-ignore
    expect(read('Tikona poha 24 pk 22', 528, known)).toEqual(['Tikona poha', 24, 1, '']);
    expect(read('Badi mix 4 dn 144', 576, known)).toEqual(['Badi mix', 4, 1, '']);
  });
});

test('two items of one name, and only one was ever bought: to be compared, also where a letter was misread', () => {
  const known = shop([['Papad jeera', pc, 40], ['papad Jeera', pc]]); // prettier-ignore
  for (const text of ['Papad jeera - 12', 'Papad jeerra - 12'])
    expect([text, ...read(text, 480, known)]).toEqual([text, 'Papad jeera', 12, 1, 'check']);
  // Also what was remembered of one of them.
  const after = shop([['Soap lal Rs 10', pc, 40], ['Soap lal 10/-', pc]], [['Soap lal ten', 'Soap lal Rs 10']]); // prettier-ignore
  expect(read('Soap lal ten - 12', 480, after)[3]).toBe('check');
});
test('of two items that differ by a sign only, the one that is written letter for letter', () => {
  const known = shop([['Dahi 500ml', pc, 40], ['Dahi 500g', pc, 40], ['Soap lal Rs 10', pc, 8.5], ['Soap lal 10/-', pc, 8.5]]); // prettier-ignore
  expect(read('Dahi 500g - 12', 480, known).slice(0, 2)).toEqual(['Dahi 500g', 12]);
  expect(read('Dahi 500ml - 12', 480, known).slice(0, 2)).toEqual(['Dahi 500ml', 12]);
  expect(read('Soap lal Rs 10 - 12', 102, known)[0]).toBe('Soap lal Rs 10');
  expect(read('Soap lal 10/- - 12', 102, known)[0]).toBe('Soap lal 10/-');
});

describe('a figure behind the very name of an item, and no price to prove it', () => {
  const known = shop([['Kitab lal', dozen], ['Kitab lal Rs 10', pc], ['Haldi gol', pc, 45]]); // prettier-ignore
  test('is the count, to be compared', () => {
    expect(read('Kitab lal Rs 10 - 36', 3906, known)).toEqual(['Kitab lal Rs 10', 36, 1, 'check']);
    expect(read('Haldi gol 40', 1100, known)).toEqual(['Haldi gol', 40, 1, 'check']);
    // 40, or 24 at the price of the last time: asked.
    expect(read('Haldi gol 40', 1080, known)[1]).toBeNull();
  });
  test('unless it may be a size, gives a far-off price, or was hardly read', () => {
    expect(read('Kitab lal 250', 5000, known)[1]).toBeNull();
    expect(read('Haldi gol 3', 1100, known)[1]).toBeNull();
    expect(read('Kitab lal Rs 10 - 36', 3906, known, { sure: 0.8 })[1]).toBeNull();
  });
});

describe('ways to write a line that a third look found', () => {
  test('a lone letter behind the name is no unit', () => {
    const one = shop([['Baniyan', pc, 60], ['Diya lal', pc, 45], ['Diya lal 1', pc, 45], ['Tel gol', [['Ltr']], 90]]); // prettier-ignore
    for (const text of ['Baniyan L 12 x 60', 'Baniyan L - 12', 'Baniyan XL 12 x 60'])
      expect([text, read(text, 720, one)[3]]).not.toEqual([text, '']);
    expect(read('Diya lal l 12 x 45', 540, one)[3]).not.toBe('');
    // Behind a figure it is one.
    expect(read('Baniyan 12 p x 60', 720, one)).toEqual(['Baniyan', 12, 1, '']);
    expect(read('Tel gol 5 l x 90', 450, one)).toEqual(['Tel gol', 5, 1, '']);
  });
  test('"Good Day 5 x 48 pcs": the x is no part of the name', () => {
    const two = shop([['Good Day', pc], ['Good Day 5', pc, 4.5], ['Marie gol', pc, 17], ['Marie gol 10', pc, 8.5]]); // prettier-ignore
    expect(read('Good Day 5 x 48 pcs', 216, two)).toEqual(['Good Day 5', 48, 1, '']);
    expect(read('Marie gol 10 X 24 pcs', 204, two)).toEqual(['Marie gol 10', 24, 1, '']);
    expect(read('Marie gol x 12 pcs', 204, two)).toEqual(['Marie gol', 12, 1, '']);
  });
  test('of two figures that may both be the price, the one that is nearer to it', () => {
    const pen = shop([['Zutra pen', pc, 99]]);
    expect(read('Zutra pen 99 x 100', 9900, pen)).toEqual(['Zutra pen', 100, 1, 'check']);
    expect(read('Zutra pen 100 x 99', 9900, pen)).toEqual(['Zutra pen', 100, 1, '']);
    const lal = shop([['Lota lal', pc, 90]]);
    expect(read('Lota lal 90 x 88', 7920, lal)).toEqual(['Lota lal', 88, 1, 'check']);
    expect(read('Lota lal 88 x 90', 7920, lal)).toEqual(['Lota lal', 88, 1, '']);
    // Between the two nobody can say.
    expect(read('Lota lal 89 x 91', 8099, lal)[3]).toBe('check');
  });
  test('"90.00" is what one costs, but 12.25 kilos are 12.25 kilos', () => {
    const two = shop([
      ['Lota lal', pc, 100],
      ['Haldi gol', kg, 200],
    ]);
    expect(read('Lota lal 90.00 100', 9000, two).slice(0, 2)).toEqual(['Lota lal', 100]);
    expect(read('Haldi gol 12.25 x 200', 2450, two)).toEqual(['Haldi gol', 12.25, 1, '']);
  });
  test('nobody buys a part of a piece: that figure is the rate, whatever unit stands behind it', () => {
    const cell = shop([['Cell lal 9 inch', pc, 99.75]]);
    const l = bill('Cell lal 9 inch 100 97.75 PCS', 9775, cell).lines[1]!;
    expect([l.qty, l.unit_price_paise]).toEqual([100, 9775]);
    const box = shop([['Badi bowl', dozen, 100]]);
    expect(read('Badi bowl 2.5 dz x 100', 250, box).slice(0, 2)).toEqual(['Badi bowl', 2.5]);
  });
  test('the unit behind a figure that is just the price is that of the price', () => {
    const lal = shop([['Pocha lal', pc, 210]]);
    expect(read('Pocha lal 24 210 pcs', 5040, lal)).toEqual(['Pocha lal', 24, 1, 'check']);
    expect(read('Pocha lal 210 24 pcs', 5040, lal).slice(0, 2)).toEqual(['Pocha lal', 24]);
    // Also where the name was not read letter for letter, so that the price has to say which item it is.
    expect(read('Pocna lal 24 210 pcs', 5040, lal)).toEqual(['Pocha lal', 24, 1, 'check']);
  });
  test('"2/pkt" and "24/pcs" are what one costs', () => {
    const jug = shop([['Milan jug', [['Pkt']], 24]]);
    for (const text of ['Milan jug 24/pkt 60', 'Milan jug 60 24/pkt', 'Milan jug 24/- 60'])
      expect([text, ...read(text, 1440, jug)]).toEqual([text, 'Milan jug', 60, 1, '']);
  });
  test('one of it, and its price: not that many at a rupee', () => {
    const one = shop([['Jhadu bada', pc]]);
    expect(read('Jhadu bada 65', 65, one)[1]).toBeNull();
    expect(read('Jhadu bada - 65', 65, one)[1]).toBeNull();
    expect(read('Jhadu bada 65 pcs', 65, one).slice(0, 2)).toEqual(['Jhadu bada', 65]);
    expect(read('Jhadu bada 65', 130, one).slice(0, 2)).toEqual(['Jhadu bada', 65]);
  });
  test('kilos at the usual price, and units written another way', () => {
    const shelf = shop([
      ['Haldi gol', kg, 20],
      ['Milan jug', [['Pkt']], 24],
      ['Rin bar', pc, 10],
    ]);
    for (const text of ['Haldi gol 2 kg', 'Haldi gol x 2 kg', 'Haldi gol 2 kilo'])
      expect([text, ...read(text, 40, shelf)]).toEqual([text, 'Haldi gol', 2, 1, '']);
    expect(read('Haldi gol 2 kg', 43, shelf)).toEqual(['Haldi gol', 2, 1, 'check']);
    for (const text of ['Milan jug x 6 pck', 'Milan jug 6 pck', 'Milan jug 6 pkt'])
      expect([text, ...read(text, 144, shelf)]).toEqual([text, 'Milan jug', 6, 1, '']);
    for (const text of ['Rin bar 12 pes', 'Rin bar 12 pieces', 'Rin bar x 12 piece'])
      expect([text, ...read(text, 120, shelf)]).toEqual([text, 'Rin bar', 12, 1, '']);
  });
  test('and each is that unit of the item', () => {
    const shelf = shop([['Haldi gol', [['Bag', 30], ['Kg']], 20, 2], ['Milan jug', [['Ctn', 12], ['Pkt']], 24, 2], ['Rin bar', [['Dozen', 12], ['Pc']], 10, 2], ['Dori gol', [['Box', 10], ['Pc']], 500]]); // prettier-ignore
    for (const [text, amount, name, qty, level] of [
      ['Haldi gol 3 kilo', 66, 'Haldi gol', 3, 2],
      ['Milan jug 6 pck', 160, 'Milan jug', 6, 2],
      ['Rin bar 7 pes', 77, 'Rin bar', 7, 2],
      ['Dori gol 4 boxes', 2200, 'Dori gol', 4, 1],
    ] as const)
      expect([text, ...read(text, amount, shelf).slice(0, 3)]).toEqual([text, name, qty, level]);
    expect(read('Rin bar 7 pes', 77, shelf)[3]).not.toContain('unit_unclear');
    // Never bought: only the paper says it.
    const fresh = shop([['Haldi gol', [['Bag', 30], ['Kg']]], ['Milan jug', [['Ctn', 12], ['Pkt']]], ['Rin bar', [['Dozen', 12], ['Pc']]]]); // prettier-ignore
    for (const [text, amount, name, qty] of [
      ['Haldi gol x 3 kilo', 66, 'Haldi gol', 3],
      ['Milan jug x 6 pck', 160, 'Milan jug', 6],
      ['Rin bar x 7 pes', 77, 'Rin bar', 7],
    ] as const)
      expect([text, ...read(text, amount, fresh).slice(0, 3)]).toEqual([text, name, qty, 2]);
  });
  test('a discount on the line itself', () => {
    const l = bill('Rin bar 24 x 10 - 5%', 228, shop([['Rin bar', pc, 10]])).lines[1]!;
    expect([l.item_id, l.qty, l.unit_price_paise, l.flags]).toEqual(['Rin bar', 24, 0, ['check']]);
  });
  test('the count said twice, in dozens and in pieces', () => {
    const two = shop([['Jeera lal', dozen, 114, 2]]);
    expect(read('Jeera lal 6 Dz 72 pcs', 8208, two)).toEqual(['Jeera lal', 6, 1, 'check']);
    // And ₹8,208 are 6 dz at the usual price, where the name was not read letter for letter.
    const both = shop([['Zutra special namkin', [['Dozen', 12], ['Pc']], 1368]]);
    expect(read('Zutra speciel namkin 6 Dz 72 pcs', 8208, both)).toEqual(['Zutra special namkin', 6, 1, 'check']); // prettier-ignore
  });
  test('36 is no 3 kg while it gives a price in quarter rupees', () => {
    const plain = shop([['Bowl plain', [['Pkt']], 214.25]]);
    expect(read('Bowl plain - 36', 7713, plain)).toEqual(['Bowl plain', 36, 1, '']);
  });
  test('"pila" is no "nila", and "Atta" may be another one than "Atta 5kg"', () => {
    const shelf = shop([
      ['Dori nila', pc, 45],
      ['Zutra atta 5kg', pc, 45],
    ]);
    expect(read('Dori pila 10 x 45', 450, shelf)[3]).not.toBe('');
    expect(read('Zutra atta 10 x 45', 450, shelf)[3]).not.toBe('');
    const long = shop([['Zutra special chai nila', pc, 45], ['Kamdhu special namkin gol 5kg', pc, 45]]); // prettier-ignore
    expect(read('Zutra special chai pila 10 x 45', 450, long)[3]).not.toBe('');
    expect(read('Kamdhu special namkin gol 10 x 45', 450, long)[3]).not.toBe('');
    expect(read('Kamdhu special namkim gol 10 x 45', 450, long)[3]).not.toBe('');
    // Told once, it is.
    const told = shop([['Zutra atta 5kg', pc, 45]], [['Zutra atta 12 x 45', 'Zutra atta 5kg']]);
    expect(read('Zutra atta 10 x 45', 450, told)).toEqual(['Zutra atta 5kg', 10, 1, '']);
  });
  test('a count in front is no part of the name', () => {
    const two = shop([
      ['Dal small', pc, 0.75],
      ['Dal small 20', pc, 0.75],
    ]);
    expect(read('20 Dal small', 15, two)).toEqual(['Dal small', 20, 1, '']);
    expect(read('Dal small 20', 15, two)[3]).not.toBe('');
  });
  test('what stands behind an @ or "Rs" is what one costs', () => {
    const cup = shop([['Tiffin xl', pc, 48]]);
    expect(read('Tiffin xl @47 48 piece', 2256, cup)).toEqual(['Tiffin xl', 48, 1, '']);
    expect(read('Tiffin xl @ 47 48', 2256, cup).slice(0, 2)).toEqual(['Tiffin xl', 48]);
    expect(read('Tiffin xl Rs 47 48 pcs', 2256, cup)).toEqual(['Tiffin xl', 48, 1, '']);
    expect(read('Tiffin xl Rs. 47 48', 2256, cup).slice(0, 2)).toEqual(['Tiffin xl', 48]);
    expect(read('Tiffin xl ₹47 48', 2256, cup).slice(0, 2)).toEqual(['Tiffin xl', 48]);
    // The usual way round.
    expect(read('Tiffin xl 47 @ 48', 2256, cup)).toEqual(['Tiffin xl', 47, 1, '']);
    expect(read('Tiffin xl 47 pcs Rs 48', 2256, cup)).toEqual(['Tiffin xl', 47, 1, '']);
  });
  test('200 ml of a thing is not its 200 g', () => {
    const jar = shop([
      ['Zutra kesar 200g', pc, 114],
      ['Zutra tel 1 kg', pc, 114],
    ]);
    expect(read('Zutra kesar 200 ml 10 pcs', 1140, jar)).toEqual(['Zutra kesar 200g', 10, 1, 'check']); // prettier-ignore
    expect(read('Zutra tel 1 ltr 10 pcs', 1140, jar)).toEqual(['Zutra tel 1 kg', 10, 1, 'check']);
    expect(read('Zutra kesar 200 gm 10 pcs', 1140, jar)).toEqual(['Zutra kesar 200g', 10, 1, '']);
  });
  test('the fifth line is not the "Mug 5"', () => {
    const mugs = shop([['Pahadi mug 5', pc, 72]]);
    expect(read('5. Pahadi mug 6 pcs x 72', 432, mugs)[3]).not.toBe('');
    for (const n of ['5.', '4.', '14)', '4 .', '7.'])
      expect([n, ...read(`${n} Pahadi mug 5 6 pcs x 72`, 432, mugs)]).toEqual([n, 'Pahadi mug 5', 6, 1, '']); // prettier-ignore
    // A bare figure in front may be a count, and so may the number of the line when no other stands there.
    expect(read('4 Pahadi mug 5 6 pcs x 72', 432, mugs)[3]).toBe('check');
    expect(read('6. Pahadi mug 5 72', 432, mugs)[3]).not.toBe('');
  });
});
