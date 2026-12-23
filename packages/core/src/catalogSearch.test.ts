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
