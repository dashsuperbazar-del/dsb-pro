import { describe, expect, test } from 'vitest';
import { fakePage, type Put } from './fakePage';
import type { Known } from './names';
import { readBill, type About } from './readBill';

// A sum written out under the goods: what they come to, less something, and what is left. The owner's bill of 28 Dec had
// one bottle taken off that had not come: the scanner gave the sum before it and two empty lines. Every figure is made up.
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
const HEADS: Put[] = [
  ['Qty.', 60, 200],
  ['Particulars', 280, 200],
  ['Rate', 600, 200],
  ['Amount', 780, 200],
];
/** 4,200 + 1,620 + 3,000 = 8,820. */
const GOODS: [string, string, string, string][] = [
  ['3', 'Badi one lit', '1400/-', '4200'],
  ['12', 'Badi bottle', '135/-', '1620'],
  ['4', 'Papad jar', '750/-', '3000'],
];
const memo = (goods = GOODS, heads = HEADS): Put[] => [
  ['Date 27/12/26', 600, 60],
  ...heads,
  ...goods.flatMap(([q, name, rate, amount], i): Put[] => [
    [q, 70, 290 + i * 80, by],
    [name, 190, 290 + i * 80, by],
    [rate, 600, 290 + i * 80, by],
    [amount, 780, 290 + i * 80, by],
  ]),
];
/** The sum under the goods, one figure below the other. */
const sums = (...list: [text: string, word?: string][]): Put[] =>
  list.flatMap(([text, word], i): Put[] => [
    ...(word ? [[word, 260, 640 + i * 60, by] as Put] : []),
    [text, 700 - text.replace(/\D/g, '').length * 16, 640 + i * 60, by],
  ]);
const read = (put: Put[]) => readBill([fakePage(put)], about, none)!;
const money = (b: ReturnType<typeof read>) => ({
  total: (b.printed_total_paise ?? NaN) / 100,
  lines: b.lines.map((l) => [
    l.qty,
    l.received_qty ?? null,
    (l.printed_line_total_paise ?? NaN) / 100,
  ]),
});
const ALL = [
  [3, null, 4200],
  [12, null, 1620],
  [4, null, 3000],
];
const ONE_SHORT = [
  [3, null, 4200],
  [12, 11, 1620],
  [4, null, 3000],
];

describe('goods that did not come, taken off under the bill', () => {
  const boxes: [string, Put[]][] = [
    [
      'with the total once more in its box',
      [
        ['Total', 560, 1200],
        ['8,820', 780, 1200, by],
      ],
    ],
    [
      'with the box read as one figure with its paise',
      [
        ['Total', 560, 1200],
        ['8,820200', 780, 1200, by],
      ],
    ],
    ['without a box', []],
  ];
  for (const [name, box] of boxes)
    for (const left of ['8685', '8,685', '8685200', '8685280'])
      test(`${name}, what is left read as "${left}"`, () => {
        const b = read([...memo(), ...sums(['8,820'], ['135'], [left]), ...box]);
        expect(money(b)).toEqual({ total: 8685, lines: ONE_SHORT });
        expect(b.ai_note).toMatch(/₹135 is taken off under the items/);
        expect(b.ai_note).toMatch(/12 billed, 11 (?:came|received)/);
        expect(b.ai_note).not.toMatch(/items too|check every amount|last figure/);
        // The line says so as well: the owner is to compare it with the paper.
        expect(b.lines[1]!.flags).toContain('check');
      });

  test('without printed headings', () => {
    const goods: [string, string][] = [
      ['Badi one lit 3x1400', '4200'],
      ['Badi bottle 12x135', '1620'],
      ['Papad jar 4x750', '3000'],
    ];
    const put = goods.flatMap(([n, a], i): Put[] => [
      [n, 80, 290 + i * 80, by],
      [a, 780, 290 + i * 80, by],
    ]);
    const under = (['8820', '135', '8685'] as const).map((t, i): Put => [t, 780, 560 + i * 70, by]);
    const b = read([['Date 27/12/26', 600, 60], ...put, ...under]);
    expect(money(b)).toEqual({ total: 8685, lines: ONE_SHORT });
    expect(b.ai_note).toMatch(/₹135 is taken off under the items/);
  });

  test('two of them, one below the other', () => {
    const b = read([...memo(), ...sums(['8820'], ['135'], ['750'], ['7935'])]);
    expect(money(b)).toEqual({
      total: 7935,
      lines: [
        [3, null, 4200],
        [12, 11, 1620],
        [4, 3, 3000],
      ],
    });
  });

  test('a round price counts when a word says that goods came back or were short', () => {
    const goods: typeof GOODS = [['3', 'Badi one lit', '1400/-', '4200'], ['6', 'Papad jar', '500/-', '3000']]; // prettier-ignore
    for (const word of ['Short', 'Less one jar short', 'Return', 'Damage']) {
      const b = read([...memo(goods), ...sums(['7200'], ['500', word], ['6700'])]);
      expect([word, money(b)]).toEqual([word, { total: 6700, lines: [[3, null, 4200], [6, 5, 3000]] }]); // prettier-ignore
    }
  });
});

describe('what is taken off and is no line of the bill', () => {
  test('is told, and the total is what is left; no quantity changes', () => {
    const b = read([...memo(), ...sums(['8820'], ['88'], ['8732'])]);
    expect(money(b)).toEqual({ total: 8732, lines: ALL });
    expect(b.ai_note).toMatch(/₹88 is taken off under the items: ₹8,820 becomes ₹8,732/);
  });

  test('the price of two lines: nobody can say which', () => {
    const goods: typeof GOODS = [['3', 'Badi one lit', '135/-', '405'], ['12', 'Papad jar', '135/-', '1620']]; // prettier-ignore
    const b = read([...memo(goods), ...sums(['2025'], ['135'], ['1890'])]);
    expect(money(b)).toEqual({ total: 1890, lines: [[3, null, 405], [12, null, 1620]] }); // prettier-ignore
  });

  test('all of a line: nothing of it came, that is for the owner', () => {
    const b = read([...memo(), ...sums(['8820'], ['1620'], ['7200'])]);
    expect(money(b).lines).toEqual(ALL);
    expect(b.ai_note).toMatch(/₹1,620 is taken off under the items/);
  });

  // Money paid is no discount: the bill stays what it was, and the owner enters the payment.
  test('a round sum without a word may be a payment: the bill stays as it is', () => {
    for (const [paid, left] of [
      ['5000', '3820'],
      ['1400', '7420'],
    ]) {
      // prettier-ignore
      const b = read([...memo(), ...sums(['8820'], [paid!], [left!])]);
      expect([paid, money(b)]).toEqual([paid, { total: 8820, lines: ALL }]);
      expect(b.ai_note).toMatch(/taken off under the items.*paid/);
    }
  });

  test('"Paid", "Jama", "GPay", "Balance" beside it: a payment, also when it is the price of a line, and it is told', () => {
    for (const word of [
      'Paid',
      'Jama',
      'Cash',
      'Advance',
      'UPI',
      'GPay',
      'PhonePe',
      'Online',
      'Recd',
      'Received',
      'Chq',
      'Nagad',
    ]) {
      const b = read([...memo(), ...sums(['8820'], ['135', word], ['8685'])]);
      expect([word, money(b)]).toEqual([word, { total: 8820, lines: ALL }]);
      expect(b.ai_note).toContain(
        `₹135 is taken off under the items ("${word}") and ₹8,685 is left: enter it as a payment`,
      );
    }
    for (const word of ['Balance', 'Bal', 'Baki', 'Due']) {
      const b = read([...memo(), ...sums(['8820'], ['135'], ['8685', word])]);
      expect([word, money(b)]).toEqual([word, { total: 8820, lines: ALL }]);
    }
  });

  test('figures that do not come to it, or stand elsewhere on the paper, are left alone', () => {
    expect(money(read([...memo(), ...sums(['8820'], ['135'], ['8675'])])).lines).toEqual(ALL);
    const b = read([
      ...memo(),
      ['8820', 640, 640, by],
      ['135', 200, 700, by],
      ['8685', 900, 760, by],
    ]);
    expect(money(b)).toEqual({ total: 8820, lines: ALL });
  });
});

describe('a paper beside the bill', () => {
  test('a word left of the table and a figure right of it are no item; the owner is told', () => {
    const b = read([...memo().map(([t, x, y, m]): Put => [t, x + 150, y, m]), ['ZFO', 10, 330, by], ['2', 1040, 330, by], ['Total', 710, 1200], ['8,820', 930, 1200, by]]); // prettier-ignore
    expect(money(b)).toEqual({ total: 8820, lines: ALL });
    expect(b.ai_note).toMatch(/ZFO/);
  });

  test('a line of the bill whose amount was not read is still asked for', () => {
    const goods: typeof GOODS = [...GOODS, ['2', 'Hing dabba', '', '']];
    const b = read([...memo(goods), ['Total', 560, 1200], ['8,820', 780, 1200, by]]);
    expect(`${b.lines.map((l) => l.source_text)} ${b.ai_note}`).toMatch(/Hing dabba/);
  });
});

test('by hand: a word and a figure on both sides of the lines are of another paper', () => {
  const goods: [string, string][] = [
    ['Badi one lit 3x1400', '4200'],
    ['Badi bottle 12x135', '1620'],
    ['Papad jar 4x750', '3000'],
    ['Hing dabba 2', ''],
  ];
  const put = goods.flatMap(([n, a], i): Put[] => [
    [n, 180, 290 + i * 80, by],
    ...(a ? [[a, 780, 290 + i * 80, by] as Put] : []),
  ]);
  const b = read([['Date 27/12/26', 600, 60], ...put, ['ZFO', 10, 330, by], ['2', 960, 330, by], ['8820', 780, 660, by]]); // prettier-ignore
  const said = `${b.lines.map((l) => l.source_text).join(' | ')}`;
  expect(said).not.toMatch(/ZFO/);
  expect(b.ai_note).toMatch(/ZFO/);
  expect(`${said} ${b.ai_note}`).toMatch(/Hing dabba/);
});

test('a line without a rate: one of it costs its amount divided by its count', () => {
  const put = [['Badi bottle - 12 pcs', '1620'], ['Papad jar - 4 pcs', '3000'], ['', '4620'], ['', '135'], ['', '4485']]; // prettier-ignore
  const b = read([
    ['Date 27/12/26', 600, 60],
    ...put.flatMap(([n, a], i): Put[] => [...(n ? [[n, 80, 290 + i * 80, by] as Put] : []), [a!, 780, 290 + i * 80, by]]), // prettier-ignore
  ]);
  expect(money(b)).toEqual({ total: 4485, lines: [[12, 11, 1620], [4, null, 3000]] }); // prettier-ignore
  expect(b.lines.map((l) => l.unit_price_paise)).toEqual([13500, 0]);
});

test('a small sum that a cheap line divides may be a discount: no quantity changes unless a word says so', () => {
  const goods: typeof GOODS = [['3', 'Badi one lit', '1400/-', '4200'], ['40', 'Hing pouch', '16/-', '640']]; // prettier-ignore
  const open = read([...memo(goods), ...sums(['4840'], ['64'], ['4776'])]);
  expect(money(open)).toEqual({ total: 4776, lines: [[3, null, 4200], [40, null, 640]] }); // prettier-ignore
  expect(open.ai_note).toMatch(/Enter it as a discount, or as goods that did not come/);
  const told = read([...memo(goods), ...sums(['4840'], ['64', 'Short'], ['4776'])]);
  expect(money(told)).toEqual({ total: 4776, lines: [[3, null, 4200], [40, 36, 640]] }); // prettier-ignore
});

test('two lines that both could be it, one of them cheap or gone altogether: nobody can say which', () => {
  const pair = (goods: typeof GOODS, off: string, left: string) => {
    const sum = String(goods.reduce((n, g) => n + Number(g[3]), 0));
    const b = read([...memo(goods), ...sums([sum], [off], [left])]);
    return [
      b.lines.map((l) => l.received_qty ?? null),
      Number(left) * 100 === b.printed_total_paise,
    ];
  };
  // ₹92: one of ₹92 or two of ₹46.
  expect(pair([['15', 'Badi one lit', '92/-', '1380'], ['6', 'Hing pouch', '46/-', '276']], '92', '1564')).toEqual([[null, null], true]); // prettier-ignore
  // ₹165: one of twelve, or the only one of the other.
  expect(pair([['12', 'Badi one lit', '165/-', '1980'], ['1', 'Hing jar', '165/-', '165']], '165', '1980')).toEqual([[null, null], true]); // prettier-ignore
});
test('"Less" alone may be a discount: of a cheap line no quantity changes, of a dear one it does', () => {
  const goods: typeof GOODS = [['3', 'Badi one lit', '1400/-', '4200'], ['40', 'Hing pouch', '16/-', '640']]; // prettier-ignore
  const cheap = read([...memo(goods), ...sums(['4840'], ['64', 'Less'], ['4776'])]);
  expect(money(cheap)).toEqual({ total: 4776, lines: [[3, null, 4200], [40, null, 640]] }); // prettier-ignore
  const dear = read([...memo(goods), ...sums(['4840'], ['1400', 'Less'], ['3440'])]);
  expect(money(dear)).toEqual({ total: 3440, lines: [[3, 2, 4200], [40, null, 640]] }); // prettier-ignore
});

describe('no quantity changes for what is no missing goods', () => {
  const off = (text: string, word: string | undefined, left: string) =>
    read([...memo(), ...sums(['8820'], word ? [text, word] : [text], [left])]);
  test('any word of a discount beside the price of a line', () => {
    for (const word of ['Dis', 'T.D.', 'Chhut', 'Chhoot', 'Sch.', 'C.D.', 'Spl. Dis.', '2%']) {
      const b = off('135', word, '8685');
      expect([word, money(b)]).toEqual([word, { total: 8685, lines: ALL }]);
      expect(b.ai_note).toMatch(/₹135 is taken off under the items \(".*"\): ₹8,820 becomes ₹8,685\. Enter it as a discount/); // prettier-ignore
    }
  });
  test('a round discount is no payment', () => {
    for (const word of ['Dis', 'T.D.', 'Chhut', 'Chhoot', 'Sch.', '2%', 'Puja Offer'])
      expect([word, money(off('200', word, '8620')).total]).toEqual([word, 8620]);
    expect(money(off('200', 'Ramesh', '8620')).total).toBe(8820);
  });
  test('a word that nobody knows, also beside "Less"', () => {
    for (const word of ['Less Credit Note', 'Ramesh', 'Less Mela'])
      expect([word, money(off('135', word, '8685')).lines]).toEqual([word, ALL]);
    for (const word of ['Less', 'Kam', 'Short'])
      expect([word, money(off('135', word, '8685')).lines]).toEqual([word, ONE_SHORT]);
  });
  test('a whole per cent of the bill, though it is the price of so many', () => {
    const goods: typeof GOODS = [['100', 'Badi bottle', '60/-', '6000']];
    const b = read([...memo(goods), ...sums(['6000'], ['120'], ['5880'])]);
    expect(money(b)).toEqual({ total: 5880, lines: [[100, null, 6000]] });
    const short = read([...memo(goods), ...sums(['6000'], ['120', 'Short'], ['5880'])]);
    expect(money(short)).toEqual({ total: 5880, lines: [[100, 98, 6000]] });
  });
  test('a good part of the bill without a word: the bill stays, and it is told', () => {
    const b = off('3820', undefined, '5000');
    expect(money(b)).toEqual({ total: 8820, lines: ALL });
    expect(b.ai_note).toMatch(/₹3,820 is taken off under the items and ₹5,000 is left: enter it if it was paid/); // prettier-ignore
  });
  test('what a shop says was saved', () => {
    expect(money(off('620', 'You Saved', '8200')).total).toBe(8820);
  });
});

describe('a second look at what is taken off', () => {
  test('no line is said to be short while the count of another one was not read', () => {
    // ₹135 may just as well be of the line whose count is asked.
    const list = memo([GOODS[0]!, GOODS[1]!, ['', 'Papad jar', '', '3000']]);
    const b = read([...list, ...sums(['8820'], ['135', 'Short'], ['8685'])]);
    expect(b.lines[2]!.flags).toContain('qty_unclear');
    expect(b.lines.map((l) => l.received_qty ?? null)).toEqual([null, null, null]);
    expect(b.ai_note).toMatch(/₹135 is taken off/);
  });
  test('goods that did not come and a payment below each other: not all of it is a payment', () => {
    const b = read([...memo(), ...sums(['8820'], ['90', 'Short'], ['1000', 'Paid'], ['7730'])]);
    expect(b.printed_total_paise).toBe(882000);
    expect(b.ai_note).toMatch(/of ₹90 and ₹1,000 enter what was paid as a payment, and the rest/);
  });
});

describe('the word beside the figure says what it is', () => {
  const total = (word: string, off: string, left: string, beside?: string) => {
    const b = read([...memo(), ...sums(['8820', 'Total'], [off, word], [left, beside])]);
    return [money(b).total, /enter it as a payment/i.test(b.ai_note ?? '')];
  };
  test('a cash discount, or one given online, is no payment', () => {
    for (const word of [
      'Cash disc',
      'Cash Discount',
      'Less Cash Disc 2%',
      'Online offer',
      'Advance disc',
      'Point disc',
      'Cash back',
      'Chhoot',
      'Chhut',
      'Rebate',
      'Cash rebate',
      'Online scheme',
      'C.D',
    ])
      // prettier-ignore
      expect([word, ...total(word, '88', '8732')]).toEqual([word, 8732, false]);
  });
  test('two discounts, one of them in cash', () => {
    const b = read([...memo(), ...sums(['8820'], ['90', 'Cash disc'], ['80', 'Sch'], ['8650'])]);
    expect(money(b).total).toBe(8650);
    expect(b.ai_note ?? '').not.toMatch(/payment/);
  });
  test('goods that were not received are no money that was', () => {
    for (const word of ['Not received', 'Recd short', 'Short recd', 'Received less']) {
      const b = read([...memo(), ...sums(['8820'], ['135', word], ['8685'])]);
      expect([word, money(b)]).toEqual([word, { total: 8685, lines: ONE_SHORT }]);
    }
  });
  test('"Cash" beside what is left tells how that was paid, "Bal" that the rest was', () => {
    expect(total('', '88', '8732', 'Cash')).toEqual([8732, false]);
    expect(total('Disc', '88', '8732', 'Bal')).toEqual([8732, false]);
    expect(total('Disc', '88', '8732', 'Closing bal')).toEqual([8732, false]);
    expect(total('Cash disc', '88', '8732', 'Baki')).toEqual([8732, false]);
    expect(total('', '1088', '7732', 'Closing bal')).toEqual([8820, true]);
    expect(total('', '1088', '7732', 'Bal')[0]).toBe(8820);
  });
  test('a payment is one, whatever else the word says', () => {
    for (const word of ['Cash', 'Paid', 'Recd', 'Paid cash', 'Jama', 'Online', 'Advance', 'Naqad'])
      expect([word, ...total(word, '1088', '7732')]).toEqual([word, 8820, true]);
  });
});
