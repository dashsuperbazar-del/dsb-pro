import { describe, expect, it } from 'vitest';
import { ITEM_EXPORT_HEADER, itemsToCsv, type ExportItem } from './itemExport';

const base = { sku: null, unit2: null, unit3: null, conv1: null, conv2: null, tax_rate_bp: 500 };
const items: ExportItem[] = [
  { ...base, id: 's', name: 'Sugar', unit1: 'kg' },
  {
    ...base,
    id: 'k',
    name: 'Kurkure, "12"',
    unit1: 'box',
    unit2: 'pc',
    conv1: 12,
    sku: 'K12',
    tax_rate_bp: 1800,
  },
  { ...base, id: 'n', name: 'No price', unit1: 'pc' },
  { ...base, id: 'f', name: '=cmd', unit1: 'pc' },
];
const prices = [
  { item_id: 's', kind: 'retail', unit_level: 1, price_paise: 6000 },
  { item_id: 's', kind: 'cost_last', unit_level: 1, price_paise: 5250 },
  { item_id: 'k', kind: 'retail', unit_level: 1, price_paise: 120000 },
  { item_id: 'k', kind: 'retail', unit_level: 2, price_paise: 1050 },
  { item_id: 'k', kind: 'wholesale', unit_level: 1, price_paise: 110000 },
  { item_id: 'k', kind: 'cost_last', unit_level: 1, price_paise: 96000 },
  { item_id: 'f', kind: 'retail', unit_level: 1, price_paise: 100 },
];

describe('item export v1', () => {
  it('fixed header, one row per priced unit, cost per that unit only when asked, RFC 4180 + formula guard', () => {
    const csv = itemsToCsv(items, prices, { includeCost: true });
    expect(csv.split('\r\n')).toEqual([
      ITEM_EXPORT_HEADER,
      "1,'=cmd,pc,1.00,,,5,",
      '1,"Kurkure, ""12""",box,1200.00,1100.00,960.00,18,K12',
      '1,"Kurkure, ""12""",pc,10.50,,80.00,18,K12',
      '1,Sugar,kg,60.00,,52.50,5,',
      '',
    ]);
  });
  it('no cost unless ticked; wholesale-only item', () => {
    expect(itemsToCsv(items, prices, { includeCost: false })).not.toContain('52.50');
    // Wholesale-only item: price = wholesale, wprice empty (the Calculator treats empty wprice as retail).
    const w = itemsToCsv(
      [{ ...items[0]!, id: 'w', name: 'Atta' }],
      [{ item_id: 'w', kind: 'wholesale', unit_level: 1, price_paise: 4000 }],
      { includeCost: false },
    ).split('\r\n')[1];
    expect(w).toBe('1,Atta,kg,40.00,,,5,');
  });
});

describe('cost per level', () => {
  it('uses the cost row of that level when present', () => {
    const it2: ExportItem[] = [
      { ...base, id: 'b', name: 'Box', unit1: 'box', unit2: 'pc', conv1: 10 },
    ];
    const pr = [
      { item_id: 'b', kind: 'cost_last', unit_level: 2, price_paise: 777 },
      { item_id: 'b', kind: 'retail', unit_level: 2, price_paise: 900 },
      { item_id: 'b', kind: 'cost_last', unit_level: 1, price_paise: 7000 },
    ];
    expect(itemsToCsv(it2, pr, { includeCost: true }).split('\r\n')[1]).toBe(
      '1,Box,pc,9.00,,7.77,5,',
    );
  });
});
