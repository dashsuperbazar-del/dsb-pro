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
const read = (text: string, amount: number, known: Known) => {
  const l = bill(text, amount, known).lines[1]!;
  return [
    l.flags.includes('name_unclear') ? null : l.item_id,
    l.flags.includes('qty_unclear') ? null : l.qty,
    l.unit_level,
    l.flags.join(),
  ];
};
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
      expect([text, ...read(text, amount, known)]).toEqual([text, 'Haldi gol', qty, 1, 'check']);
  });
  test('pieces are counted whole: there the part is the rate', () => {
    expect(read('Rin bar 9.75 x 10', 97.5, known)).toEqual(['Rin bar', 10, 1, '']);
    expect(read('Rin bar 9.50 x 10', 95, known)).toEqual(['Rin bar', 10, 1, '']);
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
    expect(read('Besan 2 kg', 180, known)).toEqual(['Besan', 2, 1, 'check']);
    expect(read('Good Day 5 x 9', 45, known)).toEqual(['Good Day', 5, 1, 'check']);
    expect(read('Zutra 20 pcs x 17', 340, known)[1]).toBe(20);
    expect(read('Zutra 10 pkt x 17', 170, known)[1]).toBe(10);
  });
  test('a figure that is neither count nor rate is of the name', () => {
    const two = shop([['Hing jeera', pc, 24], ['Hing jeera 10', pc]]); // prettier-ignore
    expect(read('Hing jeera 10 24', 576, two)).toEqual([
      'Hing jeera 10',
      null,
      1,
      'qty_unclear,check',
    ]);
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
