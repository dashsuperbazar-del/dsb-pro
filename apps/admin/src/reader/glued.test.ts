import { describe, expect, test } from 'vitest';
import { fakePage, type Put } from './fakePage';
import { dayOf, tailsOf } from './glued';
import type { Known } from './names';
import { readBill, type About } from './readBill';
import { rowsOf } from './rows';

// 28 Dec: seven bills by hand of which the app made ₹89,28,840 of 28,840 and ₹7,01,28,840 of 28,840. Names and
// figures here are made up.
const about: About = {
  today: '2026-12-28',
  shopName: 'My Shop',
  parties: [],
  supplierId: null,
  supplierName: null,
  note: null,
};
const none: Known = { items: [], bought: [], written: [] };
const read = (put: Put[], known = none, more: Partial<About> = {}) =>
  readBill([fakePage(put)], { ...about, ...more }, known);
/** Rows of a name and an amount, the amounts ending in one column. */
const rows = (...list: [name: string, amount: string][]): Put[] =>
  list.flatMap(([name, amount], i): Put[] => [
    [name, 80, 300 + i * 80],
    ...(amount ? [[amount, 860 - amount.length * 16.5, 300 + i * 80] as Put] : []),
  ]);
const rs = (b: ReturnType<typeof read>) => ({
  total: b?.printed_total_paise === undefined ? null : b.printed_total_paise / 100,
  lines: b?.lines.map((l) => (l.printed_line_total_paise ?? NaN) / 100),
});
const counts = (b: ReturnType<typeof read>) =>
  b?.lines.map((l) => [l.source_text, l.qty, l.unit_price_paise / 100]);

describe('what the pen left beside a figure is no part of it', () => {
  const goods: [string, string][] = [
    ['K1>10X1210', '12100'],
    ['K2>10X1450', '14500'],
    ['Zutra 1c/sx2240', '2240'],
  ];

  test('a scribble before the total: only what the lines come to counts', () => {
    const b = read(rows(...goods, ['', '8928840']));
    expect(rs(b)).toEqual({ total: 28840, lines: [12100, 14500, 2240] });
    expect(b!.ai_note).not.toMatch(/add up/);
  });

  test('"Total" written against its figure: the last letter is no 1', () => {
    expect(rs(read(rows(...goods, ['', 'Total28840']))).total).toBe(28840);
    expect(rs(read(rows(...goods, ['', 'Total28,840200']))).total).toBe(28840);
  });

  test('one figure too many is not left out: the same figure can be lost in a line', () => {
    // 14,500 read as 4,500, and the total would be 18,840 without its first figure.
    const b = read(rows(['K1', '12100'], ['K2 big', '4500'], ['Zutra', '2240'], ['', '128840']));
    expect(b!.ai_note).toMatch(/check every amount/);
    expect(tailsOf({ paise: 12884000, cost: 0 }, 2).map((f) => f.paise / 100)).toEqual([8840]);
  });

  test('the count, the letters or the rate before an amount in one word', () => {
    const b = read(
      rows(['Soap Lime 6D.1260', ''], ['Soap Neem 2Br.540', ''], ['Hair oil', '950'], ['', '2750']),
    );
    expect(rs(b)).toEqual({ total: 2750, lines: [1260, 540, 950] });
  });

  test('"=00" written in one stroke', () => {
    const b = read(rows(['Oil 5 ltr', '4500-W'], ['Oil 1 ltr', '1860-2'], ['', '6360']));
    expect(rs(b)).toEqual({ total: 6360, lines: [4500, 1860] });
  });

  test('a dot by a pen that wrote no paise elsewhere', () => {
    const b = read(
      rows(
        ['Lal Batti', '618'],
        ['Pop Ring', '1.70'],
        ['Chana Dal', '3.40'],
        ['Soan Papdi', '456'],
        ['Kewra', '580'],
        ['Sewai', '3150'],
        ['Total', '5314'],
      ),
    );
    expect(rs(b)).toEqual({ total: 5314, lines: [618, 170, 340, 456, 580, 3150] });
  });

  test('paise stay paise', () => {
    const b = read(rows(['Lal Batti', '63.50'], ['Pop Ring', '18.25'], ['Total', '81.75']));
    expect(rs(b)).toEqual({ total: 81.75, lines: [63.5, 18.25] });
  });
});

describe('count times rate', () => {
  test('in one word with the name, a stroke after the rate, a case as "c/s" or "c15"', () => {
    const b = read(
      rows(
        ['K1>10X1210', '12100'],
        ['TB-10e2060/-', '20600'],
        ['Zutra 1c/sx2240', '2240'],
        ['Bibro 1c15x3310', '3310'],
        ['', '38250'],
      ),
    );
    expect(counts(b)).toEqual([
      ['K1 10 × 1210', 10, 1210],
      ['TB 10 × 2060', 10, 2060],
      ['Zutra 1 case × 2240', 1, 2240],
      ['Bibro 1 case × 3310', 1, 3310],
    ]);
  });

  test('it repairs an amount read with a wrong figure, when the total agrees', () => {
    const b = read(rows(['K1>10X1210', '12700'], ['K2>10X1450', '14500'], ['', '26600']));
    expect(rs(b)).toEqual({ total: 26600, lines: [12100, 14500] });
    expect(b!.lines.map((l) => l.flags.includes('check'))).toEqual([true, false]);
    expect(b!.ai_note).not.toMatch(/add up/);
  });

  test('without a total that agrees nothing is repaired: it is asked', () => {
    const b = read(rows(['K1>10X1210', '12700'], ['K2>10X1450', '14500'], ['', '27200']));
    expect(rs(b)).toEqual({ total: 27200, lines: [12700, 14500] });
    expect(b!.lines[0]!.flags).toContain('qty_unclear');
  });

  test('a memo filled in by hand: the rate before the amount, the count at the start or below', () => {
    const b = read([
      ['3 peti', 60, 300],
      ['Oil 500', 260, 300],
      ['1500/-', 560, 300],
      ['4500', 760, 300],
      ['Oil 200', 260, 380],
      ['155/-', 560, 380],
      ['1860', 760, 380],
      ['12', 100, 415],
      ['Total', 560, 520],
      ['6360', 760, 520],
    ]);
    expect(counts(b)).toEqual([
      ['Oil 500 3 peti × 1500', 3, 1500],
      ['Oil 200 12 × 155', 12, 155],
    ]);
    // The count below may belong to another line.
    expect(b!.lines[1]!.flags).toContain('check');
  });

  test('one line and no total on the paper', () => {
    const b = read(rows(['TB-10e2060/-', '20600']));
    expect(counts(b)).toEqual([['TB 10 × 2060', 10, 2060]]);
    expect(b!.ai_note).toMatch(/Total not read/);
  });

  test('learnt from one bill, known on the next with another count and rate', () => {
    const known: Known = {
      items: [{ id: 'k1', name: 'Kesari Pouch', units: [{ level: 1, name: 'bag' }] }],
      bought: [],
      written: [{ partyId: 'ram', text: 'Kes 10 × 1210', itemId: 'k1', level: 1 }],
    };
    const b = read(rows(['Kes>4X1250', '5000'], ['Zutra 2x700', '1400'], ['', '6400']), known, {
      parties: [{ id: 'ram', name: 'Ram Traders', gstin: null }],
      supplierId: 'ram',
    });
    expect(b!.lines[0]).toMatchObject({ item_id: 'k1', qty: 4, unit_price_paise: 125000 });
  });
});

describe('the paper beside or behind the bill', () => {
  test('a figure to the right of the amounts is no amount', () => {
    const b = read([
      ...rows(['Lal Batti', '4500'], ['Pop Ring', '1860'], ['Kewra', '3400'], ['Total', '9760']),
      ['27', 930, 300],
      ['9004', 925, 420],
    ]);
    expect(rs(b)).toEqual({ total: 9760, lines: [4500, 1860, 3400] });
  });

  test('a number of the page above the goods', () => {
    const b = read([
      ['54', 900, 130],
      ...rows(['K1>10X1210', '12100'], ['K2>2X1450', '2900'], ['', '15000']),
    ]);
    expect(rs(b)).toEqual({ total: 15000, lines: [12100, 2900] });
  });

  test('proven goods are never left out so that the rest adds up', () => {
    // 700 lost on the first line, 700 of the second would make up for it.
    const b = read(rows(['K1>10X70', '700'], ['Kewra', '4300'], ['Sewai', '900'], ['', '5200']));
    expect(rs(b).lines).toContain(700);
    expect(b!.ai_note).toMatch(/check every amount/);
  });

  test('a figure as long as a phone number is no amount and no total', () => {
    const b = read(
      rows(['Lal Batti', '618'], ['Pop Ring', '655'], ['Kewra', '60523489'], ['Sewai', '456']),
    );
    expect(rs(b).lines).toEqual([618, 655, NaN, 456]);
    expect(rs(b).total).toBeNull();
  });
});

describe('a short name', () => {
  test('its line is told too when nothing adds up', () => {
    const b = read(
      rows(
        ['Pop Ring-3Dz.1605', ''],
        ['Sewai -12 ps.', '1404'],
        ['M2-5ps.235', ''],
        ['Total', '2644'],
      ),
    );
    expect(rs(b).lines).toEqual([1605, 1404, 235]);
    expect(b!.ai_note).toMatch(/check every amount/);
  });
});

describe('a day written with strokes', () => {
  const on = (t: string, today = '2026-12-28', said = false) => dayOf(t, today, said);
  test('a slash is easily read as a 1', () => {
    for (const t of ['28/12/26', '28/12126', '281/12/26', '28112126', '281/12', '28/12'])
      expect([t, on(t)]).toEqual([t, '2026-12-28']);
    // Five figures are a day only beside the word.
    expect(on('28112')).toBeNull();
    expect(on('28112', '2026-12-28', true)).toBe('2026-12-28');
  });
  test('never a day to come, one long gone, or an amount', () => {
    for (const t of ['29/12/26', '28/10/26', '12100', '2812', '28840'])
      expect([t, on(t)]).toEqual([t, null]);
  });
  test('it is the day of the bill, and no line of it', () => {
    const b = read([
      ['Ravi kaka', 80, 200],
      ['27/12126', 700, 200],
      ...rows(['K1>10X1210', '12100'], ['K2>2X1450', '2900'], ['', '15000']),
    ]);
    expect(b!.bill_date).toBe('2026-12-27');
    expect(rs(b)).toEqual({ total: 15000, lines: [12100, 2900] });
  });
  test('the day of a payment is not that of the bill', () => {
    const b = read([
      ['Jama 21/12126', 80, 200],
      ...rows(['K1>10X1210', '12100'], ['K2>2X1450', '2900'], ['', '15000']),
    ]);
    expect(b!.bill_date).toBeUndefined();
  });
});

describe('a bill the app can hardly read', () => {
  const junk = rows(
    ['Qexz-2h', '456'],
    ['Zomc 3H', '655'],
    ['Btfuil', '380'],
    ['Kodlu 19r', '410'],
  );
  test('nothing proven, nothing known, no total: for a better reader', () => {
    expect(read(junk)!.poor).toBe(true);
  });
  test('not when it adds up, or when count times rate proves most of it', () => {
    expect(read([...junk, ['Total', 500, 640], ['1901', 790, 640]])!.poor).toBeUndefined();
    expect(
      read(rows(['K1>10X1210', '12100'], ['K2>2X1450', '2900'], ['Kewra', '300']))!.poor,
    ).toBeUndefined();
  });
  test('names that cannot be read are of no use, though the sum agrees', () => {
    const faint = junk.map((p): Put =>
      /^\d+$/.test(p[0]) ? p : [p[0], p[1], p[2], { sure: 0.7 }],
    );
    expect(read([...faint, ['Total', 500, 640], ['1901', 790, 640]])!.poor).toBe(true);
  });
});

describe('printed bills', () => {
  test('a photo of a page that curls: every amount stays in its row', () => {
    // The further to the right, the more the paper rises.
    const bend = (x: number) => x * x * 5.5e-5;
    const line = (y: number, ...cells: [string, number][]): Put[] =>
      cells.map(([t, x]) => [t, x, y - bend(x), { size: 22 }]);
    const put = [
      ...line(300, ['Description of Goods', 60], ['Qty', 560], ['Rate', 680], ['Amount', 820]),
      ...[0, 1, 2, 3].flatMap(
        (i) =>
        line(350 + i * 34, [`ZUTRA SOAP ${i + 1}00 GM`, 60], ['10 Pcs', 560], [`${i + 5}.00`, 680], [`${(i + 5) * 10}.00`, 820]), // prettier-ignore
      ),
    ];
    const page = fakePage(put);
    for (const p of page.pieces) p.a = Math.atan(-2 * p.cx * 5.5e-5);
    expect(rowsOf(page, 0).map((r) => r.words.at(-1)!.text)).toEqual([
      'Amount',
      '50.00',
      '60.00',
      '70.00',
      '80.00', // prettier-ignore
    ]);
  });

  test('Tally: the seller above the buyer, and the number below its heading', () => {
    const small = (t: string, x: number, y: number): Put => [t, x, y, { size: 22 }];
    const b = read([
      small('Zutra Enterprises (26-27)', 60, 120),
      small('Invoice No.', 560, 90),
      small('Dated', 780, 90),
      small('41230', 560, 122),
      small('23-Dec-26', 780, 122),
      small('Buyer (Bill to)', 60, 170),
      small('My Shop', 60, 200),
      small('Description of Goods', 60, 300),
      small('Quantity', 480, 300),
      small('Rate', 620, 300),
      small('per', 720, 300),
      small('Amount', 800, 300),
      small('ZUTRA JELLY 240', 60, 350),
      small('2 Pcs', 480, 350),
      small('210.00', 620, 350),
      small('Pcs', 720, 350),
      small('420.00', 800, 350),
      small('Total', 60, 420),
      small('420.00', 800, 420),
    ]);
    expect(b).toMatchObject({
      proposed_supplier_name: 'Zutra Enterprises',
      bill_no: '41230',
      bill_date: '2026-12-23',
    });
  });
});
