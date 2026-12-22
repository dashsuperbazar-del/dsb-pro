import { expect, test } from 'vitest';
import {
  isLow,
  lastCosts,
  newestPurchase,
  searchItems,
  smallUnit,
  stockLines,
  unitsText,
} from './itemView';

const item = (o: Record<string, unknown> = {}) =>
  ({
    id: 'i',
    name: 'Aashirvaad Atta 10kg',
    sku: 'ATTA10',
    unit1: 'Bag',
    unit2: 'Pkt',
    unit3: null,
    conv1: 5,
    conv2: null,
    tax_rate_bp: 500,
    min_stock: 10,
    ...o,
  }) as never;

test('units read as old DSB showed them', () => {
  expect(unitsText(item())).toBe('Bag → Pkt (5) · GST 5%');
  expect(unitsText(item({ unit2: null, conv1: null, tax_rate_bp: 0 }))).toBe('Bag');
  expect(smallUnit(item())).toBe('Pkt');
});
test('stock in shelf units with the smallest-unit total, never hiding a minus', () => {
  expect(stockLines(item(), 62)).toEqual({ main: '12 Bag 2 Pkt', total: '62 Pkt' });
  expect(stockLines(item({ unit2: null, conv1: null }), 4)).toEqual({ main: '4 Bag', total: null });
  expect(stockLines(item({ unit2: null, conv1: null }), -1).main).toContain('-1');
  expect(isLow(item(), 10)).toBe(true);
  expect(isLow(item({ min_stock: 0 }), -5)).toBe(false);
});
test('a cost bought in the small unit converts to the big one', () => {
  expect(lastCosts(item(), { unitLevel: 2, unitPricePaise: 46000 })).toEqual([
    { level: 1, unit: 'Bag', paise: 230000 },
    { level: 2, unit: 'Pkt', paise: 46000 },
  ]);
  expect(lastCosts(item(), null)).toEqual([]);
});
test('the newest purchase goes by bill date, not by when it was typed, and skips free lines', () => {
  const row = (businessDate: string, createdAt: string, unitPricePaise: number) =>
    ({ businessDate, createdAt, unitPricePaise, lineNo: 1 }) as never;
  const newest = row('2026-12-10', 'b', 500);
  expect(newestPurchase([row('2026-12-01', 'z', 400), newest, row('2026-12-12', 'c', 0)])).toBe(
    newest,
  );
  expect(newestPurchase([])).toBeNull();
});
test('search finds the words in any order, by SKU too, best matches first', () => {
  const list = [
    { name: 'Tata Salt 1kg', sku: null },
    { name: 'Amul Butter Salted', sku: null },
    { name: 'Salt Rock', sku: 'RS-1' },
  ];
  expect(searchItems(list, 'salt').map((i) => i.name)).toEqual([
    'Salt Rock',
    'Amul Butter Salted',
    'Tata Salt 1kg',
  ]);
  expect(searchItems(list, '1kg tata')).toHaveLength(1);
  expect(searchItems(list, 'rs-1')).toHaveLength(1);
  expect(searchItems(list, '  ')).toBe(list);
});
