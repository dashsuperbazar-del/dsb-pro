import { expect, test } from 'vitest';
import {
  adjustmentQty,
  retailPerSmallest,
  smallestUnit,
  soldQty,
  suggestedAmount,
} from './stockClose';

const salt = { id: 's', unit1: 'Bag', unit2: 'Pkt', unit3: null, conv1: 25, conv2: null };
const sugar = { id: 'g', unit1: 'kg', unit2: null, unit3: null, conv1: null, conv2: null };

test('sold = system − counted − damaged; found stock is an adjustment, not a negative sale', () => {
  expect(soldQty({ system: 10, counted: 3, damaged: 1 })).toBe(6);
  expect(adjustmentQty({ system: 10, counted: 3, damaged: 1 })).toBe(-1);
  expect(soldQty({ system: 5, counted: 7, damaged: 0 })).toBe(0);
  expect(adjustmentQty({ system: 5, counted: 7, damaged: 0 })).toBe(2);
  expect(soldQty({ system: 0.3, counted: 0.1, damaged: 0 })).toBe(0.2);
  // Not counted yet: nothing changes.
  expect(soldQty({ system: 5, counted: null, damaged: 0 })).toBe(0);
});

test('retail per smallest unit uses the smallest priced level, divided down', () => {
  expect(smallestUnit(salt)).toBe('Pkt');
  expect(
    retailPerSmallest(salt, [{ item_id: 's', kind: 'retail', unit_level: 2, price_paise: 1000 }]),
  ).toBe(1000);
  expect(
    retailPerSmallest(salt, [{ item_id: 's', kind: 'retail', unit_level: 1, price_paise: 25000 }]),
  ).toBe(1000);
  expect(
    retailPerSmallest(sugar, [
      { item_id: 'g', kind: 'wholesale', unit_level: 1, price_paise: 4200 },
    ]),
  ).toBeNull();
  expect(suggestedAmount(30, 1000)).toBe(30000);
  expect(suggestedAmount(0, 1000)).toBe(0);
  expect(suggestedAmount(3, null)).toBeNull();
});

test('the shop price in effect wins over the shared or a future one (as the server picks)', () => {
  const p = (shop_id: string | null, effective_from: string, price_paise: number) => ({
    item_id: 'g',
    kind: 'retail',
    unit_level: 1 as const,
    price_paise,
    shop_id,
    effective_from,
  });
  const now = '2026-12-19T10:00:00Z';
  expect(
    retailPerSmallest(
      sugar,
      [p(null, '2026-01-01', 4000), p('shop', '2026-06-01', 4500)],
      'shop',
      now,
    ),
  ).toBe(4500);
  expect(
    retailPerSmallest(
      sugar,
      [p('shop', '2026-06-01', 4500), p('shop', '2027-01-01', 5000)],
      'shop',
      now,
    ),
  ).toBe(4500);
  expect(
    retailPerSmallest(
      sugar,
      [p('other', '2026-06-01', 9900), p(null, '2026-01-01', 4000)],
      'shop',
      now,
    ),
  ).toBe(4000);
});
