import { describe, expect, it } from 'vitest';
import { bigSize, packBreakdown, packText } from './packSizes';

const item = { unit2: 'pcs', unit3: null, conv1: 24, conv2: null };
describe('U7 pack sizes', () => {
  it('splits remaining stock by the pack size of the newest bills', () => {
    const g = packBreakdown(item, 42, [
      { baseQty: 24, conv1: 24 },
      { baseQty: 36, conv1: 18 },
    ]);
    expect(g).toEqual([
      { size: 24, packs: 1, loose: 0 },
      { size: 18, packs: 1, loose: 0 },
    ]);
    expect(packText(g, 'box', 'pcs')).toBe('1 box of 24 + 1 box of 18');
  });
  it('is empty when only one size is left', () => {
    expect(
      packBreakdown(item, 20, [
        { baseQty: 24, conv1: 24 },
        { baseQty: 36, conv1: 18 },
      ]),
    ).toEqual([]);
  });
  it('loose pieces are listed', () => {
    const g = packBreakdown(item, 45, [
      { baseQty: 24, conv1: 24 },
      { baseQty: 36, conv1: 18 },
    ]);
    expect(packText(g, 'box', 'pcs')).toBe('1 box of 24 + 1 box of 18 + 3 pcs');
  });
  it('three-level size multiplies', () => {
    expect(bigSize({ unit2: 'pack', unit3: 'pcs' }, { conv1: 6, conv2: 10 })).toBe(60);
    expect(bigSize({ unit2: null }, { conv1: 6 })).toBeNull();
  });
});
