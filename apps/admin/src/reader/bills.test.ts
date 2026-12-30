import { describe, expect, test } from 'vitest';
import { fakePage, type Put } from './fakePage';
import type { Known } from './names';
import { readBill, type About } from './readBill';
import { rowsOf } from './rows';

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

/** A printed bill with columns of its own: `at` is where each one starts. */
const table = (at: number[], ...rows: string[][]) =>
  readBill(
    [
      fakePage(
        rows.flatMap((r, y) =>
          r.flatMap((c, i): Put[] => (c ? [[c, at[i]!, 200 + y * 48, { size: 22 }]] : [])),
        ),
      ),
    ],
    about,
    known,
  )!;
const line = (b: ReturnType<typeof print>, item: string) => b.lines.find((l) => l.item_id === item);

describe('second review, 27 Dec', () => {
  const TAXES: [string, string][] = [
    ['Sub Total', '629.00'],
    ['CGST 9%', '56.61'],
    ['SGST 9%', '56.61'],
  ];
  test('the last total has many names, and holds the GST', () => {
    for (const name of [
      'Bill Amount',
      'Invoice Value',
      'To Pay',
      'Balance Due',
      'Amount Payable',
    ]) {
      const bill = print([SALT, GLOW], [...TAXES, [name, '742.22']]);
      expect([name, bill.printed_total_paise, paid(bill)]).toEqual([name, 74222, 74222]);
      expect(bill.ai_note).toContain('GST 18% is added to every line');
    }
  });
  test('the round-off under the goods is told, not lost', () => {
    const bill = print(
      [SALT, GLOW],
      [
        ['Total', '629.00'],
        ['Round Off', '0.40'],
        ['Net Payable', '629.40'],
      ],
    );
    expect(bill.printed_total_paise).toBe(62940);
  });
  test('an old balance stays out of the total under any of its names', () => {
    for (const name of ['Previous Balance', 'Old Bal', 'Bakaya', 'Udhar', 'Pichla']) {
      const bill = print(
        [SALT, GLOW],
        [
          ['Bill Amount', '629.00'],
          [name, '1000.00'],
          ['Grand Total', '1629.00'],
        ],
      );
      expect([name, bill.printed_total_paise]).toEqual([name, 62900]);
    }
  });
  test('GST that was in the prices all along is not told as added', () => {
    const bill = print(
      [SALT, GLOW],
      [
        ['Total', '629.00'],
        ['Taxable Value', '533.05'],
        ['Total Tax', '95.95'],
      ],
    );
    expect([bill.printed_total_paise, paid(bill)]).toEqual([62900, 62900]);
    expect(bill.ai_note).not.toMatch(/GST .*added/);
  });
  test('"9%" beside each line: the columns are the tax, and it is added to the line', () => {
    const bill = table(
      [60, 400, 490, 600, 680, 780],
      ['Description', 'Qty', 'Rate', 'CGST', 'SGST', 'Amount'],
      ['TATA SALT 1KG', '10', '26.30', '9%', '9%', '263.00'],
      ['GLOW SOAP 75G', '12', '30.50', '2.5%', '2.5%', '366.00'],
      ['Sub Total', '', '', '', '', '629.00'],
      ['GST', '', '', '', '', '65.64'],
      ['Grand Total', '', '', '', '', '694.64'],
    );
    expect(line(bill, 'salt')?.printed_line_total_paise).toBe(31034);
    expect(line(bill, 'glow')?.printed_line_total_paise).toBe(38430);
    expect(bill.ai_note).toContain('The GST beside each line is added to it');
  });
  test('the pack size is no unit of the quantity', () => {
    const bill = table(
      [60, 400, 520, 600, 700],
      ['Description', 'Pack', 'Qty', 'Rate', 'Amount'],
      ['GOLD TEA 250G', '24 PKT', '2', '2640.00', '5280.00'],
      ['TATA SALT 1KG', '20 PKT', '10', '26.30', '263.00'],
      ['Grand Total', '', '', '', '5543.00'],
    );
    expect(line(bill, 'tea')).toMatchObject({ qty: 2, unit_level: 1 });
  });
  test('page 2 goes on below the page total', () => {
    const bill = table(X, HEAD, SALT, ['Page Total', '', '', '', '263.00'], HEAD, GLOW, [
      'Grand Total',
      '',
      '',
      '',
      '629.00',
    ]);
    expect(bill.lines).toHaveLength(2);
    expect(bill.printed_total_paise).toBe(62900);
  });
  test('a page 2 line whose quantity could not be read is still there', () => {
    const bill = table(
      X,
      HEAD,
      SALT,
      ['Page Total', '', '', '', '263.00'],
      HEAD,
      ['GLOW SOAP 75G', '', '', '30.50', '366.00'],
      ['Grand Total', '', '', '', '629.00'],
    );
    expect(line(bill, 'glow')).toMatchObject({ qty: 12, printed_line_total_paise: 36600 });
  });
  test('a misread quantity does not overwrite the amount, and is not taken as read', () => {
    const bill = print(
      [SALT, ['GLOW SOAP 75G', '17', 'PCS', '30.50', '366.00']],
      [['Total', '629.00']],
    );
    expect(line(bill, 'glow')?.printed_line_total_paise).toBe(36600);
    expect(line(bill, 'glow')?.qty).toBe(12);
    // 13 is near enough to pass for what it cost before; the rate still says 12.
    const near = print(
      [SALT, ['GLOW SOAP 75G', '13', 'PCS', '30.50', '366.00']],
      [['Total', '629.00']],
    );
    expect(line(near, 'glow')).toMatchObject({ qty: 12, flags: ['qty_from_amount'] });
  });
  test('a quantity no shop buys was misread', () => {
    const bill = print(
      [SALT, ['GLOW SOAP 75G', '1200000', 'PCS', '', '366.00']],
      [['Total', '629.00']],
    );
    expect(line(bill, 'glow')!.qty).toBeLessThan(10_000);
    expect(line(bill, 'glow')!.flags.length).toBeGreaterThan(0);
  });
  test('the date of the order, the challan or the PO is not the date of the bill', () => {
    for (const other of [
      'Order Date: 18-12-2026',
      'Challan No 44 dt 18-12-2026',
      'P.O. Date 18/12/2026',
    ]) {
      const bill = print(
        [SALT],
        [['Total', '263.00']],
        [
          [other, 60, 90, { size: 22 }],
          ['Invoice Date: 20-12-2026', 60, 140, { size: 22 }],
        ],
      );
      expect([other, bill.bill_date]).toEqual([other, '2026-12-20']);
      const alone = print([SALT], [['Total', '263.00']], [[other, 60, 90, { size: 22 }]]);
      expect([other, alone.bill_date]).toEqual([other, undefined]);
    }
  });
  test('an item that only looks like the one read is asked for', () => {
    const like: Known = {
      ...known,
      items: [{ id: 'cream', name: 'Good Day Cashew 60g', units: units('pcs') }],
      bought: [{ itemId: 'cream', partyId: 'ram', level: 1, paise: 900 }],
    };
    const page = fakePage([
      ...row(200, ...HEAD),
      ...row(250, 'GOOD DAY BUTTER 60G', '10', 'PCS', '9.00', '90.00'),
      ...row(350, 'Total', '', '', '', '90.00'),
    ]);
    const bill = readBill([page], about, like)!;
    expect(bill.lines[0]!.flags).toContain('name_unclear');
  });
  test('a quantity that was read plainly stays, also when the price went up', () => {
    const bill = hand(
      ['Glow Soap 75g 60 pcs', '2196'],
      ['Tata Salt 1kg 10 pkt', '263'],
      ['Total', '2459'],
    );
    expect(line(bill, 'glow')).toMatchObject({ qty: 60 });
    expect(line(bill, 'glow')!.flags).toContain('check');
  });
});

describe('what over 100,000 random bills and four real ones found, 27 Dec', () => {
  test('one digit is enough beside "Less" and "GST"', () => {
    for (const [name, by, total] of [
      ['Less', '3', '626'],
      ['GST', '7', '636'],
    ] as const) {
      const bill = hand(
        ['Glow Soap 75g x12', '366'],
        ['Tata Salt 1kg x10', '263'],
        ['Total', '629'],
        [name, by],
        ['Total', total],
      );
      expect([name, bill.printed_total_paise]).toEqual([name, Number(total) * 100]);
    }
  });
  test('"Total, Less, Total": the lower one, also when a line above could not be read', () => {
    const bill = hand(
      ['Glow Soap 75g x12', '366'],
      ['Good Day 60g x1', '9'],
      ['Tata Salt 1kg x10', '263'],
      ['Total', '638'],
      ['Less', '40'],
      ['Total', '598'],
    );
    expect(bill.printed_total_paise).toBe(59800);
  });
  test('a line with a count is no sum, though it comes to that of the one above', () => {
    const bill = hand(['Glow Soap 75g x1', '27'], ['250 x1', '26'], ['', '5']);
    expect(bill.lines).toHaveLength(2);
  });
  test('goods below a sum without a name are goods', () => {
    const bill = hand(
      ['Glow Soap 75g x12', '366'],
      ['Tata Salt 1kg x10', '263'],
      ['', '629'],
      ['Gold Tea 250g 2 ctn', '5280'],
      ['Total', '5909'],
    );
    expect(bill.lines).toHaveLength(3);
    expect(bill.printed_total_paise).toBe(590900);
    // Also with no total at all.
    const open = hand(
      ['Glow Soap 75g x12', '366'],
      ['Tata Salt 1kg x10', '263'],
      ['', '629'],
      ['Gold Tea 250g 2 ctn', '5280'],
    );
    expect(open.lines).toHaveLength(3);
    expect(open.printed_total_paise).toBeUndefined();
    expect(open.ai_note).toContain('Total not read, the lines add up to ₹5,909');
  });
  test('"10x2" under "Vim 5 x2" is a line of its own; a figure between two sums is asked for', () => {
    const bill = hand(
      ['Vim 5 x2', '1640'],
      ['10x2', '1900'],
      ['Soap 250 x25', '6400'],
      ['', '9940'],
      ['', '1880'],
      ['', '11820'],
    );
    expect(bill.printed_total_paise).toBe(1182000);
    expect(bill.lines.map((l) => l.printed_line_total_paise)).toEqual([
      164000, 190000, 640000, 188000,
    ]);
    // What the 1880 is for, only the owner knows.
    expect(bill.lines[3]!.flags).toContain('name_unclear');
    // Nor does it take the name above it: what is picked for it would be learnt under that name.
    expect(bill.lines[3]!.source_text).toBe('1880');
  });
  test('the first figure of the amounts is off the photo: quantity × rate brings it back', () => {
    const bill = print(
      [
        ['TATA SALT 1KG', '50', '', '26.30', '315.00'],
        ['GLOW SOAP 75G', '60', 'PCS', '30.50', '830.00'],
        ['GOLD TEA 250G', '2', 'CTN', '2640.00', '280.00'],
      ],
      [['Total', '8425.00']],
    );
    expect(bill.lines.map((l) => l.printed_line_total_paise)).toEqual([131500, 183000, 528000]);
    expect(bill.printed_total_paise).toBe(842500);
  });
  test('a total ₹2 away from the lines is told', () => {
    const bill = print([SALT, GLOW], [['Total', '627.00']]);
    expect(bill.ai_note).toContain('The lines add up to ₹629 but the bill says ₹627');
  });
  test('a small line above the ones that add up is told', () => {
    const bill = hand(
      ['Good Day 60g x 1', '9'],
      ['Glow Soap 75g x12', '366'],
      ['Tata Salt 1kg x10', '263'],
      ['Total', '629'],
    );
    expect(JSON.stringify([bill.ai_note, bill.lines])).toContain('Good Day 60g x 1');
  });
});

describe('third review, 27 Dec', () => {
  test('a lower total after a rebate, a credit note or a return is the bill', () => {
    const foots: [string, string][][] = [
      [
        ['Sub Total', '629.00'],
        ['Rebate', '29.00'],
        ['Total Amount', '600.00'],
      ],
      [
        ['Total', '629.00'],
        ['Credit Note', '29.00'],
        ['Total', '600.00'],
      ],
      [
        ['Total', '629.00'],
        ['Less Discount', '-29.00'],
        ['Total', '600.00'],
      ],
      // A word nobody thought of: the lower total still stands.
      [
        ['Total', '629.00'],
        ['Puja Offer', '29.00'],
        ['Total', '600.00'],
      ],
    ];
    for (const foot of foots) {
      const bill = print([SALT, GLOW], foot);
      expect([foot[1]![0], bill.printed_total_paise]).toEqual([foot[1]![0], 60000]);
      expect(bill.ai_note).toContain(
        `₹29 is taken off under the items ("${foot[1]![0]}"): ₹629 becomes ₹600`,
      );
    }
    const bill = hand(
      ['Glow Soap 75g x12', '366'],
      ['Tata Salt 1kg x10', '263'],
      ['Total', '629'],
      ['Return', '61'],
      ['Total', '568'],
    );
    expect(bill.printed_total_paise).toBe(56800);
  });
  test('"Gross Total, Less Discount, Net Amount" with lines that are net already', () => {
    const bill = print(
      [
        ['TATA SALT 1KG', '10', '', '', '262.96'],
        ['GLOW SOAP 75G', '12', 'PCS', '', '366.05'],
      ],
      [
        ['Gross Total', '662.12'],
        ['Less Discount', '33.11'],
        ['Net Amount', '629.01'],
      ],
    );
    expect(bill.printed_total_paise).toBe(62901);
  });
  test('"Gross Amount" is no item', () => {
    const bill = print(
      [SALT, GLOW],
      [
        ['Gross Amount', '629.00'],
        ['GST 18%', '113.22'],
        ['Net Amount', '742.22'],
      ],
    );
    expect(bill.lines).toHaveLength(2);
    expect([bill.printed_total_paise, paid(bill)]).toEqual([74222, 74222]);
  });
  test('"Total GST" as the only row of the tax goes into the costs', () => {
    const bill = print(
      [SALT, GLOW],
      [
        ['Total Taxable', '629.00'],
        ['Total GST', '113.22'],
        ['Grand Total', '742.22'],
      ],
    );
    expect(paid(bill)).toBe(74222);
    expect(bill.ai_note).toContain('GST 18% is added to every line');
  });
  test('"Less Advance" is a payment, not a discount', () => {
    const bill = hand(
      ['Glow Soap 75g x12', '366'],
      ['Tata Salt 1kg x10', '263'],
      ['Total', '629'],
      ['Less Advance', '200'],
      ['Bal', '429'],
    );
    expect(bill.printed_total_paise).toBe(62900);
  });
  test('an old balance on the same row as the terms is seen', () => {
    const bill = table(
      X,
      HEAD,
      SALT,
      GLOW,
      ['Total', '', '', '', '629.00'],
      ['Goods once sold are not', '', '', 'Prev Bal', '1000.00'],
      ['Grand Total', '', '', '', '1629.00'],
    );
    expect(bill.printed_total_paise).toBe(62900);
    expect(bill.ai_note).toContain('Prev Bal 1000.00');
  });

  const roll = ['Lux Soap 41g', 'Rin Bar 130g', 'Parle G 80g', 'Marie Gold 60g', 'Kurkure 40g'];
  const till: Known = {
    items: roll.map((name, i) => ({ id: String(i), name, units: units('pcs') })),
    bought: roll.map((_, i) => ({
      itemId: String(i),
      partyId: 'ram',
      level: 1,
      paise: i === 4 ? 1800 : 900,
    })),
    written: [],
  };
  test('names above their figures, as on a till roll: each with its own', () => {
    const figures = [
      ['10', '9.00', '90.00'],
      ['24', '9.00', '216.00'],
      ['12', '9.00', '108.00'],
      ['20', '9.20', '184.00'],
      ['5', '18.00', '90.00'],
    ];
    const small = { size: 20 };
    const page = fakePage([
      ['Item', 60, 200, small],
      ['Qty', 420, 200, small],
      ['Rate', 560, 200, small],
      ['Amt', 700, 200, small],
      ...roll.flatMap((name, i): Put[] => [
        [name.toUpperCase(), 60, 230 + i * 52, small],
        ['.', 60, 256 + i * 52, small],
        ...figures[i]!.map((f, k): Put => [f, [420, 560, 700][k]!, 256 + i * 52, small]),
      ]),
      ['Total', 60, 500, small],
      ['688.00', 700, 500, small],
    ]);
    const bill = readBill([page], about, till)!;
    expect(bill.lines.map((l) => [l.item_id, l.qty])).toEqual([
      ['0', 10],
      ['1', 24],
      ['2', 12],
      ['3', 20],
      ['4', 5],
    ]);
    // The cut-out shows the name too.
    const [a, b] = bill.lines;
    expect(b!.strip.top).toBeGreaterThan(a!.strip.top);
    expect(a!.strip.bottom - a!.strip.top).toBeGreaterThan(2);
  });
  test("another line's GST does not prove a misread quantity", () => {
    const bill = table(
      [60, 400, 480, 560, 660, 780],
      ['Description', 'Qty', 'Unit', 'Rate', 'GST', 'Amount'],
      ['TATA SALT 1KG', '10', 'PKT', '26.30', '5', '276.15'],
      ['GLOW SOAP 75G', '27', 'PCS', '30.50', '18', '863.76'],
      ['Net Payable', '', '', '', '', '1139.91'],
    );
    const glow = line(bill, 'glow')!;
    // 24 × 30.50 × 1.18 is what the paper says.
    expect([glow.qty, glow.flags]).not.toEqual([27, []]);
    expect(glow.printed_line_total_paise).toBe(86376);
  });
  test('an amount whose name was not read is asked for, not taken for a sum', () => {
    const goods: [string, string][] = [
      ['Glow Soap 75g x12', '366'],
      ['Tata Salt 1kg x10', '263'],
      ['', '500'],
      ['Vim Bar Lemon 200g x10', '185'],
    ];
    for (const rows of [goods, [...goods, ['Total', '1314'] as [string, string]]]) {
      const bill = hand(...rows);
      expect(bill.lines.map((l) => l.printed_line_total_paise)).toEqual([
        36600, 26300, 50000, 18500,
      ]);
      expect(bill.lines[2]!.flags).toContain('name_unclear');
    }
  });
  test('the head of the bill, printed again on photo 2, is no goods', () => {
    const at = (y: number, ...cells: string[]) => row(y, ...cells);
    const one = fakePage([
      ...at(200, ...HEAD),
      ...at(250, ...SALT),
      ...at(300, ...GLOW),
      ['Total C/F', 60, 360, { size: 22 }],
      ['629.00', 760, 360, { size: 22 }],
    ]);
    const two = fakePage([
      ['RAM TRADERS', 60, 60, { size: 22 }],
      ['Invoice No: 45', 60, 100, { size: 22 }],
      ['20-12-2026', 760, 100, { size: 22 }],
      ['GSTIN 21ABCDE1234F1Z5', 60, 140, { size: 22 }],
      ...at(200, ...HEAD),
      ['B/F', 60, 250, { size: 22 }],
      ['629.00', 760, 250, { size: 22 }],
      ...at(300, 'TATA SALT 1KG', '5', '', '26.30', '131.50'),
      ...at(350, 'GLOW SOAP 75G', '10', 'PCS', '30.50', '305.00'),
      ['Grand Total', 60, 420, { size: 22 }],
      ['1065.50', 760, 420, { size: 22 }],
    ]);
    const bill = readBill([one, two], about, known)!;
    expect(bill.lines).toHaveLength(4);
    expect([bill.printed_total_paise, paid(bill)]).toEqual([106550, 106550]);
  });
  test('GST that is in the amounts already is not told as added', () => {
    const bill = table(
      [60, 400, 480, 560, 660, 780],
      ['Description', 'Qty', 'Unit', 'Rate', 'GST', 'Amount'],
      ['TATA SALT 1KG', '10', 'PKT', '26.30', '5', '276.15'],
      ['GLOW SOAP 75G', '12', 'PCS', '30.50', '18', '931.88'],
      ['Net Payable', '', '', '', '', '708.03'],
    );
    expect(bill.lines.map((l) => l.printed_line_total_paise)).toEqual([27615, 43188]);
    expect(bill.ai_note).not.toContain('is added');
  });
  test('what is said of the bill comes before what is said of its lines', () => {
    const many = Array.from({ length: 30 }, (_, i) => [
      `STRANGE THING ${i} LONG NAME`,
      '24',
      'PCS',
      '10.00',
      (228.7 - i * 1.37).toFixed(2),
    ]);
    const bill = print(many, [
      ['Freight', '40.00'],
      ['Total', '9000.00'],
    ]);
    expect(bill.ai_note).toMatch(/The lines add up to .* but the bill says ₹9,000/);
    expect(bill.ai_note).toContain('Freight 40.00');
    expect(bill.ai_note).toMatch(/\d+ more lines to check$/);
    expect(bill.ai_note!.length).toBeLessThanOrEqual(1000);
  });
  test('200 lines on one photo are put in rows in well under a second', () => {
    const page = fakePage(
      Array.from({ length: 200 }, (_, i) =>
        row(100 + i * 30, `ITEM NAME ${i}`, '10', 'PCS', '26.30', '263.00'),
      ).flat(),
    );
    const from = performance.now();
    rowsOf(page, 0);
    expect(performance.now() - from).toBeLessThan(700);
  });

  // What the random bills found once these layouts were in them.
  test('a last figure without a word is the total when what stands above it says so, and is told when not', () => {
    const led = print(
      [SALT, GLOW],
      [
        ['Sub Total', '629.00'],
        ['Puja Offer', '29.00'],
        ['', '600.00'],
      ],
    );
    expect(led.printed_total_paise).toBe(60000);
    const odd = print(
      [SALT, GLOW],
      [
        ['Sub Total', '629.00'],
        ['', '612.00'],
      ],
    );
    expect(odd.ai_note).toContain('The last figure on the bill is "612.00", check the total');
    const lost = print(
      [SALT, GLOW],
      [
        ['Sub Total', '629.00'],
        ['Puja Offer', '29.00'],
        ['Net Payable', ''],
      ],
    );
    expect(lost.ai_note).toContain('The last figure on the bill is "Net Payable", check the total');
  });
  test('an unknown discount right under the goods is no item', () => {
    const bill = print(
      [SALT, GLOW],
      [
        ['Puja Offer', '29.00'],
        ['Total', '600.00'],
      ],
    );
    expect(bill.lines).toHaveLength(2);
    expect(bill.printed_total_paise).toBe(60000);
    expect(bill.ai_note).toContain('Puja Offer 29.00');
  });
  test('each page with a total of its own', () => {
    const bill = table(X, HEAD, SALT, ['Total', '', '', '', '263.00'], HEAD, GLOW, [
      'Total',
      '',
      '',
      '',
      '366.00',
    ]);
    expect(bill.printed_total_paise).toBe(62900);
    expect(bill.ai_note).not.toContain('check');
  });
  test('goods with a discount go on below the total of a page without a new heading', () => {
    const bill = table(
      [60, 420, 500, 580, 680, 800],
      ['Description', 'Qty', 'Unit', 'Rate', 'Disc%', 'Amount'],
      ['TATA SALT 1KG', '10', 'PKT', '26.30', '', '263.00'],
      ['Page Total', '', '', '', '', '263.00'],
      ['GLOW SOAP 75G', '12', '', '30.50', '10', '329.40'],
      ['Grand Total', '', '', '', '', '592.40'],
    );
    expect(bill.lines).toHaveLength(2);
    expect(bill.printed_total_paise).toBe(59240);
  });
  test('names above their figures go on below the total of a page', () => {
    const bill = table(
      X,
      HEAD,
      ['TATA SALT 1KG'],
      ['.', '10', '', '26.30', '263.00'],
      ['Page Total', '', '', '', '263.00'],
      ['GLOW SOAP 75G'],
      ['.', '12', '', '30.50', '366.00'],
      ['Grand Total', '', '', '', '629.00'],
    );
    expect(bill.lines.map((l) => [l.item_id, l.qty])).toEqual([
      ['salt', 10],
      ['glow', 12],
    ]);
  });
  test('names in rows of their own, and the first one not read: none is guessed', () => {
    const bill = table(
      X,
      HEAD,
      ['.', '10', '', '26.30', '263.00'],
      ['GLOW SOAP 75G'],
      ['.', '12', '', '30.50', '366.00'],
      ['Total', '', '', '', '629.00'],
    );
    expect(bill.lines).toHaveLength(2);
    expect(bill.lines.every((l) => l.flags.includes('name_unclear'))).toBe(true);
    expect(bill.ai_note).toContain('GLOW SOAP 75G');
  });
  test('two readings of one amount a few paise apart are no doubt about the total', () => {
    const bill = table(
      [60, 420, 500, 580, 680, 800],
      ['Description', 'Qty', 'Unit', 'Rate', 'Disc%', 'Amount'],
      ['TATA SALT 1KG', '30', 'PKT', '26.30', '12.5', '690.38'],
      ['GLOW SOAP 75G', '10', 'PCS', '30.50', '12.5', '266.81'],
      ['Sub Total', '', '', '', '', '957.26'],
      ['Puja Offer', '', '', '', '', '27.00'],
      ['Total Amount', '', '', '', '', '930.26'],
    );
    expect(bill.printed_total_paise).toBe(93026);
  });
  test('the first figure of most amounts is off the photo: quantity × rate says them', () => {
    const bill = table(
      X,
      HEAD,
      ['PARLE GLUCO 800G', '1', '', '960.00', '60.00'],
      ['TATA SALT 1KG', '21', '', '26.30', '52.30'],
      ['GLOW SOAP 75G', '20', 'PCS', '30.50', '10.00'],
      ['Net Payable', '', '', '', '2122.30'],
    );
    expect(bill.lines.map((l) => l.printed_line_total_paise)).toEqual([96000, 55230, 61000]);
    expect(bill.printed_total_paise).toBe(212230);
  });
});

describe('fourth review, 27 Dec', () => {
  const page = (...lines: [string, number][][]) =>
    readBill(
      [
        fakePage(
          lines.flatMap((cells, i) =>
            cells.map(([t, x]): Put => [t, x, 200 + i * 45, { size: 22 }]),
          ),
        ),
      ],
      about,
      known,
    )!;
  const COLS: [string, number][] = HEAD.map((h, i) => [h, X[i]!]);
  const cells = (...c: string[]) =>
    c.flatMap((t, i): [string, number][] => (t ? [[t, X[i]!]] : []));
  const two = [cells('TATA SALT 1KG', '10', 'PKT', '26.30', '263.00'), cells('GLOW SOAP 75G', '12', 'PCS', '30.50', '366.00')]; // prettier-ignore
  const amounts = (b: ReturnType<typeof page>) => b.lines.map((l) => l.printed_line_total_paise);

  test('a rate for a hundred: neither the amounts nor the total grow a hundred times', () => {
    const b = page(
      COLS,
      cells('SUGAR 50KG', '250', 'KG', '4100.00', '10250.00'),
      cells('MAIDA 50KG', '200', 'KG', '3000.00', '6000.00'),
      cells('ZING ATTA 10KG', '100', 'KG', '3200.00', '3200.00'),
      cells('Total', '', '', '', '19450.00'),
    );
    expect(b.printed_total_paise).toBe(1945000);
    expect(amounts(b)).toEqual([1025000, 600000, 320000]);
    expect(b.lines.map((l) => [l.qty, l.unit_price_paise])).toEqual([
      [250, 4100],
      [200, 3000],
      [100, 3200],
    ]);
  });
  test.each(['MRP 30.00', 'HSN 2501', 'HSN:2501', 'GST 5%', 'Batch B12', 'PKT', '1KG PKT'])(
    'a till roll with "%s" beside the figures: the name is the one above',
    (detail) => {
      const b = page(
        COLS,
        cells('TATA SALT'),
        cells(detail, '10', '', '26.30', '263.00'),
        cells('GLOW SOAP 75G'),
        cells(detail === '1KG PKT' ? 'PCS' : detail, '12', '', '30.50', '366.00'),
        cells('Total', '', '', '', '629.00'),
      );
      expect(b.lines.map((l) => l.item_id)).toEqual(['salt', 'glow']);
      expect(b.lines.map((l) => l.proposed_item_name)).toEqual([undefined, undefined]);
      expect(b.ai_note).not.toMatch(/May be items/);
    },
  );
  test('the total on one row with a count or with the tax', () => {
    const beside = (...foot: [string, number][][]) => page(COLS, ...two, ...foot);
    const end = (t: string, n: string): [string, number][] => [[t, 520], [n, 760]]; // prettier-ignore
    expect(
      beside(
        cells('Sub Total', '', '', '', '629.00'),
        [['GST 5% 599.05 CGST 14.98 SGST 14.98', 60], ...end('C.D.', '29.00')],
        [['Total Qty : 22', 60], ...end('Net Payable', '600.00')],
      ).printed_total_paise,
    ).toBe(60000);
    expect(
      beside(cells('Sub Total', '', '', '', '629.00'), [
        ['Items: 2', 60],
        ...end('Net Amount', '600.00'),
      ]).printed_total_paise,
    ).toBe(60000);
    const b = beside(
      cells('Sub Total', '', '', '', '629.00'),
      cells('Freight'),
      cells('Total', '22', 'PCS', '', '679.00'),
    );
    expect(b.printed_total_paise).toBe(67900);
    expect(b.ai_note).toMatch(/add up to ₹629 but/);
    // The count itself, and what is owed altogether, are no totals of the bill.
    expect(
      beside(
        [['Total Qty : 22', 60], ...end('Invoice Total', '629.00')],
        [['Goods once sold will not be taken back', 60], ...end('Old Balance', '6400.00')],
        [['A/c No 1234567890', 60], ...end('Total Outstanding', '7029.00')],
      ).printed_total_paise,
    ).toBe(62900);
  });
  test('paise behind a dash or in a column of their own', () => {
    for (const p of ['-00', '=00', '/00', '/-', '-'])
      expect(
        hand([`Tata Salt 1kg x10`, `263${p}`], ['Glow Soap 75g x12', `366${p}`], ['Total', `629${p}`]).printed_total_paise,
        p,
      ).toBe(62900); // prettier-ignore
    expect(hand(['Tata Salt 1kg x10', '10,250-00'], ['Total', '10,250-00']).printed_total_paise).toBe(1025000); // prettier-ignore
    const memo = (a: string, b: string, t: string) =>
      readBill(
        [
          fakePage(
            [['Tata Salt 1kg x10', '263', a], ['Glow Soap 75g x12', '366', b], ['Total', '629', t]].flatMap(
              ([n, r, p], i): Put[] => [[n!, 80, 300 + i * 70], [r!, 700, 300 + i * 70], [p!, 860, 300 + i * 70]],
            ),
          ),
        ],
        about,
        known,
      )!; // prettier-ignore
    expect(memo('00', '00', '00').printed_total_paise).toBe(62900);
    const b = memo('50', '25', '75');
    expect(b.lines.map((l) => l.printed_line_total_paise)).toEqual([26350, 36625]);
    expect(Math.abs(b.printed_total_paise! - 62975)).toBeLessThanOrEqual(100);
  });
  test('a quantity one or two off is not proved by about the usual price', () => {
    const b = page(COLS, cells('TATA SALT 1KG', '39', 'PKT', '', '1052.00'), two[1]!, cells('Total', '', '', '', '1418.00')); // prettier-ignore
    expect(b.lines[0]).toMatchObject({ qty: 39, flags: expect.arrayContaining(['check']) });
    const c = page(COLS, cells('TATA SALT 1KG', '39', 'PKT', '26.30', '1031.00'), two[1]!, cells('Total', '', '', '', '1397.00')); // prettier-ignore
    expect(c.lines[0]!.flags.length).toBeGreaterThan(0);
    const h = hand(['Tata Salt 1kg x39', '1052'], ['Glow Soap 75g x12', '366'], ['Total', '1418']);
    expect(h.lines[0]).toMatchObject({ qty: 39, flags: expect.arrayContaining(['check']) });
  });
  test('the date of a payment or an old balance is not that of the bill', () => {
    for (const t of [
      'Last payment 05/12/2026 5000.00',
      'Prev. Balance as on 05/12/2026 5000.00',
      'Received by Chq 445566 dt 05/12/2026 5000.00',
      'Last Bill Date: 05/12/2026',
    ]) {
      const b = page(COLS, ...two, cells('Total', '', '', '', '629.00'), [[t, 60]]);
      expect(b.bill_date, t).toBeUndefined();
    }
    expect(hand(['Tata Salt 1kg x10', '263'], ['Glow Soap 75g x12', '366'], ['Total', '629'], ['Jama 21/12/26', '500']).bill_date).toBeUndefined(); // prettier-ignore
    expect(page([['Cash Memo Date 20/12/2026', 60]], COLS, ...two).bill_date).toBe('2026-12-20');
  });
  test('an amount that quantity × rate replaced is marked', () => {
    const b = page(
      COLS,
      cells('SUGAR 50KG', '1', 'BAG', '2050.00', '2459.00'),
      cells('TATA SALT 1KG', '28', 'PKT', '26.30', '824.77'),
      cells('GLOW SOAP 75G', '11', 'PCS', '30.50', '375.76'),
      cells('Grand Total', '', '', '', '3619.53'),
    );
    const glow = b.lines[2]!;
    expect(glow.printed_line_total_paise === 37576 || glow.flags.includes('check')).toBe(true);
  });
  test('GST written "5 %", and a rate column of the tax', () => {
    const TAX: [string, number][] = [['Description of Goods', 60], ['HSN/SAC', 400], ['GST', 520], ['Rate', 585], ['Qty', 680], ['Rate', 760], ['Amount(₹)', 860]]; // prettier-ignore
    const line = (n: string, r: string, q: string, p: string, a: string): [string, number][] => [[n, 60], ['25010020', 400], [r, 530], [q, 680], [p, 760], [a, 860]]; // prettier-ignore
    const b = page(
      TAX,
      line('TATA SALT 1KG', '5 %', '10', '26.30', '263.00'),
      line('GLOW SOAP 75G', '18 %', '12', '30.50', '366.00'),
      [['CGST', 60], ['39.52', 860]],
      [['SGST', 60], ['39.52', 860]],
      [['Total', 60], ['708.03', 860]],
    ); // prettier-ignore
    expect(b.printed_total_paise).toBe(70803);
    expect(amounts(b)).toEqual([27615, 43188]);
    expect(b.lines.map((l) => l.qty)).toEqual([10, 12]);
    expect(b.lines.flatMap((l) => l.flags).join()).not.toMatch(/qty/);
  });
  test('no word of a last figure on ordinary bills', () => {
    for (const under of [
      [
        ['Total', 60],
        ['629.00', 300],
        ['15.73', 420],
        ['15.73', 540],
        ['31.46', 660],
      ],
      [
        ['5%', 60],
        ['629.00', 300],
        ['15.73', 420],
        ['15.73', 540],
        ['31.46', 660],
      ],
      [['Total Amount (in words)', 60]],
      [['Time 14:35', 60]],
      [['14:35', 60]],
      [
        ['Total', 60],
        ['629.00', 300],
        ['31.46', 420],
      ],
    ] as [string, number][][])
      expect(
        page(COLS, ...two, cells('Total', '', '', '', '629.00'), under).ai_note,
        JSON.stringify(under),
      ).not.toMatch(/last figure/);
  });
  test('the time of the day beside a taxable value is not the tax', () => {
    const b = page(
      COLS,
      ...two,
      cells('Total', '', '', '', '629.00'),
      cells('Taxable Value', '', '', '', '599.05'),
      cells('GST 5%', '', '', '', '29.95'),
      [['Time 00:30', 60]],
    );
    expect(b.printed_total_paise).toBe(62900);
  });
  test('a till roll with the GST beside the figures, and a rate that was not read', () => {
    const b = page(
      COLS,
      cells('GLOW SOAP 75G'),
      cells('GST 5%', '9', '', '', '274.50'),
      cells('Total Amount', '9', '', '', '274.50'),
    );
    expect(b.lines).toHaveLength(1);
    expect(b.lines[0]).toMatchObject({ item_id: 'glow', qty: 9, printed_line_total_paise: 27450 });
    expect(b.printed_total_paise).toBe(27450);
  });
  test('the date and the number stand only at the head of the second photo', () => {
    const at = (...lines: [string, number][][]) =>
      fakePage(lines.flatMap((l, i) => l.map(([t, x]): Put => [t, x, 200 + i * 45, { size: 22 }]))); // prettier-ignore
    const b = readBill(
      [
        at(COLS, two[0]!, cells('Page Total', '', '', '', '263.00')),
        at([['Invoice No: 45', 60], ['Date: 20-12-2026', 600]], COLS, two[1]!, cells('Total', '', '', '', '629.00')),
      ],
      about,
      known,
    )!; // prettier-ignore
    expect(b).toMatchObject({ bill_date: '2026-12-20', bill_no: '45', printed_total_paise: 62900 });
    expect(b.lines).toHaveLength(2);
  });
  test('the last row of the tax summary is not the total', () => {
    const b = page(
      COLS,
      ...two,
      cells('Total GST', '', '', '', '31.46'),
      cells('', '', '', '', '660.46'),
      [['5%', 60], ['629.00', 300], ['15.73', 420], ['15.73', 540], ['31.46', 660]],
      [['Total', 60], ['629.00', 300], ['15.73', 420], ['15.73', 540], ['31.46', 660]],
    ); // prettier-ignore
    expect(b.printed_total_paise).toBe(66046);
  });
  test('one item on a till roll without its amount: "Bill Amt" is no item', () => {
    const b = page(
      COLS,
      cells('GLOW SOAP 75G'),
      cells('HSN 8614', '9', '', '30.50'),
      cells('Bill Amt', '', '', '', '274.50'),
    );
    expect(b.lines).toHaveLength(1);
    expect(b.lines[0]).toMatchObject({ item_id: 'glow', qty: 9, printed_line_total_paise: 27450 });
    expect(b.printed_total_paise).toBe(27450);
  });
  test('the total row was not read: the taxable value of the summary is not the total', () => {
    const b = page(COLS, ...two, [['5%', 60], ['629.00', 300], ['15.73', 420], ['15.73', 540], ['31.46', 660]]); // prettier-ignore
    expect(b.printed_total_paise).toBeUndefined();
    expect(b.ai_note).toMatch(/Total not read/);
  });
  test('"SUBTOTAL" in one word, a total beside the terms, the total in two rows of words', () => {
    expect(page(COLS, ...two, cells('SUBTOTAL', '22', '', '', '629.00')).lines).toHaveLength(2);
    const b = page(COLS, ...two, [['Goods once sold will not be taken back', 60], ['Net Amount', 600], ['629.00', 760]]); // prettier-ignore
    expect(b.lines).toHaveLength(2);
    expect(b.printed_total_paise).toBe(62900);
    const w = page(
      COLS,
      cells('GOLD TEA 250G', '5', 'CTN', '3550.00', '17750.00'),
      cells('Total', '', '', '', '17750.00'),
      [['Rupees Seventeen Thousand', 60]],
      [['Seven Hundred Fifty Only', 60]],
    );
    expect(w.printed_total_paise).toBe(1775000);
  });
  test('a line added by hand below the total is asked for as an item', () => {
    const b = hand(['Tata Salt 1kg x10', '263'], ['Glow Soap 75g x12', '366'], ['Total', '629'], ['Vim Bar x20', '370']); // prettier-ignore
    expect(b.ai_note).toMatch(/May be items too: Vim Bar/);
  });
  test('the number of the line is no part of a new name; rounding and delivery are no items', () => {
    const b = page(
      COLS,
      cells('1 NIMA ROSE 100G', '10', 'PCS', '26.30', '263.00'),
      cells('2 KOVAI PAPAD', '12', 'PCS', '30.50', '366.00'),
      cells('Delivery', '', '', '', '20.00'),
      cells('R/Off', '', '', '', '0.40'),
      cells('Total', '', '', '', '649.40'),
    );
    expect(b.lines.map((l) => l.proposed_item_name)).toEqual(['NIMA ROSE 100G', 'KOVAI PAPAD']);
    expect(b.printed_total_paise).toBe(64940);
  });
});
