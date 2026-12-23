import { describe, expect, it } from 'vitest';
import { itemMatcher, searchCatalogItems } from './catalogSearch';

const names = (list: { name: string }[]) => list.map((x) => x.name);
const shop = [
  'Aashirvaad Atta 5kg',
  'Amul Butter 100gm',
  'Amul Butter 500gm',
  'Amul Ghee 100ml',
  'Fortune Atta 10kg',
  'Fortune Atta 5kg',
  "Lay's Classic Rs 10",
  'Maggi Noodles 70gm',
  'Maggi Noodles 140 gm',
  'Tata Salt 1kg',
].map((name, i) => ({ id: String(i), name, sku: i === 9 ? 'TS-1' : null }));

describe('searchCatalogItems', () => {
  it('prefers prefix matches and caps rendered results', () => {
    const items = [
      { id: '1', name: 'Rice Premium', sku: 'R1' },
      { id: '2', name: 'Brown Rice', sku: 'BR' },
      { id: '3', name: 'Rice Bran', sku: 'R2' },
    ];
    expect(searchCatalogItems(items, 'rice', 2).map((x) => x.id)).toEqual(['1', '3']);
    expect(searchCatalogItems(items, 'rice').map((x) => x.id)).toEqual(['1', '3', '2']);
    expect(searchCatalogItems(items, 'r2').map((x) => x.id)).toEqual(['3']);
    expect(searchCatalogItems(items, '  ', 2)).toHaveLength(2);
    expect(searchCatalogItems(items, 'rice', 0)).toEqual([]);
  });

  it('finds the words in any order, short words and skipped words included', () => {
    expect(names(searchCatalogItems(shop, 'atta fortune 5kg'))).toEqual(['Fortune Atta 5kg']);
    expect(names(searchCatalogItems(shop, 'amul but 100gm'))).toEqual(['Amul Butter 100gm']);
    expect(names(searchCatalogItems(shop, '500gm amul'))).toEqual(['Amul Butter 500gm']);
    expect(names(searchCatalogItems(shop, 'atta sugar'))).toEqual([]);
  });

  it('a size matches written with or without its space, and the exact size comes first', () => {
    expect(names(searchCatalogItems(shop, 'maggi 70 gm'))).toEqual(['Maggi Noodles 70gm']);
    expect(names(searchCatalogItems(shop, 'maggi 140gm'))).toEqual(['Maggi Noodles 140 gm']);
    expect(names(searchCatalogItems(shop, 'tata salt 1 kg'))).toEqual(['Tata Salt 1kg']);
    expect(names(searchCatalogItems(shop, 'lays'))).toEqual(["Lay's Classic Rs 10"]);
  });

  it('a number never matches the end of a bigger one (5 kg is not 25 kg), and may be half typed', () => {
    const sizes = ['Loose Sugar 25 kg', 'Fortune Atta 25kg', 'Coca Cola 1.25L', 'Maggi 140gm'].map(
      (name, i) => ({ id: String(i), name }),
    );
    for (const q of ['sugar 5 kg', 'atta 5kg', 'fortune atta 5kg', 'coca cola 5l', 'maggi 40 gm'])
      expect([q, names(searchCatalogItems(sizes, q))]).toEqual([q, []]);
    expect(names(searchCatalogItems(shop, 'atta fortune 5'))).toEqual(['Fortune Atta 5kg']);
    expect(names(searchCatalogItems(shop, 'maggi 7'))).toEqual(['Maggi Noodles 70gm']);
    // With its unit the number is complete: 3 kg is not 30 kg, 10 gm is not 100 gm.
    const packs = ['Toor Dal 30kg', 'Lux Soap 100 gm', 'Offer Rs 10 3 kg Dal'].map((name, i) => ({
      id: String(i),
      name,
    }));
    expect(names(searchCatalogItems(packs, 'toor dal 3 kg'))).toEqual([]);
    expect(names(searchCatalogItems(packs, 'lux soap 10 gm'))).toEqual([]);
    expect(names(searchCatalogItems(packs, 'dal 3 kg'))).toEqual(['Offer Rs 10 3 kg Dal']);
    expect(names(searchCatalogItems(packs, 'soap 100gm'))).toEqual(['Lux Soap 100 gm']);
    expect(names(searchCatalogItems(packs, 'soap 100 g'))).toEqual(['Lux Soap 100 gm']);
    expect(names(searchCatalogItems(packs, 'toor dal 3'))).toEqual(['Toor Dal 30kg']);
    // The end of a barcode or SKU still finds it, below items that start with the number.
    const coded = [{ id: 'a', name: 'Soap', sku: '8901030865278' }];
    expect(searchCatalogItems(coded, '5278')).toHaveLength(1);
  });

  it('text without a digit never matches across two words', () => {
    expect(itemMatcher('ibut')!({ name: 'Ghi Butter' })).toBe(-1);
    expect(itemMatcher('')).toBeNull();
  });

  it('handles a 10k catalog well below the 300ms billing-search gate', () => {
    const items = Array.from({ length: 10_000 }, (_, i) => ({
      id: String(i),
      name: `Item ${String(i).padStart(5, '0')}`,
      sku: `SKU-${i}`,
    }));
    for (const q of ['9999', 'item sku 99', 'nothing 1kg']) {
      const start = performance.now();
      const out = searchCatalogItems(items, q, 50);
      expect(performance.now() - start).toBeLessThan(300);
      expect(out.length).toBeLessThanOrEqual(50);
    }
    expect(searchCatalogItems(items, '9999', 50).length).toBeGreaterThan(0);
  });
});
