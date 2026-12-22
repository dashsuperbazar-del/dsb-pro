import { expect, test } from 'vitest';
import { similarItems } from './similarItems';

const list = [
  'Sarvottam Chakki Atta 5kg',
  'Sarvottam Atta 10kg',
  'Tata Salt 1kg',
  'Fortune Mustard Oil 1L',
  'सर्वोत्तम आटा 5kg',
].map((name, i) => ({ id: String(i), name }));
const names = (n: string) => similarItems(list, n).map((i) => i.name);

test('the same thing written another way is found; another size or product is not', () => {
  expect(names('Sarvottam Atta 5 KG')).toEqual(['Sarvottam Chakki Atta 5kg']);
  expect(names('tata salt')).toEqual(['Tata Salt 1kg']);
  expect(names('Salt Tata 1 kg')).toEqual(['Tata Salt 1kg']);
  expect(names('Tata Salt 500g')).toEqual([]);
  expect(names('Tata Tea 1kg')).toEqual([]);
  expect(names('Fortune Mustard Oil 1 ltr')).toEqual(['Fortune Mustard Oil 1L']);
  expect(names('आटा सर्वोत्तम 5 kg')).toEqual(['सर्वोत्तम आटा 5kg']);
  expect(names('')).toEqual([]);
});
