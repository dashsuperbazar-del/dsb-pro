import { expect, test } from 'vitest';
import { cartonOf, sizedUnit } from './packs';

test('a carton says its size; a small unit, a single unit and a measure never do', () => {
  expect(sizedUnit('CTN', 1, '144.000000')).toBe('CTN of 144');
  expect(cartonOf('CTN', 1, 144)).toBe(144);
  expect(sizedUnit('PC', 2, 144)).toBe('PC');
  expect(sizedUnit('PC', 1, null)).toBe('PC');
  // The server fills the size for these too, but "5 Kg of 1000" and "2 Dozen of 12" are no cartons.
  for (const unit of ['Kg', 'kg', 'Dozen', 'L', 'Ltr']) expect(sizedUnit(unit, 1, 1000)).toBe(unit);
});
