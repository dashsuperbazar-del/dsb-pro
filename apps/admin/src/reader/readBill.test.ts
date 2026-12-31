import { expect, test } from 'vitest';
import { fakePage, type Put } from './fakePage';
import type { Known } from './names';
import { readBill, type About } from './readBill';

// 0113 (owner, 26 Dec: "make it read the same way you read"). Made-up bills; no photo of a real one is in this repository.
const about: About = {
  today: '2026-12-27',
  shopName: 'My Shop',
  parties: [
    { id: 'ram', name: 'Ram Traders', gstin: '21ABCDE1234F1Z5' },
    { id: 'lal', name: 'Lal Brothers', gstin: null },
  ],
  supplierId: null,
  supplierName: null,
  note: null,
};
const units = (...n: string[]) => n.map((name, i) => ({ level: (i + 1) as 1 | 2 | 3, name }));
const known: Known = {
  items: [
    { id: 'wheel', name: 'Wheel Active 400g', units: units('ctn', 'pkt') },
    { id: 'wheel1', name: 'Wheel Active 1kg', units: units('ctn', 'pkt') },
    { id: 'vim', name: 'Vim Bar 10/-', units: units('ctn', 'pc') },
    { id: 'salt', name: 'Tata Salt 1kg', units: units('bag', 'pkt') },
  ],
  bought: [
    { itemId: 'wheel', partyId: 'lal', level: 1, paise: 128000 },
    { itemId: 'wheel1', partyId: 'lal', level: 1, paise: 178000 },
    { itemId: 'vim', partyId: 'lal', level: 1, paise: 188000 },
  ],
  written: [{ partyId: 'lal', text: 'WA 400g', itemId: 'wheel', level: 1 }],
};
const nothing: Known = { items: [], bought: [], written: [] };
const hand = (...rows: [name: string, amount: string, or?: Record<number, string>][]): Put[] =>
  rows.flatMap(([name, amount, or], i): Put[] => [
    [name, 80, 300 + i * 70],
    [amount, 700, 300 + i * 70, or ? { sure: 0.6, or } : {}],
  ]);
const total = (amount: string, n: number): Put => [amount, 700, 330 + n * 70];

test('a handwritten bill: what was bought before is filled in, the rest is asked with its cut-out', () => {
  const bill = readBill(
    [
      fakePage([
        ['Lal Brothers', 300, 80, { size: 50 }],
        ['27/12/26', 700, 180],
        ...hand(['WA 400g x5', '6400'], ['Zorro 7 x2', '900']),
        total('7300', 2),
      ]),
    ],
    about,
    known,
  )!;
  expect(bill).toMatchObject({
    supplier_id: 'lal',
    bill_date: '2026-12-27',
    printed_total_paise: 730000,
  });
  const [wheel, unknown] = bill.lines;
  expect(wheel).toMatchObject({
    item_id: 'wheel',
    unit_level: 1,
    qty: 5,
    // The rate is not written: New Bill works it out from the amount.
    unit_price_paise: 0,
    printed_line_total_paise: 640000,
  });
  expect(wheel!.flags).not.toContain('name_unclear');
  expect(unknown!.item_id).toBeUndefined();
  expect(unknown).toMatchObject({
    printed_line_total_paise: 90000,
    flags: expect.arrayContaining(['name_unclear']),
  });
  // The cut-out holds its own line and not the one above.
  const { top, bottom, left, right, page } = unknown!.strip;
  expect(page).toBe(1);
  expect(top).toBeGreaterThan((300 / 1400) * 100);
  expect(top).toBeLessThan((370 / 1400) * 100);
  expect(bottom).toBeGreaterThan((370 / 1400) * 100);
  expect(left).toBeLessThan(10);
  expect(right).toBeGreaterThan(70);
});

test('a doubtful figure is settled by the total, never by a guess', () => {
  // Read as 1400, may be 7400: only with 7400 does the bill add up.
  const page = (sum: string) =>
    fakePage([...hand(['Soap', '1400', { 0: '7' }], ['Tea', '600']), total(sum, 2)]);
  expect(readBill([page('8000')], about, nothing)!.lines[0]!.printed_line_total_paise).toBe(740000);
  expect(readBill([page('2000')], about, nothing)!.lines[0]!.printed_line_total_paise).toBe(140000);
});

test('the same writing at quite another price is not that item', () => {
  const bill = readBill(
    [
      fakePage([
        ['Lal Brothers', 300, 80, { size: 50 }],
        ...hand(['WA 400g x1', '90']),
        total('90', 1),
      ]),
    ],
    about,
    known,
  )!;
  expect(bill.lines[0]!.flags).toContain('name_unclear');
});

test('the supplier the owner picked, and names given for every line, count over the paper', () => {
  const bill = readBill(
    [
      fakePage([
        ['Lal Brothers', 300, 80, { size: 50 }],
        ...hand(['~~~ x2', '3760'], ['...', '500']),
        total('4260', 2),
      ]),
    ],
    { ...about, supplierId: 'ram', note: 'vim bar 10, tata salt 1kg' },
    known,
  )!;
  expect(bill.supplier_id).toBe('ram');
  expect(bill.lines.map((l) => l.item_id)).toEqual(['vim', 'salt']);
});

test('nothing that looks like a bill gives nothing', () => {
  expect(readBill([fakePage([])], about, known)).toBeNull();
  expect(readBill([fakePage([['Happy Diwali', 300, 300]])], about, known)).toBeNull();
});

test('a printed bill: supplier by its GST number, and every line checks itself', () => {
  const col = [60, 480, 600, 760];
  const line = (y: number, ...cells: string[]): Put[] =>
    cells.map((c, i) => [c, col[i]!, y, { size: 22 }]);
  const bill = readBill(
    [
      fakePage([
        ['GSTIN 21ABCDE1234F1Z5', 60, 60, { size: 24 }],
        ['Invoice No RT/778', 60, 110, { size: 24 }],
        ['Date 26-12-2026', 600, 110, { size: 24 }],
        ...line(200, 'Description', 'Qty', 'Rate', 'Amount'),
        ...line(250, 'TATA SALT 1KG', '4', '520.00', '2080.00'),
        ...line(290, 'GLOW SOAP 75G', '12', '30.50', '366.00'),
        ...line(360, 'Grand Total', '', '', '2446.00').filter(([t]) => t),
      ]),
    ],
    about,
    known,
  )!;
  expect(bill).toMatchObject({
    supplier_id: 'ram',
    bill_date: '2026-12-26',
    printed_total_paise: 244600,
  });
  expect(bill.lines[0]).toMatchObject({ item_id: 'salt', qty: 4, unit_price_paise: 52000 });
  // A clear name the shop does not have is a new item, not a question about handwriting.
  expect(bill.lines[1]).toMatchObject({
    proposed_item_name: expect.stringMatching(/glow soap/i),
    qty: 12,
    unit_price_paise: 3050,
  });
  expect(bill.lines[1]!.item_id).toBeUndefined();
});

test('"SOAP (LUX)" printed once makes no Lux of a "SOAP"', () => {
  const col = [60, 480, 600, 760];
  const line = (y: number, ...cells: string[]): Put[] => cells.map((c, i) => [c, col[i]!, y, { size: 22 }]); // prettier-ignore
  const read = (name: string) =>
    readBill(
      [fakePage([['GSTIN 21ABCDE1234F1Z5', 60, 60, { size: 24 }], ...line(200, 'Description', 'Qty', 'Rate', 'Amount'), ...line(250, 'TATA SALT 1KG', '4', '520.00', '2080.00'), ...line(290, name, '12', '30.00', '360.00')])], // prettier-ignore
      about,
      {
        items: [...known.items, { id: 'lux', name: 'Lux', units: [{ level: 1, name: 'Pcs' }] }],
        bought: [...known.bought, { itemId: 'lux', partyId: 'ram', level: 1, paise: 3000 }],
        written: [{ partyId: 'ram', text: 'SOAP (LUX)', itemId: 'lux', level: 1 }],
      },
    )!.lines[1]!;
  expect(read('SOAP (LUX)').item_id).toBe('lux');
  expect(read('SOAP').item_id).toBeUndefined();
});
