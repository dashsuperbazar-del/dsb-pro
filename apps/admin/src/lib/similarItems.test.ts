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

test('a short name with one word more, or written together, is the same thing; one word shared is not', () => {
  const like = (listed: string, n: string) => similarItems([{ name: listed }], n).length === 1;
  expect(like('Maggi 70g', 'Maggi Noodles 70g')).toBe(true);
  expect(like('Lux Soap 100g', 'Lux 100g')).toBe(true);
  expect(like('Dettol 75g', 'Dettol Soap 75gm')).toBe(true);
  expect(like('Sugar 50kg', 'Sugar Loose 50kg')).toBe(true);
  expect(like('Parle-G 50g', 'ParleG 50g')).toBe(true);
  expect(like('Tata Salt Lite 1kg', 'Tata Salt 1kg')).toBe(true);
  expect(like('Maggi 70g', 'Maggi Noodles 140g')).toBe(false);
  expect(like('Tata Tea 1kg', 'Tata Salt 1kg')).toBe(false);
});

test('a short name is not every longer name that holds it: the warning must stay worth reading', () => {
  const like = (listed: string, n: string) => similarItems([{ name: listed }], n).length === 1;
  expect(like('Salt', 'Tata Rock Salt Premium Box')).toBe(false);
  expect(like('Oil', 'Fortune Mustard Kachi Ghani Oil')).toBe(false);
});
