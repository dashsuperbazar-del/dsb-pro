import { describe, expect, test } from 'vitest';
import { fakePage, type Put } from './fakePage';
import type { Known } from './names';
import { packFrom } from './packs';
import { readBill, type About } from './readBill';

// Owner, 28 Dec: a voucher printed without headings, "20- 0 pkt" with the rate per kg. It is 20 packs of 50 kg, never
// 1,000 kg and never "quantity not clear". Names and figures are made up.
const about: About = {
  today: '2026-12-28',
  shopName: 'My Shop',
  parties: [{ id: 'ram', name: 'Ram Traders', gstin: null }],
  supplierId: 'ram',
  supplierName: null,
  note: null,
};
const units = (...n: string[]) => n.map((name, i) => ({ level: (i + 1) as 1 | 2 | 3, name }));
const none: Known = { items: [], bought: [], written: [] };
const X = [120, 330, 430, 560];
type Line = [name: string, count: string, rate: string, amount: string];
const S = { size: 22 };
const goods = (list: Line[], y: number): Put[] =>
  list.flatMap((l, i) => l.map((c, k): Put => [c, X[k]!, y + i * 34, S]));
/** One voucher of a ledger: its head, the goods, and what it comes to. */
const voucher = (no: string, day: string, list: Line[], total: string, y = 60): Put[] => [
  [`${day} To Sales A/c`, 20, y, S],
  ['Sales', 500, y, S],
  [`${no} ${total}`, 640, y, S],
  ...goods(list, y + 34),
  [`New Ref ${no}`, 90, y + 34 * (list.length + 1), S],
  [`${total} Dr`, 330, y + 34 * (list.length + 1), S],
];
const read = (puts: Put[], known: Known = none) => readBill([fakePage(puts)], about, known)!;
const LIST: Line[] = [
  ['CHINI 50KG', '20- 0 pkt', '55.80/Kg', '55,800.00'],
  ['Lal Masur', '3- 0 pkt', '109.00/Kg', '9,810.00'],
  ['Badi Mini', '5-0 pkt', '480.00/pkt', '2,400.00'],
];
const TOTAL = '68,010.00';

describe('a list without headings, "20- 0 pkt" at a rate per kg', () => {
  test('packs, with what one of them holds; the number, the date and the total', () => {
    const bill = read(voucher('3610', '27-Dec-26', LIST, TOTAL));
    expect(bill.lines.map((l) => [l.proposed_item_name, l.qty, l.unit_price_paise])).toEqual([
      ['CHINI 50KG', 20, 279000],
      ['Lal Masur', 3, 327000],
      ['Badi Mini', 5, 48000],
    ]);
    expect(bill.lines.map((l) => l.proposed_item)).toEqual([
      { unit1: 'Pkt', unit2: 'Kg', conv1: 50 },
      { unit1: 'Pkt', unit2: 'Kg', conv1: 30 },
      { unit1: 'Pkt' },
    ]);
    expect(bill.lines.every((l) => l.unit_level === 1 && !l.flags.length)).toBe(true);
    expect(bill).toMatchObject({
      bill_no: '3610',
      bill_date: '2026-12-27',
      printed_total_paise: 6801000,
    });
    expect(bill.ai_note).toBe('');
  });
  test('a new name that was not read quite surely has its piece of the photo beside it', () => {
    const [head, , , ...rest] = voucher('3610', '27-Dec-26', LIST, TOTAL);
    const puts = [
      head!,
      ['Sales', 500, 60, S] as Put,
      [`3610 ${TOTAL}`, 640, 60, S] as Put,
      ...rest,
    ];
    const doubt = puts.map((p): Put => (p[0] === 'Lal Masur' ? [p[0], p[1], p[2], { size: 22, sure: 0.95 }] : p)); // prettier-ignore
    expect(read(doubt).lines.map((l) => l.flags)).toEqual([[], ['check'], []]);
  });
  test('an item kept in bags and kg gets bags and the size; one kept in kg only gets kg', () => {
    const known: Known = {
      items: [
        { id: 'chini', name: 'Chini 50kg', units: units('Bag', 'Kg') },
        { id: 'masur', name: 'Lal Masur', units: units('Kg') },
        { id: 'badi', name: 'Badi Mini', units: units('Pkt') },
      ],
      bought: [
        { itemId: 'chini', partyId: 'ram', level: 1, paise: 278000 },
        { itemId: 'masur', partyId: 'ram', level: 1, paise: 10800 },
      ],
      written: [],
    };
    const [chini, masur, badi] = read(voucher('3610', '27-Dec-26', LIST, TOTAL), known).lines;
    expect(chini).toMatchObject({ item_id: 'chini', unit_level: 1, qty: 20 });
    expect(chini!.unit_price_paise).toBe(279000);
    expect(chini!.proposed_item).toEqual({ holds: 50, holds_unit: 'Kg' });
    expect(masur).toMatchObject({ item_id: 'masur', unit_level: 1, qty: 90 });
    expect(masur!.unit_price_paise).toBe(10900);
    expect(badi).toMatchObject({ item_id: 'badi', unit_level: 1, qty: 5, unit_price_paise: 48000 });
    expect([chini, masur, badi].flatMap((l) => l!.flags)).not.toContain('unit_unclear');
  });
  test('the cost per kg of the last bill finds the item too', () => {
    const known: Known = {
      items: [
        { id: 'a', name: 'Chini Sugar', units: units('Bag', 'Kg') },
        { id: 'b', name: 'Chini Sagar', units: units('Bag', 'Kg') },
      ],
      bought: [
        { itemId: 'a', partyId: 'ram', level: 2, paise: 5550 },
        { itemId: 'b', partyId: 'ram', level: 2, paise: 9000 },
      ],
      written: [],
    };
    const [l] = read(voucher('7', '27-Dec-26', [LIST[0]!], '55,800.00'), known).lines;
    expect(l!.item_id).toBe('a');
  });
  test('a pack that holds something else than its name says is compared with the photo', () => {
    const bill = read(
      voucher(
        '8',
        '27-Dec-26',
        [['Atta Gold 5kg', '4- 0 pkt', '40.00/Kg', '4,000.00']],
        '4,000.00',
      ),
    );
    expect(bill.lines[0]).toMatchObject({ qty: 4, unit_price_paise: 100000, flags: ['check'] });
    expect(bill.lines[0]!.proposed_item).toMatchObject({ conv1: 25 });
    expect(bill.ai_note).toMatch(/Atta Gold 5kg: 4 pkt is 100 kg, 25 kg each/);
  });
  test('a loose part is never dropped: 2 packs and 10 kg', () => {
    // 2 × 30 + 10 = 70 kg at 80
    const bill = read(
      voucher('9', '27-Dec-26', [['Chana Desi', '2- 10 pkt', '80.00/Kg', '5,600.00']], '5,600.00'),
    );
    const l = bill.lines[0]!;
    expect(l).toMatchObject({ qty: 70, unit_level: 2, unit_price_paise: 8000 });
    expect(l.proposed_item).toEqual({ unit1: 'Pkt', unit2: 'Kg', conv1: 30 });
    expect(l.flags).toContain('check');
  });
  test('a weight that no pack has is asked for, not made up', () => {
    const l = read(
      voucher('9', '27-Dec-26', [['Chana Desi', '2- 0 pkt', '8.00/Kg', '5,600.00']], '5,600.00'),
    ).lines[0]!;
    expect(l.flags).toContain('qty_unclear');
    expect(l.printed_line_total_paise).toBe(560000);
  });
  test('two vouchers on one photo: one bill, and the owner is told', () => {
    const second: Line[] = [['Besan', '2- 0 pkt', '70.00/Kg', '4,200.00']];
    const bill = read([
      ...voucher('3610', '27-Dec-26', LIST, TOTAL),
      ...voucher('3644', '28-Dec-26', second, '4,200.00', 300),
    ]);
    expect(bill.lines).toHaveLength(3);
    expect(bill).toMatchObject({ bill_no: '3610', bill_date: '2026-12-27' });
    expect(bill.printed_total_paise).toBe(6801000);
    expect(bill.ai_note).toMatch(/more than one bill.*3610.*3644/);
  });
  test('the head of the next voucher, cut off at the edge, is no line', () => {
    const bill = read([
      ...voucher('3610', '27-Dec-26', LIST, TOTAL),
      ['28-Dec-26 To Sales A/c', 20, 300, S],
      ['3644 71,805.00', 640, 300, S],
    ]);
    expect(bill.lines).toHaveLength(3);
    expect(bill.bill_date).toBe('2026-12-27');
  });
  test('a line whose rate was not read is still a line, with its amount', () => {
    const bill = read(
      voucher('5', '27-Dec-26', [LIST[0]!, ['Lal Masur', '', '', '9,810.00'], LIST[2]!], TOTAL),
    );
    expect(bill.lines).toHaveLength(3);
    expect(bill.lines[1]).toMatchObject({ printed_line_total_paise: 981000 });
    expect(bill.lines[1]!.flags).toContain('qty_unclear');
  });
  test('the same writing on the next bill is the item it became', () => {
    const known: Known = {
      items: [{ id: 'x', name: 'Sugar Bora', units: units('Bag', 'Kg') }],
      bought: [{ itemId: 'x', partyId: 'ram', level: 1, paise: 279000 }],
      written: [{ partyId: 'ram', text: 'CHINI 50KG 10-0 pkt 55.50/Kg', itemId: 'x', level: 1 }],
    };
    const [l] = read(voucher('7', '27-Dec-26', [LIST[0]!], '55,800.00'), known).lines;
    expect(l).toMatchObject({ item_id: 'x', qty: 20, unit_level: 1 });
  });
});

describe('a table with headings that counts in packs and prices per kg', () => {
  test('10-0 pkt at 55.50 per Kg is 10 packs of 50 kg', () => {
    const at = [60, 380, 520, 640, 760];
    const row = (y: number, ...c: string[]): Put[] => c.map((t, i): Put => [t, at[i]!, y, S]);
    const bill = read([
      ...row(200, 'Description', 'Quantity', 'Rate', 'per', 'Amount'),
      ...row(250, 'CHINI 50KG', '10-0 pkt', '55.50', 'Kg', '27,750.00'),
      ...row(295, 'Badi Mini', '5-0 pkt', '480.00', 'pkt', '2,400.00'),
      ['Total', 60, 400, S],
      ['30,150.00', 760, 400, S],
    ]);
    expect(bill.lines[0]).toMatchObject({ qty: 10, unit_level: 1, unit_price_paise: 277500 });
    expect(bill.lines[0]!.proposed_item).toEqual({ unit1: 'Pkt', unit2: 'Kg', conv1: 50 });
    expect(bill.lines[1]).toMatchObject({ qty: 5, unit_price_paise: 48000 });
  });
});

// The fresh review of 28 Dec: each of these went in wrong, most of them without a word.
describe('what a second look found', () => {
  const G = ['27-Dec-26 To Sales A/c', 20, 60, S] as Put;
  const one = (l: Line, end: Put[] = []) => read([G, ...goods([l], 94), ...end]).lines[0]!;
  const ref = (total: string, y = 128): Put[] => [
    ['New Ref 9', 90, y, S],
    [`${total} Dr`, 330, y, S],
  ];
  test('one rate with its unit does not make a voucher of an ordinary bill', () => {
    const row = (y: number, ...c: string[]) =>
      c.map((t, k): Put => [t, [60, 420, 560, 760][k]!, y]);
    const bill = read([
      ...row(60, 'Item', 'Qty', 'Rate', 'Amount'),
      ...row(110, 'Lays Chips', '20', '55.00/pkt', '1100.00'),
      ...row(160, 'Glow Soap', '12', '30.50', '366.00'),
      ...row(210, 'Zing Bar', '9', '29.00', '261.00'),
      ...row(270, 'Total', '', '', '1727.00').filter((c) => c[0]),
    ]);
    expect(bill.lines).toHaveLength(3);
    expect(bill.printed_total_paise).toBe(172700);
  });
  test('a count or a rate that was not read surely is compared with the photo', () => {
    const dim = (cell: number, sure: number) =>
      read([
        G,
        ...goods([LIST[1]!], 94).map((c, k): Put => (k === cell ? [c[0], c[1], c[2], { size: 22, sure }] : c)),
        ...ref('9,810.00'),
      ]).lines[0]!; // prettier-ignore
    expect(dim(1, 0.6).flags).toContain('check');
    expect(dim(2, 0.6).flags).toContain('check');
    expect(dim(1, 0.97).flags).toEqual([]);
  });
  test('"3- 0" read as "30": the only count without its dash is compared with the photo', () => {
    const list: Line[] = [LIST[0]!, ['Lal Masur', '30 pkt', '109.00/Kg', '9,810.00'], LIST[2]!];
    expect(read(voucher('3', '27-Dec-26', list, TOTAL)).lines.map((l) => l.flags)).toEqual([
      [],
      ['check'],
      [],
    ]);
  });
  test('goods given back are no purchase: no draft, and never chosen over the bill beside it', () => {
    const back = (y: number): Put[] => [
      ['27-Dec-26 By Credit Note A/c', 20, y, S],
      ...goods([LIST[1]!, LIST[2]!], y + 34),
      ['Agst Ref CN-12', 90, y + 102, S],
      ['12,210.00 Cr', 330, y + 102, S],
    ];
    expect(read(back(60))).toBeNull();
    const both = read([...voucher('7', '27-Dec-26', [LIST[0]!], '55,800.00'), ...back(200)]);
    expect(both.bill_no).toBe('7');
    expect(both.lines).toHaveLength(1);
  });
  test('goods that were weighed keep their weight', () => {
    // 1,999 kg, not 40 × 50
    const l = one(['Gehu', '40- 0 pkt', '30.00/Kg', '59,970.00'], ref('59,970.00'));
    expect(Number(l.proposed_item!.conv1) * l.qty).toBeCloseTo(1999, 1);
    expect(l.flags).toContain('check');
    const known: Known = { items: [{ id: 'g', name: 'Gehu', units: units('Kg') }], bought: [{ itemId: 'g', partyId: 'ram', level: 1, paise: 3000 }], written: [] }; // prettier-ignore
    const k = read(
      [G, ...goods([['Gehu', '20- 0 pkt', '30.00/Kg', '30,030.00']], 94), ...ref('30,030.00')],
      known,
    );
    expect(k.lines[0]).toMatchObject({ item_id: 'g', qty: 1001 });
  });
  test('a count without its unit: 90 at a rate per kg for 90 kg is 90 kg', () => {
    const l = one(['Lal Masur', '90', '109.00/Kg', '9,810.00'], ref('9,810.00'));
    expect(l).toMatchObject({ qty: 90, unit_price_paise: 10900 });
    expect(l.proposed_item).toMatchObject({ unit1: 'Kg' });
    // 3 of what? Thirty kg in each.
    expect(one(['Lal Masur', '3', '109.00/Kg', '9,810.00'], ref('9,810.00')).flags).toContain(
      'check',
    );
  });
  test('"90.500 Kg" is a quantity', () => {
    const l = one(['Lal Masur', '90.500 Kg', '100.00/Kg', '9,050.00'], ref('9,050.00'));
    expect(l).toMatchObject({
      proposed_item_name: 'Lal Masur',
      qty: 90.5,
      unit_price_paise: 10000,
    });
    expect(l.flags).toEqual([]);
  });
  test('goods above the first or below the last line that could be read are named', () => {
    const puts = voucher('3610', '27-Dec-26', LIST, TOTAL);
    const torn = puts.filter((p) => !(p[2] === 94 && p[1] > 500)); // the amount of the first line
    expect(read(torn).ai_note).toMatch(/May be items too: .*CHINI/);
    const cut = [...goods(LIST, 94).filter((p) => !(p[2] === 162 && p[1] > 500)), G];
    expect(read(cut).ai_note).toMatch(/May be items too: .*Badi Mini/);
  });
});

test('no weight is ever rounded to whole packs', () => {
  const wrong: string[] = [];
  for (let count = 1; count <= 40; count++)
    for (const size of [5, 10, 25, 26, 30, 50])
      for (const off of [-3, -1, 0, 1, 2, 5])
        for (const rate of [1500, 3000, 5580, 13760]) {
          const all = count * size + off;
          const pack = packFrom({ count, loose: 0, unit: 'pkt' }, 'kg', rate, all * rate);
          if (pack && Math.abs(pack.all - all) > 0.01)
            wrong.push(`${count} x ${size} ${off}: ${pack.all}`);
        }
  expect(wrong).toEqual([]);
});
