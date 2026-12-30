import { describe, expect, test } from 'vitest';
import { fakePage, type Put } from './fakePage';
import type { Known } from './names';
import { readBill, type About } from './readBill';

// A person reads "- 3 Dz" where the model gives "-3Dn.": the unit from its shape, the count because the amount divides by
// it. Shapes as the model gave them on three bills by hand; names and figures are made up.
const about: About = {
  today: '2026-12-28',
  shopName: 'My Shop',
  parties: [],
  supplierId: null,
  supplierName: 'Zutra Traders',
  note: null,
};
const none: Known = { items: [], bought: [], written: [] };
const by = { sure: 0.9 };
/** The line between two plain ones, and the total. */
const line = (text: string, amount: number, known = none, more: Put[3] = by) => {
  const put: Put[] = [
    ['Date 27/12/26', 600, 60],
    ['Hing dabba 4x90', 80, 300, by],
    ['360', 800, 300, by],
    [text, 80, 380, more],
    [String(amount), 800, 380, by],
    ['Haldi 2x75', 80, 460, by],
    ['150', 800, 460, by],
    [String(510 + amount), 800, 540, by],
  ];
  return readBill([fakePage(put)], about, known)!.lines[1]!;
};
const said = (l: ReturnType<typeof line>) => [
  l.flags.includes('qty_unclear') ? null : l.qty,
  /\s(Dz|pcs|kg|case)(?: \d)?$/.exec(l.source_text)?.[1] ?? null,
];

describe('a count and its unit in quick writing', () => {
  const list: [text: string, amount: number, qty: number, unit: string][] = [
    ['Badi mix 6D.', 1080, 6, 'Dz'],
    ['Badi mix-3Dn.', 1230, 3, 'Dz'],
    ['Badi mixe2Br.', 690, 2, 'Dz'],
    ['Badi mix - 5 Dr', 900, 5, 'Dz'],
    ['Papad jeera -6ps.', 438, 6, 'pcs'],
    ['Papad jeera -6 pm.', 246, 6, 'pcs'],
    ['Papad jeera -3 pn 7', 261, 3, 'pcs'],
    ['Papad jeera - 12 pe', 1020, 12, 'pcs'],
    ['Sewai lamba-206 -', 2440, 20, 'kg'],
    ['Sewai lamba -156p', 1830, 15, 'kg'],
    ['Sewai lamba - 25 ky', 3050, 25, 'kg'],
    ['Sonpapdi gol -lofs', 3260, 1, 'case'],
    ['Sonpapdi gol - 2 c/s', 3260, 2, 'case'],
    ['Sonpapdi gol - 2cls', 3260, 2, 'case'],
  ];
  for (const [text, amount, qty, unit] of list)
    test(`"${text}" for ${amount} is ${qty} ${unit}`, () => {
      const l = line(text, amount);
      expect(said(l)).toEqual([qty, unit]);
      expect(l.printed_line_total_paise).toBe(amount * 100);
      // Read from its shape: the owner compares it with the piece of the photo.
      expect(l.flags).toContain('check');
      expect(l.source_text).toMatch(/^(?:Badi mixe?|Papad jeera|Sewai lamba|Sonpapdi gol) \d/);
    });

  test('a digit read wrong: the only near one that divides the amount', () => {
    const l = line('Papad jeera -68pcs', 567, none, { sure: 0.75, or: { 14: '3' } });
    expect(said(l)).toEqual([63, 'pcs']);
    expect(l.flags).toContain('check');
  });
});

test('"-36p" may be 36 pieces or 3 kg: as it reads, to be compared, unless the amount divides by one of them only', () => {
  for (const [text, amount, qty] of [
    ['Sewai lamba -36p', 360, 36],
    ['Sewai lamba -16p', 72, 16],
  ] as const) {
    // prettier-ignore
    const l = line(text, amount);
    expect([l.qty, l.flags.includes('check'), /kg/.test(l.source_text)]).toEqual([
      qty,
      true,
      false,
    ]);
  }
  expect(said(line('Sewai lamba -36p', 370.5))).toEqual([3, 'kg']);
  expect(said(line('Sewai lamba -6p', 372))).toEqual([6, 'pcs']);
});

describe('what is no such count stays asked for, or as it was', () => {
  test('the amount does not divide by it', () => {
    for (const [text, amount] of [
      ['Badi mix-7Dm.', 1230],
      ['Sewai lamba-206', 2447],
      ['Papad jeera -9 pm.', 1000],
    ] as const)
      // prettier-ignore
      expect([text, said(line(text, amount))[0]]).toEqual([text, null]);
  });
  test('a size at the end of the name is no count', () => {
    for (const text of [
      'Badi mix 500g',
      'Badi mix 1kg',
      'Badi mix 200gm',
      'Badi 750ml',
      'Badi mix 5kg',
    ])
      expect(line(text, 1000).source_text.replace(/(\d) /, '$1')).toBe(text);
  });
  test('grams and millilitres are never a count', () => {
    for (const text of ['Badi mix 500g', 'Badi mix 200gm', 'Badi 750ml', 'Badi mix - 500 g'])
      expect([text, line(text, 1000).flags.includes('qty_unclear')]).toEqual([text, true]);
  });
  test('kilos without a dash may be the size: not taken for the count of quick writing', () => {
    // Its unit is asked, and the dash stays in what was written: it was not read as "5 kg" of quick writing.
    expect(line('Badi mix 5kg', 1000).flags).toContain('unit_unclear');
    expect(line('Badi mix - 1 kg', 1000).source_text).toBe('Badi mix - 1 kg');
  });
  test('without a dash or a space it is a part of the name', () => {
    for (const text of ['Badi2p', 'Badiya1c5', 'Badi3k'])
      expect([text, said(line(text, 900))[1]]).toEqual([text, null]);
  });
  test('every amount divides by one: its unit has to be written out', () => {
    expect(said(line('Badi mix - 1 Dr', 900))[0]).toBe(null);
    expect(said(line('Badi mix - 1 Dz', 900))).toEqual([1, 'Dz']);
  });
  test('a bare figure is not cut into a count and a unit', () => {
    const l = line('Sewai lamba - 206', 2060);
    expect([l.source_text, l.flags.includes('qty_unclear')]).toEqual(['Sewai lamba - 206', true]);
  });
  test('two near figures that both divide the amount', () => {
    const l = line('Papad jeera -68pcs', 882, none, { sure: 0.75, or: { 13: '9', 14: '3' } });
    expect([l.qty, l.flags.includes('check')]).toEqual([68, true]);
  });
  test('units that are written out keep their meaning', () => {
    expect(said(line('Badi mix - 5 pkt', 900))[0]).toBe(5);
    expect(line('Badi mix - 5 pkt', 900).source_text).toMatch(/5 pkt/);
    expect(line('Badi mix - 5 box', 900).source_text).toMatch(/5 box/);
    expect(line('Badi mix - 5 bag', 900).source_text).toMatch(/5 bag/);
  });
  test('a unit written out in one word with the name, also where the rate has paise', () => {
    for (const [text, qty] of [
      ['Badi mix-10pkt.', 10],
      ['Badi mix-7box', 7],
      ['Badi mix-3ctn', 3],
    ] as const) {
      const l = line(text, 1000);
      expect([text, l.qty, l.flags.includes('qty_unclear')]).toEqual([text, qty, false]);
      expect(l.source_text).toBe(`Badi mix ${text.slice(9).replace(/(\d)([a-z]+).?/, '$1 $2')}`);
    }
  });
  test('a name of one letter and a figure', () => {
    const l = line('G7 -6 c/s.', 882);
    expect([l.qty, l.source_text]).toEqual([6, 'G7 6 case']);
  });
  test('two figures that give the amount: the count is not the only one kept', () => {
    const l = line('Badi mix 180/- 5pkt', 900);
    expect([l.qty, l.unit_price_paise]).toEqual([5, 18000]);
  });
  test('count times rate comes first', () => {
    const l = line('Badi mix 6x180', 1080);
    expect([l.qty, l.unit_price_paise]).toEqual([6, 18000]);
  });
});

describe('the day of the bill without its stroke', () => {
  const bill = (day: string, y = 700) =>
    readBill(
      [fakePage([['Hing dabba 4x90', 80, 300, by], ['360', 800, 300, by], ['Haldi 2x75', 80, 380, by], ['150', 800, 380, by], ['510', 800, 460, by], [day, 120, y, by]])], // prettier-ignore
      about,
      none,
    )!;
  test('"2712" alone under the bill, two days of the last week', () => {
    for (const [text, day] of [
      ['2712', '2026-12-27'],
      ['2812', '2026-12-28'],
      ['2312.', '2026-12-23'],
    ] as const) {
      // prettier-ignore
      const b = bill(text);
      expect([text, b.bill_date]).toEqual([text, day]);
      expect(b.ai_note).not.toMatch(/Date not read/);
      // It may be a balance all the same: told.
      expect(b.ai_note).toContain(`"${text}" is taken as the date`);
    }
    expect(bill('2712', 60).bill_date).toBe('2026-12-27');
  });
  test('two of them: nobody can say which', () => {
    const b = readBill(
      [fakePage([['2712', 120, 60, by], ['Hing dabba 4x90', 80, 300, by], ['360', 800, 300, by], ['Haldi 2x75', 80, 380, by], ['150', 800, 380, by], ['510', 800, 460, by], ['2812', 120, 700, by]])], // prettier-ignore
      about,
      none,
    )!;
    expect(b.bill_date).toBe(undefined);
  });
  test('any other figure is none, and is told', () => {
    for (const text of ['2912', '1112', '2811', '3145', '4517']) {
      const b = bill(text);
      expect([text, b.bill_date]).toEqual([text, undefined]);
      expect(b.ai_note).toMatch(new RegExp(text));
    }
  });
});

describe('a name of two digits', () => {
  const bill = (names: string[]) =>
    readBill(
      [
        fakePage([
          ...names.flatMap((n, i): Put[] => [
            [`${n} > ${i + 2} x 130`, 80, 300 + i * 80, by],
            [String((i + 2) * 130), 800, 300 + i * 80, by],
          ]),
          [String(names.reduce((s, _, i) => s + (i + 2) * 130, 0)), 800, 300 + names.length * 80, by], // prettier-ignore
        ]),
      ],
      about,
      none,
    )!.lines.map((l) => l.source_text.split(/ (?:>|\d+ ×)/)[0]);
  test('among short codes it is one of them, not the line above once more', () => {
    expect(bill(['P1', 'Zutra', '55', 'G2'])).toEqual(['P1', 'Zutra', '55', 'G2']);
  });
  test('else it is a size of the line above, as before', () => {
    expect(bill(['Badi', 'Zutra', '55', 'Hing'])).toEqual(['Badi', 'Zutra', 'Zutra 55', 'Hing']);
  });
});

describe('the unit on the paper and what the item cost before', () => {
  const item = { id: 'i1', name: 'Badi mix gold', units: [{ level: 1 as const, name: 'Dozen', holds: 12 }, { level: 2 as const, name: 'Pc' }] }; // prettier-ignore
  const read = (text: string, amount: number, level: 1 | 2, rupees: number) => {
    const known: Known = { items: [item], bought: [{ itemId: 'i1', partyId: null, level, paise: rupees * 100 }], written: [] }; // prettier-ignore
    const l = line(text, amount, known);
    return [l.item_id, l.qty, l.unit_level, l.flags.filter((f) => f !== 'check')];
  };
  test('bought by the dozen, billed in pieces, and the other way round', () => {
    expect(read('Badi mix gold - 36 pcs', 1224, 1, 408)).toEqual(['i1', 36, 2, []]);
    expect(read('Badi mix gold -36pm.', 1224, 1, 408)).toEqual(['i1', 36, 2, []]);
    expect(read('Badi mix gold-3Dn.', 1224, 2, 34)).toEqual(['i1', 3, 1, []]);
    expect(read('Badi mix gold - 12 pc', 408, 1, 408)).toEqual(['i1', 12, 2, []]);
  });
  test('the unit it was bought in, with nothing to compare when it costs the same', () => {
    const known: Known = { items: [item], bought: [{ itemId: 'i1', partyId: null, level: 1, paise: 40800 }], written: [] }; // prettier-ignore
    expect(line('Badi mix gold-3Dn.', 1224, known).flags).toEqual([]);
  });
  test('no unit on the paper: the one whose price it is, else it is asked', () => {
    expect(read('Badi mix gold 3 x 408', 1224, 2, 34)).toEqual(['i1', 3, 1, []]);
    expect(read('Badi mix gold 36 x 34', 1224, 1, 408)).toEqual(['i1', 36, 2, []]);
    expect(read('Badi mix gold 3 x 96', 288, 2, 34)[3]).toEqual(['unit_unclear']);
  });
  test('at quite another price: as the paper says, to be compared', () => {
    for (const [text, level, rupees, qty, unit] of [
      ['Badi mix gold - 36 pcs', 1, 408, 36, 2],
      ['Badi mix gold-3Dn.', 2, 34, 3, 1],
    ] as const) {
      // prettier-ignore
      const known: Known = { items: [item], bought: [{ itemId: 'i1', partyId: null, level, paise: rupees * 100 }], written: [] }; // prettier-ignore
      const l = line(text, 2880, known);
      expect([l.item_id, l.qty, l.unit_level, l.flags]).toEqual(['i1', qty, unit, ['check']]);
    }
  });
  test('a price that is only worked out does not make a doubtful name sure', () => {
    expect(read('Badi mix gala - 36 pcs', 1224, 1, 408)[3]).toContain('name_unclear');
    expect(read('Badi mix gala - 36 pcs', 1224, 2, 34)[3]).toEqual([]);
  });
  test('nor does it choose the unit unless it is about the same', () => {
    expect(read('Badi mix gold 3 x 490', 1470, 2, 34)[3]).toEqual(['unit_unclear']);
  });
  test('the other figure of the two as the count: only at about the same price, and no absurd one', () => {
    expect(read('Badi mix gold 20 x 202', 4040, 2, 24)).toEqual(['i1', 20, 1, ['unit_unclear']]);
    expect(read('Badi mix gold 36 x 6854', 246744, 1, 408)).toEqual(['i1', 36, 1, ['unit_unclear']]); // prettier-ignore
    expect(read('Badi mix gala 24 pcs x 18', 432, 2, 26)[3]).toContain('name_unclear');
  });
  test('nearly the same name at a price a little higher: its unit makes the two prices one', () => {
    expect(read('Badi mix gald - 36 pcs', 1440, 1, 408)).toEqual(['i1', 36, 2, []]);
    expect(read('Badi mix gald 3 dz x 480', 1440, 2, 34)).toEqual(['i1', 3, 1, []]);
  });
  test('the unit remembered for a writing does not stand against the price', () => {
    const known: Known = { items: [item], bought: [{ itemId: 'i1', partyId: null, level: 1, paise: 489600 }], written: [{ partyId: null, text: 'Badi mix gold 9 x 20', itemId: 'i1', level: 1 }] }; // prettier-ignore
    const l = line('Badi mix gold 36 x 24', 864, known);
    expect([l.item_id, l.qty, l.flags]).toEqual(['i1', 36, ['unit_unclear', 'check']]);
  });
  test('remembered writing at quite another price is asked: only the name itself stands at any price', () => {
    const known: Known = { items: [item], bought: [{ itemId: 'i1', partyId: null, level: 1, paise: 489600 }], written: [{ partyId: null, text: 'Zq Bs6 9 x 20', itemId: 'i1', level: 1 }] }; // prettier-ignore
    expect(line('Zq Bs6 36 x 24', 864, known).flags).toContain('name_unclear');
  });
});

describe('count and rate standing clear on the line say which item it is', () => {
  const item = { id: 'b', name: 'Badi bowl', units: [{ level: 1 as const, name: 'Dozen', holds: 12 }, { level: 2 as const, name: 'Pc' }] }; // prettier-ignore
  const read = (text: string, amount: number, paise = 8500, level: 1 | 2 = 2) => {
    const known: Known = { items: [item, { ...item, id: 'c', name: 'Badi bowl lid' }], bought: [{ itemId: 'b', partyId: null, level, paise }], written: [] }; // prettier-ignore
    const l = line(text, amount, known);
    return [
      l.item_id,
      l.qty,
      l.unit_level,
      l.unit_price_paise,
      l.flags.filter((f) => f !== 'check'),
    ];
  };
  for (const text of [
    '4x85',
    '4 x85',
    '4x 85',
    '4 x 85',
    '4 X 85',
    '4 * 85',
    '4 @ 85',
    '4 pcs x 85',
    '4 pcs 85',
    '4pcs x85',
    '- 4 x 85/-',
    '85 x 4',
    '4 85',
  ])
    // prettier-ignore
    test(`"${text}"`, () => expect(read(`Badi bowl ${text}`, 340)).toEqual(['b', 4, 2, 8500, []]));
  test('by the dozen', () => {
    expect(read('Badi bowl 2 dz x 1020', 2040)).toEqual(['b', 2, 1, 102000, []]);
    expect(read('Badi bowl 2 x 1020', 2040, 102000, 1)).toEqual(['b', 2, 1, 102000, []]);
  });
  test('at quite another price its unit is asked for', () => {
    expect(read('Badi bowl 4 x 45', 180)).toEqual(['b', 4, 1, 4500, ['unit_unclear']]);
  });
});

describe('the same writing as last time, with another count', () => {
  const item = { id: 'g', name: 'Something Gold', units: [{ level: 1 as const, name: 'Dozen', holds: 12 }, { level: 2 as const, name: 'Pc' }] }; // prettier-ignore
  for (const [old, now, amount, qty, level, paise] of [
    ['Zq bowl 4 pcs x 85', 'Zq bowl 6 pcs x 85', 510, 6, 2, 8500],
    ['Zq bowl 4 x 85', 'Zq bowl 7 x 85', 595, 7, 2, 8500],
    ['Zq bowl 4 85', 'Zq bowl 6 85', 510, 6, 2, 8500],
    ['Zq bowl 4x85', 'Zq bowl 12x85', 1020, 12, 2, 8500],
    ['Zq bowl 4 dz 85', 'Zq bowl 2 dz 85', 170, 2, 1, 8500],
    ['Zq bowl 500g 4 x 85', 'Zq bowl 500g 6 x 85', 510, 6, 2, 8500],
    ['Zq bowl-3Dn.', 'Zq bowl-5Dn.', 1500, 5, 1, 30000],
    // As it was written down before this version, and as it is now.
    ['Zq bowl 3 Dz', 'Zq bowl-5Dn.', 1500, 5, 1, 30000],
  ] as const)
    test(`"${old}", now "${now}"`, () => {
      const l = line(now, amount, { items: [item], bought: [{ itemId: 'g', partyId: null, level, paise }], written: [{ partyId: null, text: old, itemId: 'g', level }] }); // prettier-ignore
      expect([l.item_id, l.qty, l.unit_level, l.flags.filter((f) => f !== 'check')]).toEqual(['g', qty, level, []]); // prettier-ignore
    });
  test('a size of the name stays: 500 g is not 1 kg', () => {
    const l = line('Zq bowl 1kg 6 x 85', 510, { items: [item], bought: [{ itemId: 'g', partyId: null, level: 2, paise: 8500 }], written: [{ partyId: null, text: 'Zq bowl 500g 4 x 85', itemId: 'g', level: 2 }] }); // prettier-ignore
    expect(l.flags).toContain('name_unclear');
  });
});

describe('the exact name wins over a price that happens to fit', () => {
  const unit = [{ level: 1 as const, name: 'Pc' }];
  const known: Known = {
    items: [{ id: 'dal', name: 'Moong dal', units: unit }, { id: 'gold', name: 'Moong gold', units: unit }, { id: 'size', name: 'Moong dal 1kg', units: unit }], // prettier-ignore
    bought: [{ itemId: 'dal', partyId: null, level: 1, paise: 6600 }, { itemId: 'gold', partyId: null, level: 1, paise: 9200 }], // prettier-ignore
    written: [],
  };
  test('at a new price it is the item all the same, to be compared, and both prices are told', () => {
    const l = line('Moong dal 24 x 92', 2208, known);
    expect([l.item_id, l.qty, l.unit_price_paise, l.flags]).toEqual(['dal', 24, 9200, ['check']]);
  });
  test('its size is part of the name', () => {
    expect(line('Moong dal 1kg 24 x 92', 2208, known).item_id).toBe('size');
    expect(line('Moong dal 500g 24 x 92', 2208, known).flags).toContain('name_unclear');
  });
  test('two items of one name: asked', () => {
    const twice = { ...known, items: [...known.items, { id: 'dal2', name: 'MOONG DAL', units: unit }] }; // prettier-ignore
    expect(line('Moong dal 24 x 92', 2208, twice).flags).toContain('name_unclear');
  });
  test('writing that is hard to read: asked', () => {
    expect(line('Moong dal 24 x 92', 2208, known, { sure: 0.7 }).flags).toContain('name_unclear');
  });
});
describe('which of the two figures is the count', () => {
  const item = { id: 'b', name: 'Bhuja sew', units: [{ level: 1 as const, name: 'Pkt' }] };
  const read = (text: string, amount: number, rupees: number) => {
    const l = line(text, amount, { items: [item], bought: [{ itemId: 'b', partyId: null, level: 1, paise: rupees * 100 }], written: [] }); // prettier-ignore
    return [l.qty, l.unit_price_paise / 100];
  };
  test('the first, unless it is what one cost before', () => {
    expect(read('Bhuja sew 20 x 202', 4040, 24)).toEqual([20, 202]);
    expect(read('Bhuja sew 20 x 202', 4040, 210)).toEqual([20, 202]);
    expect(read('Bhuja sew 202 x 20', 4040, 210)).toEqual([20, 202]);
    // Nobody buys 6,854 of anything, whatever 36 was the price of.
    expect(read('Bhuja sew 36 x 6854', 246744, 34)).toEqual([36, 6854]);
  });
  test('the one with a unit, whatever it cost before', () => {
    expect(read('Bhuja sew 24 pkt x 18', 432, 26)).toEqual([24, 18]);
    expect(read('Bhuja sew 18 x 24 pkt', 432, 26)).toEqual([24, 18]);
  });
});

test('the x at the end of a name is a letter of it', () => {
  const known: Known = { items: [{ id: 'm', name: 'Badi mix', units: [{ level: 1, name: 'Kg' }] }, { id: 'n', name: 'Badi mil', units: [{ level: 1, name: 'Kg' }] }], bought: [], written: [] }; // prettier-ignore
  for (const text of ['Badi mix 5 kg', 'Badi mix - 5 kg', 'Badi mix x 5 kg', 'Badi mix x5kg'])
    expect([text, line(text, 1000, known).item_id, line(text, 1000, known).flags.includes('name_unclear')]).toEqual([text, 'm', false]); // prettier-ignore
});
describe('an item whose own name ends in a size', () => {
  const unit = [{ level: 1 as const, name: 'Pkt' }];
  const items = [{ id: 'five', name: 'Badi mix 5kg', units: unit }, { id: 'one', name: 'Badi mix 1kg', units: unit }]; // prettier-ignore
  const price = (itemId: string, rupees: number) => ({ itemId, partyId: null, level: 1 as const, paise: rupees * 100 }); // prettier-ignore
  const known: Known = { items, bought: [price('five', 500), price('one', 110)], written: [] };
  const read = (text: string, amount: number, k = known) => {
    const l = line(text, amount, k);
    return [l.item_id, l.flags.includes('qty_unclear') ? null : l.qty, l.flags.includes('name_unclear')]; // prettier-ignore
  };
  test('is that item, and its size is no count', () => {
    expect(read('Badi mix 5kg', 1000)).toEqual(['five', 2, false]);
    expect(read('Badi mix 1 kg', 1100)).toEqual(['one', 10, false]);
    expect(read('Badi mix 5kg 3', 1500)).toEqual(['five', 3, false]);
  });
  test('never bought: the count is asked, not taken from the size', () => {
    expect(read('Badi mix 5kg', 1000, { ...known, bought: [] })).toEqual(['five', null, false]);
  });
  test('sold loose too, under the name without the size: the kilos are the count, at their price', () => {
    const loose = { id: 'kg', name: 'Badi mix', units: [{ level: 1 as const, name: 'Kg' }] };
    const l = line('Badi mix 5kg', 1000, { ...known, items: [...items, loose], bought: [...known.bought, price('kg', 200)] }); // prettier-ignore
    expect([l.item_id, l.qty]).toEqual(['kg', 5]);
  });
});

describe('figures inside or at the end of a name', () => {
  const unit = [{ level: 1 as const, name: 'Pc' }];
  const make = (...names: [name: string, rupees: number | null][]): Known => ({
    items: names.map(([name]) => ({ id: name, name, units: unit })),
    bought: names.flatMap(([name, r]) => (r === null ? [] : [{ itemId: name, partyId: null, level: 1 as const, paise: r * 100 }])), // prettier-ignore
    written: [],
  });
  const read = (text: string, amount: number, known: Known) => {
    const l = line(text, amount, known);
    return [l.flags.includes('name_unclear') ? null : l.item_id, l.flags.includes('qty_unclear') ? null : l.qty]; // prettier-ignore
  };
  const points = make(['Zutra 5', 4], ['Zutra 10', 8.5], ['Zutra 20/-', 17]);
  test('the price point of a name is no count and no rate', () => {
    expect(read('Zutra 10 - 3 pcs', 30, points)).toEqual(['Zutra 10', 3]);
    expect(read('Zutra 10 24 x 8.5', 204, points)).toEqual(['Zutra 10', 24]);
    expect(read('Zutra 5 12 x 4', 48, points)).toEqual(['Zutra 5', 12]);
    expect(read('Zutra 20 12 x 17', 204, points)).toEqual(['Zutra 20/-', 12]);
  });
  test('kilos behind such a name are the count', () => {
    const sized = make(['Zutra gol 100g', null], ['Zutra gol 100g special', null]);
    expect(read('Zutra gol 100g 1 kg x 23', 23, sized)).toEqual(['Zutra gol 100g', 1]);
    expect(read('Zutra gol 100g special 6 kg x 40', 240, sized)).toEqual(['Zutra gol 100g special', 6]); // prettier-ignore
    expect(read('Zutra 10 3 kg x 84', 252, points)).toEqual(['Zutra 10', 3]);
    expect(line('Zutra 10 3 kg x 84', 252, points).unit_price_paise).toBe(8400);
    expect(read('Zutra 10 3 kg', 26, points)).toEqual(['Zutra 10', 3]);
  });
  test('sold under the plain name too: the price says which, else it is asked', () => {
    const both = make(['Zutra', 40], ['Zutra 5', 4]);
    expect(read('Zutra 5 x 40', 200, both)).toEqual(['Zutra', 5]);
  });
  test('a figure in the middle stays in the name', () => {
    const known = make(['Zutra 75 soap', 30], ['Zutra 125 soap', 48]);
    expect(read('Zutra 75 soap 10', 300, known)).toEqual(['Zutra 75 soap', 10]);
    expect(read('Zutra 125 soap 10 x 48', 480, known)).toEqual(['Zutra 125 soap', 10]);
  });
  test('a size, a count with its unit and a rate that give the amount in two ways', () => {
    const l = line('Zutra gol 5 kg 20 pcs x 5', 100, make(['Zutra gol 5kg', 5]));
    expect([l.item_id, l.qty, l.unit_price_paise]).toEqual(['Zutra gol 5kg', 20, 500]);
  });
  test('the same where a letter of the name was misread', () => {
    // Both at one price: only the figure in the name tells them apart.
    const soap = make(['Zutra 75 soap', 30], ['Zutra 125 soap', 30]);
    expect(read('Zutro 75 soap 10', 300, soap)).toEqual(['Zutra 75 soap', 10]);
    const gol = make(['Zutra gol 500g', 25], ['Zutra gol 100g', 25]);
    expect(read('Zutro gol 500 g x 12', 300, gol)).toEqual(['Zutra gol 500g', 12]);
    const l = line('Zutro gol 5 kg 20 pcs x 5', 100, make(['Zutra gol 5kg', 5]));
    expect([l.qty, l.unit_price_paise]).toEqual([20, 500]);
  });
  test('writing learnt for one price point does not make the other one that item', () => {
    const known = { ...make(['Zutra 10', 8.5], ['Vorna gold', 30]), written: [{ partyId: null, text: 'Zq 10', itemId: 'Zutra 10', level: 1 as const }] }; // prettier-ignore
    expect(read('Zq 20', 400, known)[0]).toBe(null);
  });
});
