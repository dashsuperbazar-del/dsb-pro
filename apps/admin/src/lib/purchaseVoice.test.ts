import { expect, test } from 'vitest';
import type { Item } from '@dsb-pro/adapters';
import { readPurchaseVoice } from './purchaseVoice';

const it = (name: string, unit1 = 'piece', unit2: string | null = null): Item =>
  ({ id: name, name, sku: null, unit1, unit2, unit3: null, conv1: unit2 ? 12 : null }) as never;
const shop = [
  it('Maggi Noodles 70gm', 'Ctn', 'Pkt'),
  it('Maggi Noodles 140gm', 'Ctn', 'Pkt'),
  it('Aashirvaad Atta 5kg', 'Bag'),
  it('Aashirvaad Atta 10kg', 'Bag'),
  it('Tata Salt 1kg', 'Bag', 'Pkt'),
  it('Fortune Mustard Oil 1L', 'Box', 'Bottle'),
  it('Parle-G Biscuit 50gm'),
  it('Lux Soap 100gm'),
  it('Lux Soap 50gm'),
  it('Toor Dal 30kg', 'Bag'),
  it('Red Label Tea 250gm'),
  it('Uttam Sugar 50kg', 'Bag'),
  it('Gud', 'kg'),
  it('Choco Pie', 'carton', 'pkt'),
  it('Kurkure 12', 'box'),
];
const read = (text: string) => {
  const r = readPurchaseVoice(text, shop);
  return r.kind === 'line'
    ? [r.item.name, r.level, r.qty, r.price, r.costMode]
    : [r.kind, r.name, r.kind === 'unsure' ? r.why : ''];
};

test('a pack size in the name is never taken as the quantity (0 of these were read right before)', () => {
  expect(read('toor dal 30 kg 2 3200')).toEqual(['Toor Dal 30kg', null, '2', '3200', 'unit']);
  expect(read('maggi noodles 70 gm 24 packet 12')).toEqual([
    'Maggi Noodles 70gm',
    2,
    '24',
    '12',
    'unit',
  ]);
  expect(read('aashirvaad atta 5 kg 10 bag 240')).toEqual([
    'Aashirvaad Atta 5kg',
    1,
    '10',
    '240',
    'unit',
  ]);
  expect(read('fortune mustard oil 1 litre 12 150')).toEqual([
    'Fortune Mustard Oil 1L',
    null,
    '12',
    '150',
    'unit',
  ]);
  expect(read('parle g biscuit 50 gm 48 5')[2]).toBe('48');
  expect(read('lux soap 100 gm 36 32.50')).toEqual(['Lux Soap 100gm', null, '36', '32.50', 'unit']);
  expect(read('red label tea 250 gm 10 135')[2]).toBe('10');
  expect(read('Uttam Sugar 50 KG 3 2050')).toEqual(['Uttam Sugar 50kg', null, '3', '2050', 'unit']);
  expect(read('tata salt 1 kg 50 22')).toEqual(['Tata Salt 1kg', null, '50', '22', 'unit']);
  expect(read('atta aashirvaad 5 kg 10 240')).toEqual([
    'Aashirvaad Atta 5kg',
    null,
    '10',
    '240',
    'unit',
  ]);
  expect(read('kurkure 12 5 240')).toEqual(['Kurkure 12', null, '5', '240', 'unit']);
});

test('plain lines still work: with a unit, without one, without a rate, with a total', () => {
  expect(read('choco pie 5 carton 2550')).toEqual(['Choco Pie', 1, '5', '2550', 'unit']);
  expect(read('gud 10 kg 42')).toEqual(['Gud', 1, '10', '42', 'unit']);
  expect(read('gud 10 42')).toEqual(['Gud', null, '10', '42', 'unit']);
  expect(read('maggi noodles 70 gm 24')).toEqual(['Maggi Noodles 70gm', null, '24', '', null]);
  expect(read('gud 10 kg total 415')).toEqual(['Gud', 1, '10', '415', 'total']);
  expect(read('गुड १० 42')[0]).not.toBe('line');
});

test('only a name: the item is picked and the quantity stays empty, never 1', () => {
  expect(read('toor dal 30 kg')).toEqual(['Toor Dal 30kg', null, '', '', null]);
  expect(read('kurkure 12')).toEqual(['Kurkure 12', null, '', '', null]);
  expect(read('gud 1')).toEqual(['Gud', null, '1', '', null]);
});

test('anything unclear picks nothing: the name goes to the search box, no figure is filled', () => {
  expect(read('lux soap 36 32')).toEqual(['unsure', 'lux soap', 'item']);
  expect(read('tata salt 1 kg 50')).toEqual(['unsure', 'tata salt', 'figures']);
  expect(read('atta aashirvaad 7 kg 10 240')[0]).toBe('none');
  expect(read('sugar 5 kg gud 2 kg')[0]).toBe('unsure');
  // A unit the item does not have: the item is right, the figures were for something else.
  expect(read('gud 2 carton 500')).toEqual(['unsure', 'Gud', 'unit']);
});

test('a new item keeps its size in the name', () => {
  expect(read('sunfeast yippee 60 gm 24 11')).toEqual(['none', 'sunfeast yippee 60 gm', '']);
  expect(read('rice 2 50')).toEqual(['none', 'rice', '']);
  expect(readPurchaseVoice('5 10', shop)).toEqual({ kind: 'nothing', name: '' });
});
