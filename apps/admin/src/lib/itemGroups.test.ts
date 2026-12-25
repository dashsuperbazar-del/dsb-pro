import { describe, expect, it } from 'vitest';
import type { Item } from '@dsb-pro/adapters';
import {
  aboutStock,
  countedPieces,
  countResult,
  countUnits,
  groupedState,
  groupOf,
  membersOf,
  realItems,
  withGroupStock,
} from './itemGroups';

const item = (id: string, extra: Partial<Item> = {}): Item => ({
  id,
  name: id,
  sku: null,
  unit1: 'PKT',
  unit2: 'PC',
  unit3: null,
  conv1: 12,
  conv2: null,
  tax_rate_bp: 0,
  min_stock: 0,
  image_path: null,
  ...extra,
});
const items = [
  item('biscuits', { is_group: true, group_id: null, min_stock: 10 }),
  item('marie', { group_id: 'biscuits' }),
  item('butter', { group_id: 'biscuits' }),
  item('soap'),
];
const stock = new Map([
  ['butter', 0],
  ['marie', 7],
  ['soap', 0],
]);

describe('billing groups', () => {
  it('a group has the stock of its items together, and is never one of the real items', () => {
    const all = withGroupStock(items, stock);
    expect(all.get('biscuits')).toBe(7);
    expect(all.get('soap')).toBe(0);
    expect(realItems(items).map((i) => i.id)).toEqual(['marie', 'butter', 'soap']);
    expect(membersOf(items, 'biscuits').map((i) => i.id)).toEqual(['butter', 'marie']);
    expect(groupOf(items, items[1]!)?.id).toBe('biscuits');
    expect(groupOf(items, items[3]!)).toBeUndefined();
    // An empty group shows 0, not an unknown stock.
    expect(withGroupStock([items[0]!], new Map()).get('biscuits')).toBe(0);
  });

  it('an item of a group is out only when all of them are; the group itself can be low', () => {
    const all = withGroupStock(items, stock);
    expect(groupedState(items[2]!, all)).toBeNull(); // butter: 0 by the split, marie still has 7
    expect(groupedState(items[3]!, all)).toBe('out');
    expect(groupedState(items[0]!, all)).toBe('low');
    expect(groupedState(items[2]!, withGroupStock(items, new Map()))).toBe('out');
    expect(groupedState(items[2]!, null)).toBeNull();
    expect(aboutStock(items[2]!, '3 PC')).toBe('about 3 PC');
    expect(aboutStock(items[3]!, '3 PC')).toBe('3 PC');
  });

  it("is counted in the item's own units and the group's packet", () => {
    const pack = { unit1: 'PKT', unit2: 'PC', conv1: 12 };
    const carton = item('cream', { unit1: 'CTN', conv1: 144 });
    expect(countUnits(carton, pack)).toEqual([
      { unit: 'CTN', per: 144 },
      { unit: 'PKT', per: 12 },
      { unit: 'PC', per: 1 },
    ]);
    // Its packet is the group's: asked once.
    expect(countUnits(items[1]!, pack)).toEqual([
      { unit: 'PKT', per: 12 },
      { unit: 'PC', per: 1 },
    ]);
    expect(countUnits(item('loose', { unit1: 'PC', unit2: null, conv1: null }))).toEqual([
      { unit: 'PC', per: 1 },
    ]);
    expect(
      countUnits(item('x', { unit1: 'CTN', unit2: 'BOX', unit3: 'PC', conv1: 6, conv2: 24 })),
    ).toEqual([
      { unit: 'CTN', per: 144 },
      { unit: 'BOX', per: 24 },
      { unit: 'PC', per: 1 },
    ]);
  });

  it('turns what was typed into pieces, and never reads blank as zero', () => {
    const units = countUnits(items[1]!);
    expect(countedPieces(units, ['', ''])).toBeNull();
    expect(countedPieces(units, ['1', '10'])).toBe(22);
    expect(countedPieces(units, ['', '0'])).toBe(0);
    expect(countedPieces(units, ['1', '-1'])).toBeNaN();
    expect(countedPieces(units, ['1e3', ''])).toBeNaN();
  });

  it('says what is missing or found, all items together', () => {
    // 120 pieces, 60 billed as Biscuits, 57 on the shelf.
    const rows = [
      { onHand: 10, counted: 22 },
      { onHand: 20, counted: 18 },
      { onHand: 30, counted: 17 },
    ];
    expect(countResult(rows)).toEqual({ missing: 3, found: 0 });
    expect(countResult([{ onHand: 5, counted: 8 }])).toEqual({ missing: 0, found: 3 });
    expect(countResult([])).toEqual({ missing: 0, found: 0 });
  });

  it('a count kept from a bill is not found stock when the group sold since', () => {
    // Butter counted 30 on a bill, then 8 billed as Biscuits; marie counted now.
    const rows = [
      { onHand: 26, counted: 30, soldSince: 8 },
      { onHand: 20, counted: 24 },
    ];
    expect(countResult(rows)).toEqual({ missing: 0, found: 0 });
    // More than those sales can explain is found.
    expect(countResult([{ onHand: 20, counted: 30, soldSince: 8 }])).toEqual({
      missing: 0,
      found: 2,
    });
  });
});
