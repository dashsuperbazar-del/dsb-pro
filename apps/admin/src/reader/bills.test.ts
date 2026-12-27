import { describe, expect, test } from 'vitest';
import { fakePage, type Put } from './fakePage';
import type { Known } from './names';
import { readBill, type About } from './readBill';

// 0113, review of 27 Dec: what a bill can do to the total, the quantity and the lines without a word being said.
const about: About = {
  today: '2026-12-27',
  shopName: 'My Shop',
  parties: [{ id: 'ram', name: 'Ram Traders', gstin: null }],
  supplierId: 'ram',
  supplierName: null,
  note: null,
};
const units = (...n: string[]) => n.map((name, i) => ({ level: (i + 1) as 1 | 2 | 3, name }));
const known: Known = {
  items: [
    { id: 'salt', name: 'Tata Salt 1kg', units: units('pkt') },
    { id: 'glow', name: 'Glow Soap 75g', units: units('pcs') },
    { id: 'tea', name: 'Gold Tea 250g', units: units('ctn', 'pkt') },
  ],
  bought: [
    { itemId: 'salt', partyId: 'ram', level: 1, paise: 2630 },
    { itemId: 'glow', partyId: 'ram', level: 1, paise: 3050 },
  ],
  written: [],
};
const X = [60, 480, 560, 640, 760];
const row = (y: number, ...cells: string[]): Put[] =>
  cells.flatMap((c, i): Put[] => (c ? [[c, X[i]!, y, { size: 22 }]] : []));
const HEAD = ['Description', 'Qty', 'Unit', 'Rate', 'Amount'];
/** A printed bill: the goods, and what stands under them. */
const print = (goods: string[][], under: [string, string][] = [], more: Put[] = []) =>
  readBill(
    [
      fakePage([
        ...more,
        ...row(200, ...HEAD),
        ...goods.flatMap((g, i) => row(250 + i * 45, ...g)),
        ...under.flatMap(([t, n], i): Put[] => [
          [t, 60, 330 + (goods.length + i) * 45, { size: 22 }],
          ...(n ? [[n, 760, 330 + (goods.length + i) * 45, { size: 22 }] as Put] : []),
        ]),
      ]),
    ],
    about,
    known,
  )!;
const hand = (...rows: [name: string, amount: string][]) =>
  readBill(
    [
      fakePage(
        rows.flatMap(([name, amount], i): Put[] => [
          [name, 80, 300 + i * 70],
          ...(amount ? [[amount, 700, 300 + i * 70] as Put] : []),
        ]),
      ),
    ],
    about,
    known,
  )!;
const SALT = ['TATA SALT 1KG', '10', '', '26.30', '263.00'];
const GLOW = ['GLOW SOAP 75G', '12', 'PCS', '30.50', '366.00'];
const paid = (b: ReturnType<typeof print>) =>
  b.lines.reduce((n, l) => n + (l.printed_line_total_paise ?? 0), 0);

describe('the total is what the bill comes to', () => {
  test('GST under the goods, one rate: it is in the total and in what each item cost', () => {
    const bill = print(
      [SALT, GLOW],
      [
        ['Sub Total', '629.00'],
        ['CGST 9%', '56.61'],
        ['SGST 9%', '56.61'],
        ['Grand Total', '742.22'],
      ],
    );
    expect(bill.printed_total_paise).toBe(74222);
    expect(bill.lines.map((l) => l.printed_line_total_paise)).toEqual([31034, 43188]);
    expect(bill.lines.map((l) => l.qty)).toEqual([10, 12]);
    expect(bill.ai_note).toMatch(/GST 18% is added/);
  });
  test('GST that no single rate explains is told, not spread', () => {
    const bill = print(
      [SALT, GLOW],
      [
        ['Sub Total', '629.00'],
        ['CGST', '39.52'],
        ['SGST', '39.52'],
        ['Grand Total', '708.04'],
      ],
    );
    expect(bill.printed_total_paise).toBe(70804);
    expect(paid(bill)).toBe(62900);
    expect(bill.ai_note).toMatch(/add up to ₹629 but the bill says ₹708.04/);
    expect(bill.ai_note).toMatch(/CGST 39.52/);
  });
  test('the total in words is above the sum of the lines', () => {
    const bill = print(
      [SALT, GLOW],
      [
        ['Total', '629.00'],
        ['Rupees Seven Hundred Forty Two Only', ''],
      ],
    );
    expect(bill.printed_total_paise).toBe(74200);
  });
  test('freight, printed and by hand', () => {
    const bill = print(
      [SALT, GLOW],
      [
        ['Total', '629.00'],
        ['Freight', '100.00'],
        ['Net Payable', '729.00'],
      ],
    );
    expect(bill.printed_total_paise).toBe(72900);
    expect(paid(bill)).toBe(62900);
    expect(bill.ai_note).toMatch(/Freight 100.00/);
    const written = hand(
      ['Soap', '500'],
      ['Tea', '220'],
      ['Total', '720'],
      ['Freight', '50'],
      ['G Total', '770'],
    );
    expect(written.printed_total_paise).toBe(77000);
    expect(paid(written)).toBe(72000);
    expect(written.ai_note).toMatch(/Freight 50/);
  });
  test('an old balance and a payment are not this bill', () => {
    const under: [string, string][] = [
      ['Total', '629.00'],
      ['Old Balance', '2000.00'],
      ['Net Payable', '2629.00'],
    ];
    expect(print([SALT, GLOW], under).printed_total_paise).toBe(62900);
    const written = hand(
      ['Soap', '500'],
      ['Tea', '220'],
      ['Total', '720'],
      ['Old bal', '300'],
      ['G Total', '1020'],
    );
    expect(written.printed_total_paise).toBe(72000);
    expect(written.ai_note).toMatch(/Old bal 300/);
  });
  test('GST rows inside the table are no goods', () => {
    const bill = print(
      [SALT, GLOW, ['CGST', '', '', '', '56.61'], ['SGST', '', '', '', '56.61']],
      [['Total', '742.22']],
    );
    expect(bill.lines).toHaveLength(2);
    expect(bill.printed_total_paise).toBe(74222);
    expect(paid(bill)).toBe(74222);
  });
  test('the summary of the taxes under the bill is not its total', () => {
    const bill = print(
      [SALT, GLOW],
      [
        ['Total', '629.00'],
        ['Taxable Total', '533.05'],
        ['Total Tax', '95.95'],
      ],
    );
    expect(bill.printed_total_paise).toBe(62900);
    expect(bill.ai_note).not.toMatch(/533|95.95/);
  });
  test('lines that add up are not called wrong', () => {
    // Two readings are as likely as each other, so nothing is settled; the likeliest one adds up all the same.
    const bill = readBill(
      [
        fakePage([
          ['Soap', 80, 300],
          ['400', 700, 300, { sure: 0.5, or: { 1: '1' } }],
          ['Tea', 80, 370],
          ['460', 700, 370],
          ['Total', 80, 440],
          ['860', 700, 440, { sure: 0.5, or: { 1: '7' } }],
        ]),
      ],
      about,
      known,
    )!;
    expect(bill.ai_note).not.toMatch(/₹860 but the bill says ₹860/);
  });
});

describe('a quantity goes in only when the bill agrees with it', () => {
  const wrong = ['ZING BAR', '100', '', '26.30', '263.00'];
  test('quantity × rate is not the amount', () => {
    const bill = print([wrong, GLOW], [['Total', '629.00']]);
    expect(bill.lines[0]!.flags).toContain('qty_unclear');
    expect(bill.lines[0]!.qty).not.toBe(100);
    expect(bill.ai_note).toMatch(/100 × ₹26.3 is not ₹263/);
    expect(bill.lines[1]).toMatchObject({ qty: 12, flags: [] });
  });
  test('what it cost before says which figure was misread', () => {
    const bill = print(
      [['TATA SALT 1KG', '100', '', '26.30', '263.00'], GLOW],
      [['Total', '629.00']],
    );
    expect(bill.lines[0]).toMatchObject({ item_id: 'salt', qty: 10 });
    expect(bill.lines[0]!.flags).toContain('qty_from_amount');
  });
  test('a discount the same on every line is no misreading', () => {
    const bill = print(
      [
        ['ZING BAR', '10', '', '20.00', '180.00'],
        ['ZANG BAR', '20', '', '30.00', '540.00'],
      ],
      [['Total', '720.00']],
    );
    expect(bill.lines.map((l) => [l.qty, l.flags])).toEqual([
      [10, []],
      [20, []],
    ]);
  });
  test('without a rate it is only to compare', () => {
    const bill = print([['ZING BAR', '10', '', '', '263.00'], GLOW], [['Total', '629.00']]);
    expect(bill.lines[0]).toMatchObject({ qty: 10 });
    expect(bill.lines[0]!.flags).toContain('check');
  });
  test('nought is not a quantity', () => {
    const bill = print([['ZING BAR', '0', '', '26.30', '263.00'], GLOW], [['Total', '629.00']]);
    expect(bill.lines[0]!.qty).toBeGreaterThan(0);
    expect(bill.lines[0]!.flags.join()).toMatch(/qty_/);
  });
});

test('a unit the item does not have is asked for: 2 dozen are not 2 pieces', () => {
  const dozen = print([['GLOW SOAP 75G', '2', 'DOZ', '366.00', '732.00']], [['Total', '732.00']]);
  const box = print([['GLOW SOAP 75G', '2', 'BOX', '37.00', '74.00']], [['Total', '74.00']]);
  for (const b of [dozen, box])
    expect([...b.lines[0]!.flags, b.lines[0]!.item_id].join()).toMatch(/unit_unclear/);
  // Another word for the same one, at the usual cost.
  const same = print([['TATA SALT 1KG', '10', 'NOS', '26.30', '263.00']], [['Total', '263.00']]);
  expect(same.lines[0]).toMatchObject({ item_id: 'salt', qty: 10, flags: [] });
});

describe('no line goes missing without a word', () => {
  test('goods whose name holds a word for a charge', () => {
    const bill = hand(
      ['Balaji Wafers x10', '450'],
      ['Zandu Balm x6', '210'],
      ['Old Spice x2', '300'],
      ['Mosquito Net x1', '150'],
      ['Total', '1110'],
    );
    expect(bill.lines).toHaveLength(4);
    expect(bill.printed_total_paise).toBe(111000);
    const printed = print([['ROUND BISCUIT', '10', '', '', '263.00'], GLOW], [['Total', '629.00']]);
    expect(printed.lines).toHaveLength(2);
  });
  test('a printed line whose rate and amount could not be read', () => {
    const bill = print([SALT, ['ZING BAR', '4', '', '', ''], GLOW], [['Total', '909.00']]);
    expect(bill.lines).toHaveLength(3);
    expect(bill.lines[1]!.printed_line_total_paise).toBeUndefined();
    expect(bill.printed_total_paise).toBe(90900);
  });
  test('a line written without its amount', () => {
    const bill = hand(['Soap x2', '500'], ['Zorro 7 x2', ''], ['Tea x4', '220'], ['Total', '990']);
    expect(bill.lines).toHaveLength(3);
    expect(bill.lines[1]!.printed_line_total_paise).toBeUndefined();
    // Where the others add up it is told instead.
    const free = hand(['Soap x2', '500'], ['Zorro 7 x2', ''], ['Tea x4', '220'], ['Total', '720']);
    expect(free.lines).toHaveLength(2);
    expect(free.ai_note).toMatch(/May be items too: Zorro 7 x2/);
  });
  test('a discount is no item, however it was read', () => {
    const bill = hand(['Soap', '500'], ['Tea', '220'], ['Discnt', '20'], ['Total', '700']);
    expect(bill.lines.map((l) => l.printed_line_total_paise)).toEqual([50000, 22000]);
    expect(bill.printed_total_paise).toBe(70000);
    expect(bill.ai_note).toMatch(/Discnt 20/);
  });
});

test('dates with the month in letters, and none from tomorrow', () => {
  const on = (t: string) =>
    print([SALT], [['Total', '263.00']], [[t, 600, 110, { size: 22 }]]).bill_date;
  expect(on('Dated 20-Dec-26')).toBe('2026-12-20');
  expect(on('Date: 5 December 2026')).toBe('2026-12-05');
  expect(on('27/12/2026')).toBe('2026-12-27');
  expect(on('28/12/2026')).toBeUndefined();
  expect(on('28-Dec-2026')).toBeUndefined();
});

describe('what 6,500 random made-up bills found, 27 Dec', () => {
  const names = (b: ReturnType<typeof hand>) => b.lines.map((l) => l.source_text);
  test('an old balance stays out of the total also where a line could not be read', () => {
    const bill = print(
      [SALT, ['GLOW SOAP 75G', '12', 'PCS', '', '']],
      [
        ['Sub Total', '629.00'],
        ['Previous Balance', '1078.00'],
        ['Net Payable', '1707.00'],
      ],
    );
    expect(bill.printed_total_paise).toBe(62900);
  });
  test('"Total Mint" and "Net Bag" are goods, by hand too', () => {
    const bill = hand(
      ['Round Biscuit x16', '766'],
      ['Total Mint x7', '134'],
      ['Net Bag x2', '90'],
      ['Tolal', '990'],
    );
    expect(names(bill)).toHaveLength(3);
    expect(bill.printed_total_paise).toBe(99000);
  });
  test('two lines that add up to a third by chance are not its sum', () => {
    const bill = hand(
      ['Good Day', '100'],
      ['Labour Soap', '200'],
      ['Kaju', '300'],
      ['Total', '600'],
    );
    expect(names(bill)).toHaveLength(3);
    expect(bill.printed_total_paise).toBe(60000);
  });
  test('a line whose amount could not be read is told, first or in the middle', () => {
    for (const at of [0, 1]) {
      const rows: [string, string][] = [
        ['Good Day', '100'],
        ['Labour Soap', '250'],
        ['Total', '730'],
      ];
      rows.splice(at, 0, ['Mosquito Net x3', '']);
      const bill = hand(...rows);
      expect(JSON.stringify([names(bill), bill.ai_note])).toContain('Mosquito Net x3');
      expect(bill.printed_total_paise).toBe(73000);
    }
  });
});
