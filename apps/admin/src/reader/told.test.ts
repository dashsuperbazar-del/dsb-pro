import { describe, expect, test } from 'vitest';
import { fakePage, type Put } from './fakePage';
import type { Known } from './names';
import { readBill, type About } from './readBill';

// What a fresh review of the 28 Dec reader found: money that came out wrong, or was changed, without a word about it.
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
/** Rows of a name and an amount, the amounts ending in one column. */
const rows = (...list: [name: string, amount: string, more?: Put[3]][]): Put[] =>
  list.flatMap(([name, amount, more], i): Put[] => [
    ...(name ? [[name, 80, 300 + i * 80] as Put] : []),
    ...(amount ? [[amount, 860 - amount.length * 16.5, 300 + i * 80, more] as Put] : []),
  ]);
const money = (b: ReturnType<typeof read>) => ({
  total: b.printed_total_paise === undefined ? null : b.printed_total_paise / 100,
  lines: b.lines.map((l) => (l.printed_line_total_paise ?? NaN) / 100),
});
/** Every digit of it could be another one. */
const vague = (t: string): Put[3] => ({
  sure: 0.85,
  or: Object.fromEntries([...t].map((c, i) => [i, '6778960134'[+c]!])),
});

describe('a line that was lost or cut in two', () => {
  test('its amount is not taken off the total as if a pen had put it there', () => {
    // 12,000 was not read at all.
    const b = read(rows(['Badi 8', ''], ['Papad 12', '600'], ['Elaichi 5', '100'], ['', '12700']));
    expect(b.printed_total_paise).toBe(1270000);
    expect(b.ai_note).toMatch(/add up to ₹700 but the bill says ₹12,700/);
  });

  test('"12, 500" is one figure, in a line and in the total', () => {
    const line = read([
      ...rows(['Badi 10', ''], ['Papad 1', '100'], ['Total', '12600']),
      ['12,', 720, 300],
      ['500', 800, 300],
    ]);
    expect(money(line)).toEqual({ total: 12600, lines: [12500, 100] });
    const total = read([
      ...rows(['Badi>10X1250', '12500'], ['Papad>6X20', '120'], ['Hing>4X90', '360'], ['', '']),
      ['Total', 400, 540],
      ['12,', 720, 540],
      ['980', 800, 540],
    ]);
    expect(money(total)).toEqual({ total: 12980, lines: [12500, 120, 360] });
  });

  test('goods proven by count times rate are never cut to fit a total that lost its front', () => {
    const b = read(
      rows(
        ['Badi>10X1250', '12500'],
        ['Papad>6X20', '120'],
        ['Hing>4X90', '360'],
        ['Total', '980'],
      ),
    );
    expect(money(b).lines).toEqual([12500, 120, 360]);
    expect(b.ai_note).toMatch(/add up to ₹12,980 but the bill says ₹980/);
  });
});

describe('what the sums changed is said', () => {
  test('another reading of an amount: the line shows its photo and the note names both figures', () => {
    const b = read(
      rows(['Badi 5', '1400', { sure: 0.6, or: { 0: '7' } }], ['Papad 6', '900'], ['', '8300']),
    );
    expect(money(b)).toEqual({ total: 8300, lines: [7400, 900] });
    expect(b.lines.map((l) => l.flags.includes('check'))).toContain(true);
    expect(b.ai_note).toMatch(/Badi.*: looks like ₹1,400, ₹7,400 fits the total/);
  });

  test('another reading of the total', () => {
    const b = read(
      rows(['Badi 5', '1400'], ['Papad 6', '900'], ['', '2800', { sure: 0.6, or: { 1: '3' } }]),
    );
    expect(b.printed_total_paise).toBe(230000);
    expect(b.ai_note).toMatch(/total was read as ₹2,800, ₹2,300 is what the lines come to/);
  });

  test('a total cut out of a longer figure', () => {
    const b = read(rows(['Badi>10X1210', '12100'], ['Papad>10X1450', '14500'], ['', '8926600']));
    expect(b.printed_total_paise).toBe(2660000);
    expect(b.ai_note).toMatch(/total was read as ₹89,26,600, ₹26,600 is what the lines come to/);
  });

  test('an amount worked out from the count and the rate asks for a look', () => {
    const b = read(rows(['Badi 12x50', '500'], ['Papad 10x100', '1000'], ['Total', '1600']));
    expect(money(b).lines).toEqual([600, 1000]);
    expect(b.lines[0]!.flags).toContain('check');
    expect(b.ai_note).toMatch(/looks like ₹500, ₹600 fits the total/);
  });

  test('on a printed bill too', () => {
    const b = read([
      ['Item', 60, 200, { size: 16 }],
      ['Qty', 420, 200, { size: 16 }],
      ['Rate', 540, 200, { size: 16 }],
      ['Amount', 700, 200, { size: 16 }],
      ['Badi', 60, 230, { size: 16 }],
      ['1400.00', 700, 230, { size: 16, sure: 0.6, or: { 0: '7' } }],
      ['Papad', 60, 260, { size: 16 }],
      ['10', 420, 260, { size: 16 }],
      ['90.00', 540, 260, { size: 16 }],
      ['900.00', 700, 260, { size: 16 }],
      ['Total', 420, 300, { size: 16 }],
      ['8300.00', 700, 300, { size: 16 }],
    ]);
    expect(money(b)).toEqual({ total: 8300, lines: [7400, 900] });
    expect(b.ai_note).toMatch(/Badi: looks like ₹1,400, ₹7,400 fits the total/);
  });
});

test('pack sizes beside doubtful amounts make no other reading likelier', () => {
  const b = read([
    ['54', 930, 180, vague('54')],
    ['Badi 10x50', 60, 250],
    ['2160', 729, 250, vague('2160')],
    ['Papad 5x20', 60, 320],
    ['40', 758, 320, vague('40')],
    ['Total', 400, 390],
    ['2200', 734, 390, vague('2200')],
  ]);
  expect(money(b)).toEqual({ total: 2200, lines: [2160, 40] });
});

test('paise stay paise where nothing adds up', () => {
  const goods: Parameters<typeof rows> = [
    ['Badi 1', '1250'],
    ['Papad 6', '600'],
    ['Suji 4', '360'],
    ['Hing 10', '12.50'],
    ['Diya 5', '18.75'],
  ];
  for (const more of [[], [['Total', '2341.25']], [['Total', '2241.25']]] as (typeof goods)[])
    expect(money(read(rows(...goods, ...more))).lines).toEqual([1250, 600, 360, 12.5, 18.75]);
});

test('the day of an old balance, a payment, a plot or a page is not that of the bill', () => {
  const goods = rows(['Badi 12', '600'], ['Papad 10', '1000'], ['Total', '1600']);
  for (const put of [
    ['Purana 21/12 4500', 80, 640],
    ['Bakaya 21/12 4500', 80, 640],
    ['Cash 21/12 500', 80, 640],
    ['Adv 21/12 500', 80, 640],
    ['Plot 1/12', 80, 120],
    ['24/12 pcs', 80, 640],
    ['1/1', 900, 40],
  ] as Put[])
    expect(
      readBill([fakePage([...goods, put])], about, none)!.ai_note,
      `${put[0]} is no date`,
    ).toMatch(/Date not read/);
  for (const put of [
    ['28/12', 700, 120],
    ['Cash Memo Date 28/12', 80, 120],
  ] as Put[])
    expect(readBill([fakePage([...goods, put])], about, none)!.bill_date).toBe('2026-12-28');
});

test('each photo has its own column of amounts', () => {
  for (const by of [40, 80, 130, 200]) {
    const one = fakePage([
      DAY,
      ...rows(['Badi 12 50', '600'], ['Papad 10 100', '1000'], ['Hing 6 20', '120']),
    ]);
    const two = fakePage(
      rows(['Kaju 2 1250', '2500'], ['Suji 4 90', '360'], ['Total', '4580']).map(
        ([t, x, y, m]): Put => [t, x + (/^\d+$/.test(t) ? by : 0), y, m],
      ),
      1300,
    );
    const b = readBill([one, two], about, none)!;
    expect(money(b), `${by} px to the right`).toEqual({
      total: 4580,
      lines: [600, 1000, 120, 2500, 360],
    });
  }
});

test('a long name that pushes its figures aside loses none of them', () => {
  const line = (y: number, name: string, by: number, n: number, one: number): Put[] => [
    [name, 60, y],
    [String(n), 380 + by, y],
    [String(one), 480 + by, y],
    [String(n * one), 700 + by, y],
  ];
  for (const by of [80, 110, 130])
    for (const total of [true, false]) {
      const b = read([
        ...line(250, 'Badi', 0, 12, 50),
        ...line(320, 'Papad', 0, 10, 100),
        ...line(390, 'Hing', 0, 5, 20),
        ...line(460, 'Kaju big bag old crop', by, 2, 1250),
        ...(total ? ([['Total', 380, 530], ['4200', 700, 530]] as Put[]) : []),
      ]); // prettier-ignore
      expect(money(b), `${by} px`).toEqual({
        total: total ? 4200 : null,
        lines: [600, 1000, 100, 2500],
      });
    }
});

test('lakhs are money too: asked, not thrown away', () => {
  const goods: Parameters<typeof rows> = [
    ['Kaju 100', '125000'],
    ['Badi 10', '1000'],
    ['Papad 5', '100'],
  ];
  expect(money(read(rows(...goods, ['Total', '126150']))).lines).toEqual([125000, 1000, 100]);
  const b = read(rows(...goods));
  expect(money(b).lines).toEqual([125000, 1000, 100]);
  expect(b.lines[0]!.flags).toContain('check');
});

test('the end of a count proves nothing: "12X100" with 200 beside it is not 2 at 100', () => {
  const b = read(rows(['Badi>12X100', '200'], ['Papad>10X50', '500']));
  expect(b.lines[0]!.qty).not.toBe(2);
  expect(b.lines[0]!.flags.length).toBeGreaterThan(0);
});

test('count and rate in columns of their own prove a line: such a bill is readable', () => {
  const goods: Put[] = ([['Badi', 12, 50], ['Papad', 10, 100], ['Hing', 5, 20], ['Suji', 4, 90]] as const).flatMap(
    ([name, n, one], i): Put[] => [
      [name, 80, 300 + i * 70],
      [String(n), 380, 300 + i * 70],
      [String(one), 480, 300 + i * 70],
      [String(n * one), 800, 300 + i * 70],
    ],
  ); // prettier-ignore
  const b = read(goods);
  expect(b.lines.map((l) => [l.qty, l.unit_price_paise / 100])).toEqual([[12, 50], [10, 100], [5, 20], [4, 90]]); // prettier-ignore
  expect(b.poor).toBeFalsy();
});

describe('the head of a printed bill', () => {
  const small = (t: string, x: number, y: number, size = 16): Put => [t, x, y, { size }];
  const goods = [
    small('Item', 60, 300), small('Qty', 420, 300), small('Rate', 540, 300), small('Amount', 700, 300),
    small('Badi', 60, 330), small('2', 420, 330), small('210.00', 540, 330), small('420.00', 700, 330),
    small('Total', 420, 370), small('420.00', 700, 370),
  ]; // prettier-ignore
  const from = (put: Put[]) =>
    readBill([fakePage([...put, ...goods])], { ...about, supplierName: null }, none)!;

  test('a prayer above the name is no seller', () => {
    const b = from([
      small('Shree Ganeshaya Namah', 300, 60, 22),
      small('Zutra Enterprises', 60, 110, 26),
      small('Invoice No.', 560, 110),
      small('41230', 560, 142),
      small('Buyer (Bill to)', 60, 170),
      small('My Shop', 60, 200),
    ]);
    expect(b.proposed_supplier_name).toMatch(/Zutra Enterprises/i);
  });

  test('a phone number or a serial below an empty "Bill No." is no bill number', () => {
    for (const under of ['9812345670', '1'])
      expect(from([small('Bill No.', 560, 110), small(under, 560, 142)]).bill_no).toBeUndefined();
    expect(from([small('Bill No.', 560, 110), small('41230', 560, 142)]).bill_no).toBe('41230');
  });
});

test('a name learnt with its unit is known with another count, and as the last release wrote it', () => {
  const known = (text: string): Known => ({
    items: [
      { id: 'k1', name: 'Zutra Oil 500ml', units: [{ level: 1, name: 'pcs' }] },
      { id: 'k2', name: 'Pop Ring', units: [{ level: 1, name: 'pcs' }] },
    ],
    bought: [],
    written: [{ partyId: 'ram', text, itemId: 'k1', level: 1 }],
  });
  const of = (put: Put[], text: string) =>
    readBill(
      [fakePage([DAY, ...put])],
      { ...about, parties: [{ id: 'ram', name: 'Ram Traders', gstin: null }], supplierId: 'ram' },
      known(text),
    )!;
  const memo: Put[] = [
    ['12 peti', 80, 300],
    ['Oil 500', 260, 300],
    ['1500/-', 520, 300],
    ['18000', 780, 300],
    ['Total', 400, 380],
    ['18000', 780, 380],
  ];
  for (const text of ['Oil 500 3 peti × 1500', 'Oil 500 3 × 1500 peti']) {
    const [line] = of(memo, text).lines;
    expect([line!.item_id, line!.source_text], text).toEqual(['k1', 'Oil 500 12 peti × 1500']);
  }
  const [line] = of(
    rows(['Nutra>4c/sx1500', '6000'], ['Pop Ring', '100'], ['', '6100']),
    'Nutra>10c/sx1210',
  ).lines;
  expect(line!.item_id).toBe('k1');
  expect(line!.flags).not.toContain('name_unclear');
});
