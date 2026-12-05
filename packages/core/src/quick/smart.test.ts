import { describe, expect, it } from 'vitest';
import { parseSmartEntry, suggestSmartItems, type SmartItem, type SmartResult } from './smart';
import { CASES, ITEMS, REVIEW_CASES } from './smart.cases';

const mk = (list: Array<[string, number, string, number?]>): SmartItem[] =>
  list.map(([name, , unit], i) => ({ id: `i${i}`, name, unit }));
const items = mk(ITEMS);
const review = mk([
  ...ITEMS,
  ['Lays', 10, 'pc'],
  ['Lays 10', 10, 'pc'],
  ['Lays 20', 20, 'pc'],
  ['Rice bran oil', 150, 'l'],
  ['Dal moong', 130, 'kg'],
  ['Moong dal', 135, 'kg'],
  ['Good day 20/-', 20, 'pc'],
]);

function show(r: SmartResult<SmartItem>): string {
  if (r.kind === 'choose') return '?';
  if (r.kind === 'unknown') return `unknown:${r.name}`;
  if (r.kind !== 'lines') return 'x';
  return r.lines
    .map((l) =>
      [
        l.item.name,
        ...(l.amountPaise !== undefined
          ? [`₹${l.amountPaise / 100}`]
          : [l.qty, l.unit ?? l.item.unit]),
        ...(l.ratePaise !== undefined
          ? [`@${l.ratePaise / 100}${l.rateUnit ? '/' + l.rateUnit : ''}`]
          : []),
        ...(l.disc ? [l.disc.kind === 'pct' ? `-${l.disc.value}%` : `-${l.disc.paise / 100}`] : []),
      ].join('|'),
    )
    .join(';');
}

describe('smart entry bar: owner test set (DSB form)', () => {
  it(`NEVER adds a wrong line and reads ≥95% of ${CASES.length} exactly`, () => {
    const wrong: string[] = [];
    const missed: string[] = [];
    for (const [input, want] of CASES) {
      const got = show(parseSmartEntry(input, items));
      if (got === want) continue;
      if (got !== '?' && got !== 'x' && !got.startsWith('unknown:'))
        wrong.push(`${input} => ${got} (want ${want})`);
      else missed.push(`${input} => ${got} (want ${want})`);
    }
    expect(wrong).toEqual([]);
    expect((CASES.length - missed.length) / CASES.length).toBeGreaterThanOrEqual(0.95);
  });
  it('review regressions never come back', () => {
    const bad = REVIEW_CASES.map(([i, w]) => [i, show(parseSmartEntry(i, review)), w]).filter(
      ([, g, w]) => g !== w,
    );
    expect(bad).toEqual([]);
  });
  it('undo and empty', () => {
    expect(parseSmartEntry(' Undo ', items).kind).toBe('undo');
    expect(parseSmartEntry('   ', items).kind).toBe('empty');
  });
  it('suggestions: start, words, alias, typo', () => {
    expect(suggestSmartItems('kur', items).map((i) => i.name)).toEqual([
      'Kurkure 12',
      'Kurkure 14',
      'Kurkure 16',
    ]);
    expect(suggestSmartItems('chee', items)[0]?.name).toBe('Sugar');
    expect(suggestSmartItems('sugr', items)[0]?.name).toBe('Sugar');
    expect(suggestSmartItems('x', items)).toEqual([]);
  });
  it('fast with 500 four-word items and a long unknown entry', () => {
    const big: SmartItem[] = Array.from({ length: 500 }, (_, i) => ({
      id: String(i),
      name: `Brand${i % 50} product${i} pack size${i % 7}`,
      unit: 'pc',
    }));
    parseSmartEntry('warm up', big);
    const long = 'abc def ghi jkl mno pqr stu vwx yz '.repeat(7);
    const t = performance.now();
    for (let k = 0; k < 5; k++) parseSmartEntry(long + k, big);
    expect((performance.now() - t) / 5).toBeLessThan(15);
  });
});

import { stepQty } from './qtyStep';
describe('line − / +', () => {
  it('steps by unit and never reaches zero', () => {
    expect(stepQty('1', 'pc', 1)).toBe('2');
    expect(stepQty('1', 'pc', -1)).toBeNull();
    expect(stepQty('0.5', 'kg', 1)).toBe('1');
    expect(stepQty('1.5', 'kg', 1)).toBe('2');
    expect(stepQty('2', 'kg', 1)).toBe('3');
    expect(stepQty('2', 'kg', -1)).toBe('1.5');
    expect(stepQty('3', 'kg', -1)).toBe('2');
    expect(stepQty('0.333', 'kg', -1)).toBeNull();
    expect(stepQty('0.333', 'kg', 1)).toBe('0.833');
    expect(stepQty('500', 'g', -1)).toBe('450');
    expect(stepQty('50', 'g', -1)).toBeNull();
    expect(stepQty('17', 'dz', -1)).toBe('16');
  });
});

describe('review 2 regressions (Q13)', () => {
  it('a second discount or a/0 is refused, never lost or misread', () => {
    for (const t of ['sugar 2kg -5% -5%', 'sugar 2kg -10 -5%', 'sugar 1/0'])
      expect([t, parseSmartEntry(t, items).kind]).toEqual([t, 'error']);
  });
  it('rupees with more than 2 decimals are floored to paise', () => {
    const r = parseSmartEntry('sugar 44.995rs', items);
    expect(r.kind === 'lines' && r.lines[0]?.amountPaise).toBe(4499);
  });
});
