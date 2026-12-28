import { describe, expect, test } from 'vitest';
import { fakePage, type Put } from './fakePage';
import type { Known } from './names';
import { readBill, type About } from './readBill';

// What a second review of the 28 Dec reader found: ways to write a bill that its test bills did not have.
// Every name and figure is made up.
const about: About = {
  today: '2026-12-28',
  shopName: 'My Shop',
  parties: [],
  supplierId: null,
  supplierName: 'Zutra Traders',
  note: null,
};
const none: Known = { items: [], bought: [], written: [] };
const DAY: Put = ['Date 27/12/26', 600, 60];
const read = (put: Put[], more: Partial<About> = {}) =>
  readBill([fakePage([DAY, ...put])], { ...about, ...more }, none)!;
/** One row: its words and where they start. */
const row = (y: number, ...words: [text: string, x: number, more?: Put[3]][]): Put[] =>
  words.map(([t, x, more]): Put => [t, x, y, more]);
const money = (b: ReturnType<typeof read>) => ({
  total: b.printed_total_paise === undefined ? null : b.printed_total_paise / 100,
  lines: b.lines.map((l) => (l.printed_line_total_paise ?? NaN) / 100),
});
/** Its digit `i` was more likely `d` than the reader thought. */
const or = (i: number, d: string): Put[3] => ({ sure: 0.7, or: { [i]: d }, sharp: true });
const quiet = (b: ReturnType<typeof read>) =>
  expect(b.ai_note).not.toMatch(/looks like|was read as|add up|May be items|left out/);

describe('more than one figure on a line that count times rate could give', () => {
  const papad = (total: boolean) =>
    read([
      ...row(250, ['Papad 12x10', 60], ['120', 480], ['2400', 800]),
      ...row(320, ['Badi 5x20', 60], ['100', 480], ['1500', 800]),
      ...row(390, ['Hing', 60], ['5', 480], ['250', 800]),
      ...(total ? row(500, ['Total', 380], ['4150', 800]) : []),
    ]);
  test('boxes × pieces, the pieces, the amount: the amount is the last one', () => {
    expect(money(papad(true))).toEqual({ total: 4150, lines: [2400, 1500, 250] });
    quiet(papad(true));
  });
  test('so it is on a bill without a total', () => {
    expect(money(papad(false))).toEqual({ total: null, lines: [2400, 1500, 250] });
    expect(papad(false).ai_note).toMatch(/lines add up to ₹4,150/);
  });
  test('"2 ctn x24", "48 pcs", 960 and "5 bag 50", 250, 9000', () => {
    const b = read([
      ...row(250, ['Badi 2 ctn x24', 60], ['48 pcs', 480], ['960', 800]),
      ...row(320, ['Chini 5x50', 60], ['250 kg', 480], ['9000', 800]),
      ...row(390, ['Hing', 60], ['5', 480], ['250', 800]),
    ]);
    expect(money(b).lines).toEqual([960, 9000, 250]);
  });
  test('gross, then with the GST', () => {
    const b = read([
      ...row(250, ['Badi 10x60', 60], ['600', 640], ['630', 800]),
      ...row(320, ['Papad 10x100', 60], ['1000', 640], ['1050', 800]),
      ...row(390, ['Hing 5x40', 60], ['200', 640], ['210', 800]),
      ...row(500, ['Total', 380], ['1890', 800]),
    ]);
    expect(money(b)).toEqual({ total: 1890, lines: [630, 1050, 210] });
  });
  test('one discounted line on a bill without a total', () => {
    const b = read([
      ...row(250, ['Badi 10x60', 60], ['600', 800]),
      ...row(320, ['Papad 10x100', 60], ['1000', 640], ['950', 800]),
      ...row(390, ['Hing 5x40', 60], ['200', 800]),
    ]);
    expect(money(b).lines).toEqual([600, 950, 200]);
  });
  test('a long name that pushes its figures aside', () => {
    const b = read([
      ...row(250, ['Badi', 60], ['10', 380], ['60', 480], ['570', 700]),
      ...row(320, ['Papad', 60], ['10', 380], ['100', 480], ['950', 700]),
      ...row(390, ['Kaju big bag old crop', 60], ['2', 530], ['1250', 630], ['2400', 850]),
      ...row(460, ['Hing', 60], ['8', 380], ['60', 480], ['460', 700]),
      ...row(560, ['Total', 380], ['4380', 700]),
    ]);
    expect(money(b)).toEqual({ total: 4380, lines: [570, 950, 2400, 460] });
  });
  test('the sum so far beside every amount: the amounts count, and nobody is bothered with the sums', () => {
    const b = read([
      ...row(250, ['Badi 5x20', 60], ['100', 640], ['100', 860]),
      ...row(320, ['Papad 8x30', 60], ['240', 640], ['340', 860]),
      ...row(390, ['Hing 4x90', 60], ['360', 640], ['700', 860]),
      ...row(500, ['Total', 380], ['700', 860]),
    ]);
    expect(money(b)).toEqual({ total: 700, lines: [100, 240, 360] });
    quiet(b);
    // Nor on a bill that ends with the last of them.
    const open = read([
      ...row(250, ['Badi 5x20', 60], ['100', 640], ['100', 860]),
      ...row(320, ['Papad 8x30', 60], ['240', 640], ['340', 860]),
      ...row(390, ['Hing 4x90', 60], ['360', 640], ['700', 860]),
    ]);
    expect(money(open).lines).toEqual([100, 240, 360]);
  });
  test('a figure of the paper behind it is left out, and that is said', () => {
    const b = read([
      ...row(250, ['Badi 9x500', 60], ['4500', 700], ['27', 930]),
      ...row(320, ['Papad 5x320', 60], ['1600', 700]),
      ...row(390, ['Hing 3x300', 60], ['900', 700]),
      ...row(500, ['Total', 380], ['7000', 700]),
    ]);
    expect(money(b)).toEqual({ total: 7000, lines: [4500, 1600, 900] });
    expect(b.ai_note).toMatch(/Badi: 27 beside ₹4,500 is left out/);
    expect(b.lines[0]!.flags).toContain('check');
    // Also where it is the only line, with nothing under it.
    const one = read(row(290, ['Soan-20e280/-', 100], ['5600', 776], ['57', 940]));
    expect(money(one).lines).toEqual([5600]);
    expect(one.ai_note).toMatch(/57 beside ₹5,600 is left out/);
  });
});

describe('commas and strokes', () => {
  const lakh = (amount: string, total?: string) =>
    read([
      ...row(250, ['Badi 5', 60], [amount, 760]),
      ...row(320, ['Papad 6', 60], ['600', 800]),
      ...row(390, ['Hing 6', 60], ['240', 800]),
      ...(total ? row(500, ['Total', 380], [total, 760]) : []),
    ]);
  test('a lakh whose second comma was not read stays a lakh', () => {
    expect(money(lakh('1,25000')).lines).toEqual([125000, 600, 240]);
    expect(lakh('1,25000').lines[0]!.flags).toContain('check');
    expect(money(lakh('2,50000')).lines).toEqual([250000, 600, 240]);
    expect(money(lakh('1,25000', '1,25840'))).toEqual({ total: 125840, lines: [125000, 600, 240] });
    quiet(lakh('1,25000', '1,25840'));
  });
  test('what was cut off a figure is said where no total settles it', () => {
    const b = lakh('1-2560');
    expect(b.lines[0]!.flags).toContain('check');
    expect(b.ai_note).toMatch(/Badi: looks like "1-2560", taken as ₹2,560/);
  });
  test('a comma behind the count belongs to it, however the amount looks', () => {
    const put = (total?: string) =>
      read([
        ...row(250, ['Badi 5,', 60], ['450', 800]),
        ...row(320, ['Papad 3,', 60], ['900', 800]),
        ...row(390, ['Hing 2,', 60], ['250', 800]),
        ...(total ? row(500, ['Total', 380], [total, 780]) : []),
      ]);
    expect(money(put('1600'))).toEqual({ total: 1600, lines: [450, 900, 250] });
    quiet(put('1600'));
    expect(money(put()).lines).toEqual([450, 900, 250]);
  });
  test('"Rs3400" is 3,400, on a line and beside the total', () => {
    const b = read([
      ...row(250, ['Badi 4', 60], ['Rs3400', 760]),
      ...row(320, ['Papad 6', 60], ['600', 800]),
      ...row(390, ['Hing 6', 60], ['Rs.240', 770]),
      ...row(500, ['Total', 380], ['Rs4240', 760]),
    ]);
    expect(money(b)).toEqual({ total: 4240, lines: [3400, 600, 240] });
    quiet(b);
  });
  test('an amount of ₹5', () => {
    const b = read([
      ...row(250, ['Badi 9x500', 60], ['4500', 780]),
      ...row(320, ['Toffee', 60], ['1', 480], ['5', 830]),
      ...row(390, ['Hing 3x300', 60], ['900', 800]),
      ...row(500, ['Total', 380], ['5405', 780]),
    ]);
    expect(money(b)).toEqual({ total: 5405, lines: [4500, 5, 900] });
  });
});

describe('sizes, names and what stands above the goods', () => {
  test('"200g x 15" is a size and a count, never 200 pieces of ₹15', () => {
    const b = read([
      ...row(250, ['Harpic 500g x 20', 60], ['9600', 800, or(1, '0')]),
      ...row(320, ['Dettol 200g x 15', 60], ['3600', 800]),
      ...row(390, ['Tata Salt 100g x 2', 60], ['70', 830]),
      ...row(460, ['Kismis 100g x 3', 60], ['1020', 800]),
      ...row(530, ['Elaichi 200g x 24', 60], ['12480', 790]),
      ...row(630, ['Total', 380], ['26170', 790]),
    ]);
    expect(money(b)).toEqual({ total: 26170, lines: [9000, 3600, 70, 1020, 12480] });
  });
  test('a name that ends in "e" keeps it', () => {
    const b = read([
      ...row(250, ['5 Tide20', 60], ['100', 800]),
      ...row(320, ['Badi 6x50', 60], ['300', 800]),
      ...row(390, ['Total', 380], ['400', 800]),
    ]);
    expect(b.lines[0]!.source_text).toMatch(/Tide/);
    expect(money(b)).toEqual({ total: 400, lines: [100, 300] });
  });
  test('a name without an amount stops the total from being cut', () => {
    const put = (first: string, second: string) =>
      read([
        ...row(250, [first, 60], ...(first === 'Kaju' ? [] : [['2000', 780] as [string, number]])),
        ...row(
          320,
          [second, 60],
          ...(second === 'Kaju' ? [] : [['2000', 780] as [string, number]]),
        ),
        ...row(390, ['Papad 6x100', 60], ['600', 800]),
        ...row(500, ['Total', 380], ['1202600', 740]),
      ]);
    expect(money(put('Badi 4x500', 'Kaju')).total).not.toBe(2600);
    // Above the first line it can be the buyer's name as well: it is named.
    expect(put('Kaju', 'Badi 4x500').ai_note).toMatch(/May be items too: Kaju/);
  });
  test('an empty "Bill No" takes nothing from the first line, nor a PIN code or a GST number', () => {
    const goods = [
      ...row(300, ['Papad 6x50', 60], ['300', 800]),
      ...row(370, ['Total', 380], ['300', 800]),
    ];
    const no = (...put: Put[]) =>
      readBill(
        [fakePage([['Date 27/12/26', 600, 60], ['Bill No', 60, 130], ...put, ...goods])],
        about,
        none,
      )!.bill_no;
    expect(no(['12 pkt Badi', 60, 190], ['600', 800, 190])).toBeUndefined();
    expect(no(['751001', 60, 190])).toBeUndefined();
    expect(no(['21ABCDE1234F1Z5', 60, 190])).toBeUndefined();
    expect(no(['A-213', 60, 190])).toBe('A-213');
  });
  test('"Bal" in a name does not make its day that of an old balance', () => {
    const b = readBill(
      [
        fakePage([
          ['Balaji Traders', 60, 60],
          ['Date 27/12/26', 600, 60],
          ...row(250, ['Badi 6x50', 60], ['300', 800]),
          ...row(320, ['Papad 2x50', 60], ['100', 800]),
          ...row(390, ['Total', 380], ['400', 800]),
        ]),
      ],
      about,
      none,
    )!;
    expect(b.bill_date).toBe('2026-12-27');
  });
});

describe('a total that is taken for another figure is always said', () => {
  const small = (t: string, x: number, y: number, more: Put[3] = {}): Put => [
    t,
    x,
    y,
    { size: 16, ...more },
  ];
  const table = (y: number, ...lines: [string, string, string, string, Put[3]?][]): Put[] => [
    small('Description', 60, y),
    small('Qty', 420, y),
    small('Rate', 540, y),
    small('Amount', 760, y),
    ...lines.flatMap(([name, qty, rate, amount, more], i): Put[] => [
      small(name, 60, y + 30 + i * 26),
      small(qty, 420, y + 30 + i * 26),
      small(rate, 540, y + 30 + i * 26),
      small(amount, 760, y + 30 + i * 26, more),
    ]),
  ];
  const foot = (y: number, ...list: [string, string, Put[3]?][]): Put[] =>
    list.flatMap(([t, v, more], i): Put[] => [
      small(t, 420, y + i * 28),
      small(v, 760, y + i * 28, more),
    ]);
  const badi: [string, string, string, string][] = [
    ['Badi Masala', '5', '200.00', '1000.00'],
    ['Papad Plain', '6', '100.00', '600.00'],
  ];
  test('the grand total of a printed bill, behind the GST or a discount', () => {
    const gst = readBill(
      [
        fakePage([
          small('Dt 27/12/26', 700, 60),
          ...table(160, ...badi),
          ...foot(
            260,
            ['Total', '1600.00'],
            ['CGST', '40.00'],
            ['SGST', '40.00'],
            ['Grand Total', '1880.00', or(1, '6')],
          ),
        ]),
      ],
      about,
      none,
    )!;
    expect(gst.printed_total_paise).toBe(168000);
    expect(gst.ai_note).toMatch(/total was read as ₹1,880, ₹1,680 fits the rest of the bill/);
    const less = readBill(
      [
        fakePage([
          small('Dt 27/12/26', 700, 60),
          ...table(160, ...badi),
          ...foot(
            260,
            ['Total', '1600.00'],
            ['Discount', '100.00'],
            ['Grand Total', '1300.00', or(1, '5')],
          ),
        ]),
      ],
      about,
      none,
    )!;
    expect(less.printed_total_paise).toBe(150000);
    expect(less.ai_note).toMatch(/₹1,300, ₹1,500 fits/);
  });
  test('by hand, behind the freight', () => {
    const b = read([
      ...row(250, ['Badi 5x200', 60], ['1000', 780]),
      ...row(320, ['Papad 8x100', 60], ['800', 800]),
      ...row(390, ['Total', 380], ['1800', 780]),
      ...row(460, ['Freight', 380], ['50', 820]),
      ...row(530, ['Total', 380], ['1650', 780, or(1, '8')]),
    ]);
    expect(b.printed_total_paise).toBe(185000);
    expect(b.ai_note).toMatch(/₹1,650, ₹1,850 fits/);
  });
  test('not when the figure is right as it was read', () => {
    const b = read([
      ...row(250, ['Badi 5x200', 60], ['1000', 780]),
      ...row(320, ['Papad 8x100', 60], ['800', 800]),
      ...row(390, ['Total', 380], ['1800', 780]),
      ...row(460, ['Freight', 380], ['50', 820]),
      ...row(530, ['Total', 380], ['1850', 780, or(2, '0')]),
    ]);
    expect(b.printed_total_paise).toBe(185000);
    expect(b.ai_note).not.toMatch(/was read as/);
  });
  test('each of two photos with its own total', () => {
    const b = readBill(
      [
        fakePage([
          small('Dt 27/12/26', 700, 60),
          ...table(160, ...badi),
          ...foot(260, ['Total', '1600.00']),
        ]),
        fakePage([
          ...table(160, ['Hing Dana', '4', '100.00', '400.00']),
          ...foot(260, ['Total', '900.00', or(0, '4')]),
        ]),
      ],
      about,
      none,
    )!;
    expect(b.printed_total_paise).toBe(200000);
    expect(b.ai_note).toMatch(/total was read as ₹2,500, ₹2,000 fits/);
  });
  test('packs priced by the kg, whose size is worked out from the amount', () => {
    const b = readBill(
      [
        fakePage([
          small('Dt 27/12/26', 700, 60),
          small('Description', 60, 160),
          small('Qty', 420, 160),
          small('Rate', 540, 160),
          small('per', 640, 160),
          small('Amount', 760, 160),
          ...[
            ['Chini', '10 pkt', '50.00', 'Kg', '20,000.00'],
            ['Lal Masur', '6 pkt', '54.50', 'Kg', '9,810.00'],
          ].flatMap(([a, q, r, p, m], i): Put[] => [
            small(a!, 60, 190 + i * 26),
            small(q!, 420, 190 + i * 26),
            small(r!, 540, 190 + i * 26),
            small(p!, 640, 190 + i * 26),
            small(m!, 760, 190 + i * 26, i ? {} : or(1, '5')),
          ]),
          small('Total', 420, 270),
          small('34,810.00', 760, 270),
        ]),
      ],
      about,
      none,
    )!;
    expect(b.lines[0]!.printed_line_total_paise).toBe(2500000);
    expect(b.lines[0]!.flags).toContain('check');
    expect(b.ai_note).toMatch(/Chini: looks like ₹20,000, ₹25,000 fits the total/);
  });
});

test('who a printed bill is from: no motto, and nobody when two names are as big', () => {
  const from = (...top: [string, number][]) =>
    readBill(
      [
        fakePage([
          ...top.map(([t, size], i): Put => [t, 60, 60 + i * 40, { size }]),
          ['Dt 27/12/26', 700, 60, { size: 16 }],
          ['Buyer (Bill to)', 60, 200, { size: 16 }],
          ['My Shop', 60, 224, { size: 16 }],
          ...(
            [
              ['Description', 60],
              ['Qty', 420],
              ['Rate', 540],
              ['Amount', 760],
            ] as const
          ).map(([t, x]): Put => [t, x, 280, { size: 16 }]),
          ...(
            [
              ['Badi Masala', 60],
              ['5', 420],
              ['200.00', 540],
              ['1000.00', 760],
            ] as const
          ).map(([t, x]): Put => [t, x, 310, { size: 16 }]),
          ['Total', 420, 350, { size: 16 }],
          ['1000.00', 760, 350, { size: 16 }],
        ]),
      ],
      { ...about, supplierName: null },
      none,
    )!.proposed_supplier_name;
  expect(from(['Jai Mata Di', 26], ['Zutra Enterprises', 26])).toBe('Zutra Enterprises');
  expect(from(['Quality is our motto', 26], ['Zutra Enterprises', 26])).toBe('Zutra Enterprises');
  expect(from(['Zutra Enterprises', 26], ['Purani Haveli', 26])).toBe('Zutra Enterprises');
  expect(from(['Purani Haveli', 25], ['Zutra Brijlal', 26])).toBeUndefined();
});

describe('what a third review found', () => {
  const col = (y: number, name: string, ...c: [text: string, right: number][]): Put[] =>
    row(y, [name, 60], ...c.map(([t, x]): [string, number] => [t, x - t.length * 16.5]));
  const under = (y: number, t: string, v: string, right = 860): Put[] =>
    row(y, [t, 380], [v, right - v.length * 16.5]);
  test('GST on every line, then the sum, the GST and the total', () => {
    const b = read([
      ...col(250, 'Badi 10x60', ['600', 640], ['630', 860]),
      ...col(320, 'Papad 10x100', ['1000', 640], ['1050', 860]),
      ...col(390, 'Hing 5x40', ['200', 640], ['210', 860]),
      ...under(460, 'Total', '1800'),
      ...under(530, 'GST', '90'),
      ...under(600, 'Total', '1890'),
    ]);
    expect(money(b)).toEqual({ total: 1890, lines: [630, 1050, 210] });
    quiet(b);
  });
  test('the discount taken off on every line, then the sum, "Less" and the total', () => {
    const b = read([
      ...col(250, 'Badi 10x60', ['600', 640], ['570', 860]),
      ...col(320, 'Papad 10x100', ['1000', 640], ['950', 860]),
      ...col(390, 'Hing 5x40', ['200', 640], ['190', 860]),
      ...under(460, 'Total', '1800'),
      ...under(530, 'Less', '90'),
      ...under(600, 'Total', '1710'),
    ]);
    expect(money(b)).toEqual({ total: 1710, lines: [570, 950, 190] });
    quiet(b);
  });
  test('a small amount behind the pieces is the amount', () => {
    const one = read([
      ...col(250, 'Toffee 12x10', ['120', 560], ['48', 860]),
      ...col(320, 'Badi 10x60', ['600', 860]),
      ...col(390, 'Papad 10x100', ['1000', 860]),
      ...under(460, 'Total', '1648'),
    ]);
    expect(money(one)).toEqual({ total: 1648, lines: [48, 600, 1000] });
    quiet(one);
    const all = read([
      ...col(250, 'Pen 5x100', ['500', 560], ['95', 860]),
      ...col(320, 'Pencil 10x20', ['200', 560], ['80', 860]),
      ...under(390, 'Total', '175'),
    ]);
    expect(money(all)).toEqual({ total: 175, lines: [95, 80] });
    quiet(all);
  });
  test('"Page 2", "Bill No 5", "Bags 4" are no goods', () => {
    const goods = [
      ...col(250, 'Badi 10x60', ['600', 860]),
      ...col(320, 'Papad 10x100', ['1000', 860]),
    ];
    for (const [w, n] of [
      ['Page', '2'],
      ['Bill No', '5'],
      ['Memo No', '7'],
      ['Book No', '3'],
    ] as const)
      // prettier-ignore
      for (const total of [true, false])
        expect(
          money(read([...row(160, [w, 600], [n, 843.5]), ...goods, ...(total ? under(390, 'Total', '1600') : [])])).lines, // prettier-ignore
          `${w} ${n} ${total}`,
        ).toEqual([600, 1000]);
    expect(
      money(read([...goods, ...col(390, 'Bags', ['4', 860]), ...under(460, 'Total', '1600')])),
    ).toEqual({ total: 1600, lines: [600, 1000] });
  });
  test('"Om Traders", "Quality Foods" are sellers, the address under them is not', () => {
    for (const name of [
      'Om Dairy',
      'Quality Bakery',
      'Jay Maa Tarini Masala',
      'Trust Pharma',
      'Shubh Labh Traders',
      'Our Mart',
      'Om Traders',
      'Jai Durga Store',
      'Jay Ambe Agency',
      'Quality Foods',
      'Zutra Services',
      'Trust Mart',
      'Allah Baksh and Sons',
    ])
      // prettier-ignore
      expect(
        readBill(
          [
            fakePage([
              [name, 60, 60, { size: 30 }],
              ['Main Market Cuttack', 60, 100, { size: 18 }],
              ...row(180, ['Description', 60], ['Qty', 420], ['Rate', 540], ['Amount', 760]),
              ...row(230, ['Badi Masala', 60], ['5', 420], ['200.00', 540], ['1000.00', 760]),
              ...row(290, ['Total', 420], ['1000.00', 760]),
            ]),
          ],
          { ...about, supplierName: null },
          none,
        )!.proposed_supplier_name,
      ).toBe(name);
  });
  test('the date beside "Purana Bazar", never that of an old balance', () => {
    const day = (...head: Put[]) =>
      readBill(
        [
          fakePage([
            ...head,
            ...col(250, 'Badi 10x60', ['600', 860]),
            ...under(320, 'Total', '600'),
          ]),
        ],
        about,
        none,
      )!.bill_date;
    expect(day(['Purana Bazar Cuttack', 60, 60], ['Date 27/12/26', 600, 60])).toBe('2026-12-27');
    expect(day(['Old Market Road Date 27/12/26', 60, 60])).toBe('2026-12-27');
    expect(day(['Old bal 12/11/26', 60, 60])).toBeUndefined();
  });
});

describe('what every way of writing against every other found', () => {
  const col = (y: number, name: string, ...c: [text: string, right: number, more?: Put[3]][]) =>
    row(
      y,
      [name, 60],
      ...c.map(([t, x, m]): [string, number, Put[3]?] => [t, x - t.length * 16.5, m]),
    );
  test('a line of a lakh is no PIN code: none is lost beside the sum so far', () => {
    const b = read([
      ...col(250, 'Rin Bar 20', ['121000', 800], ['121000', 970]),
      ...col(320, 'Poha Thick 20', ['121000', 800], ['242000', 970]),
      ...col(390, 'Arhar Dal 4', ['5280', 800], ['247280', 970]),
      ...col(460, 'Total', ['247280', 800]),
    ]);
    // Not one line of 2,47,280 that seems to be the whole bill.
    expect(b.lines).toHaveLength(3);
  });
  test('"54   54" is an amount written twice, not ₹54.54', () => {
    const b = read([
      ...col(250, 'Hing 100g x 3', ['54', 640], ['54', 800]),
      ...col(320, 'Suji 50g x 3', ['30', 640], ['30', 800]),
      ...col(390, 'Total', ['84', 640], ['84', 800]),
    ]);
    expect(money(b)).toEqual({ total: 84, lines: [54, 30] });
  });
  test('net amounts: one of them read wrong is not put right by count times rate', () => {
    const b = read([
      ...col(250, 'Poha 3@8', ['23', 800]),
      ...col(320, 'Harpic 4@18', ['68', 800]),
      ...col(390, 'Maida 2@12', ['28', 800, or(1, '3')]),
      ...col(460, 'Dettol 10@9', ['86', 800]),
      ...col(530, 'Total', ['200', 800]),
    ]);
    expect(money(b)).toEqual({ total: 200, lines: [23, 68, 23, 86] });
    expect(b.ai_note).toMatch(/looks like ₹28, ₹23 fits the total/);
  });
  test('one rupee off among whole rupees is said', () => {
    const b = read([
      ...col(250, 'Badi 2', ['441', 860]),
      ...col(320, 'Papad 3', ['72', 860]),
      ...col(390, 'Total', ['512', 860]),
    ]);
    expect(b.ai_note).toMatch(/add up to ₹513 but the bill says ₹512: .* a rupee off/);
  });
  test('sums of a few lines each, beside the last of them, are no amounts', () => {
    const b = read([
      ...col(250, 'Dhoop 6x12', ['72', 640]),
      ...col(320, 'Elaichi 2x210', ['420', 640], ['492', 860]),
      ...col(390, 'Maida 12x35', ['420', 640]),
      ...col(460, 'Sabun 10x10', ['100', 640], ['520', 860]),
    ]);
    expect(money(b)).toEqual({ total: null, lines: [72, 420, 420, 100] });
    expect(b.ai_note).not.toMatch(/left out/);
  });
  test('unless the bill says so itself', () => {
    for (const foot of ['Round off', 'Less']) {
      const b = read([
        ...col(250, 'Badi 2', ['601', 860]),
        ...col(320, 'Papad 3', ['1000', 860]),
        ...col(390, foot, ['1', 860]),
        ...col(460, 'Total', ['1600', 860]),
      ]);
      expect(b.ai_note, foot).not.toMatch(/a rupee off/);
    }
    const gst = read([
      ...col(250, 'Badi 2', ['17', 860]),
      ...col(320, 'Papad 3', ['80', 860]),
      ...col(390, 'Total', ['96', 860]),
      ...col(460, 'GST', ['1', 860]),
      ...col(530, 'Total', ['98', 860]),
    ]);
    expect(gst.ai_note).toMatch(/add up to|Not in the total/);
  });
  test('two photos with a total each: the goods of the first are not lost unsaid', () => {
    const page = (names: string[], total: string) =>
      fakePage([
        ...names.flatMap((n, i) => row(250 + i * 70, [n, 60])),
        ...col(250 + names.length * 70, 'Total', [total, 760]),
      ]);
    const b = readBill(
      [page(['Badi 10 600', 'Papad 6 240'], '840'), page(['Suji 5 250', 'Maida 3 90', 'Poha 2 80'], '420')], // prettier-ignore
      about,
      none,
    )!;
    expect(b.ai_note).toMatch(/May be items too: Badi 10 600; Papad 6 240/);
  });
  test('the address and the telephone above the goods are no goods', () => {
    for (const above of ['Bazar Cuttack 753001 Shop 12', 'Tel 2345678 / 2345679']) {
      const b = read([
        [above, 60, 180],
        ...col(250, 'Badi 10', ['600', 860]),
        ...col(320, 'Papad 6', ['240', 860]),
        ...col(390, 'Total', ['840', 860]),
      ]);
      quiet(b);
    }
  });
  test('the number of the line behind the amount is left alone', () => {
    const b = read([
      ...col(250, 'Badi 12x4', ['48', 860], ['(1)', 950]),
      ...col(320, 'Hing 1x8', ['8', 860], ['(2)', 950]),
      ...col(390, 'Dhoop 3x12', ['36', 860], ['(3)', 950]),
      ...col(460, 'Total', ['92', 860]),
    ]);
    expect(money(b)).toEqual({ total: 92, lines: [48, 8, 36] });
  });
});
