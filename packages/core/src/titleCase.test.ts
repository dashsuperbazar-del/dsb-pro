import { expect, test } from 'vitest';
import { titleCaseName } from './titleCase';

test.each([
  ['aashirwad aata', 'Aashirwad Aata'],
  ['  aashirwad   aata 5 kg ', 'Aashirwad Aata 5 kg'],
  ['basmati 5kg', 'Basmati 5kg'],
  ['DSB rice', 'DSB Rice'],
  ['iPhone cable', 'iPhone Cable'],
  ['Already Done', 'Already Done'],
  ['parle-g biscuit', 'Parle-g Biscuit'],
  ['', ''],
])('%s → %s', (a, b) => expect(titleCaseName(a)).toBe(b));
