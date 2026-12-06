import { describe, expect, it } from 'vitest';
import { poText, reorderSuggestions } from './reorder';

describe('reorderSuggestions (K10)', () => {
  const row = (name: string, netSold: number, onHand: number) => ({
    itemId: name,
    name,
    unit: 'pcs',
    netSold,
    onHand,
  });
  it('suggests ceil(perDay × cover) minus on hand, fastest first', () => {
    const r = reorderSuggestions([row('a', 30, 2), row('b', 60, 100), row('c', 90, 0)], 30, 7, 3);
    expect(r.map((x) => [x.name, x.suggest])).toEqual([
      ['c', 30],
      ['a', 8],
    ]);
  });
  it('ignores returns-heavy (negative) sales and negative stock safely', () => {
    expect(reorderSuggestions([row('a', -5, 0)], 30, 7, 3)).toEqual([]);
    expect(reorderSuggestions([row('a', 30, -4)], 30, 7, 0)[0].suggest).toBe(7);
  });
  it('builds PO text', () => {
    expect(poText('DSB', [{ name: 'Sugar', qty: 10, unit: 'kg' }])).toBe(
      'Order from DSB:\n1. Sugar — 10 kg',
    );
  });
});
