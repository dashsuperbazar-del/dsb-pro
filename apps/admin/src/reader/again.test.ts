import { describe, expect, test } from 'vitest';
import { fakePage, type Put } from './fakePage';
import type { Known } from './names';
import { readBill, type About } from './readBill';

// The same goods bought again. A supplier prints his own names, the owner says once which item each one is, and from then
// on it is known. A review found that the reader asked again for every name with a "24X10" at its end. All made up.
const about: About = {
  today: '2026-12-28',
  shopName: 'My Shop',
  parties: [],
  supplierId: null,
  supplierName: null,
  note: null,
};
const q = { size: 22, sure: 0.96 };
type Line = [print: string, item: string, rupees: number, unit?: string];
const page = (lines: Line[], count: number) => {
  const put: Put[] = [
    ['ZUTRA TRADERS', 300, 30, q],
    ['Invoice No 77', 60, 60, q],
    ['Date 27/12/2026', 650, 60, q],
    ['Sl', 30, 100, q],
    ['Particulars', 90, 100, q],
    ['Qty', 540, 100, q],
    ['Rate', 720, 100, q],
    ['Amount', 860, 100, q],
  ];
  let sum = 0;
  lines.forEach(([name, , rupees, unit = 'Pcs'], i) => {
    const [y, n] = [145 + i * 36, count + i];
    sum += n * rupees;
    put.push([String(i + 1), 30, y, q], [name, 90, y, q], [`${n} ${unit}`.trim(), 540, y, q]);
    put.push([rupees.toFixed(2), 720, y, q], [(n * rupees).toFixed(2), 860, y, q]);
  });
  const y = 155 + lines.length * 36;
  put.push(['Total', 600, y, q], [sum.toFixed(2), 860, y, q]);
  return fakePage(put, 1000, 1400);
};
/** Buys them, tells what each one is, and buys them once more: item and flags of the second bill. */
function twice(lines: Line[], more: string[] = [], unit = 'Pc') {
  const names = [...new Set([...lines.map((l) => l[1]), ...more])];
  const items: Known['items'] = names.map((n) => ({
    id: n,
    name: n,
    units: [{ level: 1, name: unit }],
  }));
  const first = readBill([page(lines, 12)], about, { items, bought: [], written: [] })!;
  const known: Known = {
    items,
    bought: lines.map(([, itemId, rupees]) => ({ itemId, partyId: null, level: 1, paise: rupees * 100 })), // prettier-ignore
    written: lines.map(([, itemId], i) => ({ partyId: null, text: first.lines[i]!.source_text, itemId, level: 1 })), // prettier-ignore
  };
  return readBill([page(lines, 20)], about, known)!.lines.map((l) => [l.item_id, l.flags.join()]);
}
const right = (lines: Line[]) => lines.map((l) => [l[1], '']);

describe('a printed name that was told once', () => {
  const tea: Line = ['SONAL TEA GOLD', 'Chai patti', 45];
  test('with what a carton holds at its end', () => {
    for (const end of [
      '24X10',
      '1X12',
      '(1X12)',
      '1X144',
      '12X200ML',
      '100G*4',
      '10/- 1X24',
      'RS 10',
      'MRP 10',
    ])
      for (const unit of ['Pcs', '']) {
        const lines: Line[] = [[`PRITAM NOODLES ${end}`, 'Nudal lal', 60, unit], tea];
        expect([end, unit, twice(lines)]).toEqual([end, unit, right(lines)]);
      }
  });
  test('with a price point that is just as many as were bought', () => {
    for (const end of ['RS 20', 'MRP 20', '20/-']) {
      const lines: Line[] = [[`PRITAM NOODLES ${end}`, 'Nudal lal', 60], tea];
      expect([end, twice(lines)]).toEqual([end, right(lines)]);
    }
  });
  test('beside the same name without it, at the same price', () => {
    const lines: Line[] = [['MEERUT BATH SOAP', 'Nahane ka', 24], ['MEERUT BATH SOAP 24X10', 'Kapde ka', 24], tea]; // prettier-ignore
    expect(twice(lines)).toEqual(right(lines));
    const sized: Line[] = [['MEERUT BATH SOAP 100G', 'Nahane ka', 24], ['MEERUT BATH SOAP 100G*4', 'Kapde ka', 90], tea]; // prettier-ignore
    expect(twice(sized)).toEqual(right(sized));
  });
  test('of an item with a figure in its name, and there is one without', () => {
    const lines: Line[] = [['SONAL MIXTURE', 'Kamdhu namkin 20', 17, 'Pkt'], tea];
    expect(twice(lines, ['Kamdhu namkin'], 'Pkt')).toEqual(right(lines));
  });
  test('a name that ends in a word that is a unit too', () => {
    const lines: Line[] = [['SONAL OIL TIN', 'Tel dabba', 90, ''], ['SONAL OIL', 'Tel khula', 90, ''], tea]; // prettier-ignore
    expect(twice(lines)).toEqual(right(lines));
  });
});

test('an item under its other name, with a figure that only its own name has', () => {
  const known: Known = {
    items: [
      { id: 'a', name: 'Jeera jumbo', units: [{ level: 1, name: 'Pc' }] },
      {
        id: 'b',
        name: 'Jeera jumbo 1',
        also: ['Gilas big desi'],
        units: [{ level: 1, name: 'Pc' }],
      },
    ],
    bought: [{ itemId: 'b', partyId: null, level: 1, paise: 75600 }],
    written: [],
  };
  const by = { sure: 0.82 };
  const b = readBill([fakePage([['Date 27/12/26', 600, 60], ['Hing dabba 4x90', 80, 300, by], ['360', 800, 300, by], ['Gilas big desi - 5', 80, 380, by], ['3780', 800, 380, by], ['4140', 800, 460, by]])], about, known)!; // prettier-ignore
  expect([b.lines[1]!.item_id, b.lines[1]!.qty]).toEqual(['b', 5]);
  expect(b.lines[1]!.flags).not.toContain('name_unclear');
});

test('a new item gets the unit that its short form stands for', () => {
  const none: Known = { items: [], bought: [], written: [] };
  for (const [unit, name] of [['Pes', 'Pc'], ['Pck', 'Pkt'], ['Kilo', 'Kg']] as const) // prettier-ignore
    expect(readBill([page([['SONAL SOAP', '', 24, unit], ['SONAL TEA', '', 45]], 12)], about, none)!.lines[0]!.proposed_item).toMatchObject({ unit1: name }); // prettier-ignore
});
test('taught as "10/-", but there is a "10" that costs just this', () => {
  const units = [{ level: 1 as const, name: 'Pc' }];
  const buy = (paid: number, plain: number, taught: number) => {
    const known: Known = {
      items: ['Suraj dal 10', 'Suraj dal 10/-', 'Chai patti'].map((n) => ({
        id: n,
        name: n,
        units,
      })),
      bought: [['Suraj dal 10', plain] as const, ['Suraj dal 10/-', taught] as const].map(([itemId, r]) => ({ itemId, partyId: null, level: 1, paise: r * 100 })), // prettier-ignore
      written: [{ partyId: null, text: 'SURAJ DAL 10/- Pcs', itemId: 'Suraj dal 10/-', level: 1 }],
    };
    const l = readBill([page([['SURAJ DAL 10', '', paid], ['CHAI PATTI', '', 45]], 24)], about, known)!.lines[0]!; // prettier-ignore
    return [l.item_id, l.flags.join()];
  };
  expect(buy(34, 34, 52)).toEqual(['Suraj dal 10', 'check']);
  expect(buy(52, 34, 52)).toEqual(['Suraj dal 10/-', 'check']);
  // At nearly its price what was taught stands.
  expect(buy(50, 50, 54)).toEqual(['Suraj dal 10/-', 'check']);
});
