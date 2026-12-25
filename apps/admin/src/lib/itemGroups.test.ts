import { describe, expect, it } from 'vitest';
import type { Item } from '@dsb-pro/adapters';
import {
  countedWith,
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
    // One that left and was not counted since may hold what the group still sells.
    const left = item('cream', { group_id: null, left_group_id: 'biscuits' });
    expect(
      withGroupStock([...items, left], new Map([...stock, ['cream', 5]])).get('biscuits'),
    ).toBe(12);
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

  const row = (onHand: number, counted: number, extra: object = {}) => ({
    onHand,
    counted,
    reserved: 0,
    groupSold: 0,
    ...extra,
  });
  it('says what is missing or found, all items together', () => {
    // 120 pieces, 60 billed as Biscuits, 57 on the shelf.
    expect(countResult([row(10, 22), row(20, 18), row(30, 17)])).toEqual({ missing: 3, found: 0 });
    expect(countResult([row(5, 8)])).toEqual({ missing: 0, found: 3 });
    expect(countResult([])).toEqual({ missing: 0, found: 0 });
  });

  it('a count kept from a bill never makes stock; one made now does', () => {
    // Butter counted 30 on a bill, then 8 billed as Biscuits; marie counted now.
    expect(countResult([row(26, 30, { soldSince: 8 }), row(20, 24)])).toEqual({
      missing: 0,
      found: 0,
    });
    // More than those sales can explain: the bill was typed late, or wrong. Still no stock.
    expect(countResult([row(20, 30, { soldSince: 8 })])).toEqual({ missing: 0, found: 0 });
    // What marie has too many now is found, once butter has given all its bills can explain.
    expect(countResult([row(20, 20, { soldSince: 0 }), row(20, 24)])).toEqual({
      missing: 0,
      found: 4,
    });
    // The pieces kept for online orders are there: they were not sold.
    expect(countResult([row(6, 10, { soldSince: 8, reserved: 8 }), row(20, 20)])).toEqual({
      missing: 0,
      found: 2,
    });
  });

  it('an item that left its group is counted with it, and not out while that has stock', () => {
    expect(countedWith({ group_id: 'g', left_group_id: null })).toBe('g');
    expect(countedWith({ group_id: null, left_group_id: 'g' })).toBe('g');
    expect(countedWith({})).toBeNull();
    const left = { id: 'x', name: 'X', group_id: null, left_group_id: 'g' };
    expect(aboutStock(left, '0 PC')).toBe('about 0 PC');
    expect(groupedState(left, new Map([['g', 9]]))).toBeNull();
    expect(groupedState({ id: 'x', name: 'X' }, new Map([['g', 9]]))).toBe('out');
  });
});
