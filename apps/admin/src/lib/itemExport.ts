// Item list export for the Calculator app (owner decision 4 Dec 2026), format v1 — a fixed contract:
//   v,name,unit,price,wprice,cost,gst,sku   (UTF-8, no BOM, RFC 4180 quoting, \r\n line ends)
// One row per unit level with a retail or wholesale price (Calculator 0.0.111 contract, 5 Dec): price = retail
// (wholesale when there is no retail), wprice = wholesale or empty. price/wprice/cost in rupees with 2 decimals per that
// unit; cost only when the owner ticks "include cost" (last buy cost converted to that unit); gst in percent.
import { paiseForTier, toRupeeString, type UnitTier } from '@dsb-pro/core';
import { toCsv, type Cell } from './csv';

export type ExportItem = {
  id: string;
  name: string;
  sku: string | null;
  unit1: string;
  unit2: string | null;
  unit3: string | null;
  conv1: number | null;
  conv2: number | null;
  tax_rate_bp: number | null;
};
export type ExportPrice = {
  item_id: string;
  kind: string;
  unit_level: number;
  price_paise: number;
};

export const ITEM_EXPORT_HEADER = 'v,name,unit,price,wprice,cost,gst,sku';

const rupees = (p: number) => toRupeeString(p).replace('₹', '').replace(/,/g, '');
const gstText = (bp: number | null) => {
  const v = (bp ?? 0) / 100;
  return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(2)));
};

export function itemsToCsv(
  items: readonly ExportItem[],
  prices: readonly ExportPrice[],
  opts: { includeCost: boolean },
): string {
  const byItem = new Map<string, ExportPrice[]>();
  for (const p of prices) byItem.set(p.item_id, [...(byItem.get(p.item_id) ?? []), p]);
  const rows: Cell[][] = [];
  const sorted = [...items].sort((a, b) => a.name.localeCompare(b.name));
  for (const item of sorted) {
    const ps = byItem.get(item.id) ?? [];
    const units = {
      conv1: item.conv1 ?? undefined,
      conv2: item.conv2 ?? undefined,
      unit1: item.unit1,
      unit2: item.unit2 ?? undefined,
      unit3: item.unit3 ?? undefined,
    };
    const costs = ps
      .filter((p) => p.kind === 'cost_last')
      .sort((a, b) => a.unit_level - b.unit_level);
    for (const [level, unit] of [
      [1, item.unit1],
      [2, item.unit2],
      [3, item.unit3],
    ] as Array<[1 | 2 | 3, string | null]>) {
      if (!unit) continue;
      const retail = ps.find((p) => p.kind === 'retail' && p.unit_level === level);
      const wholesale = ps.find((p) => p.kind === 'wholesale' && p.unit_level === level);
      const price = retail ?? wholesale;
      if (!price) continue;
      let costText = '';
      const cost = costs.find((c) => c.unit_level === level) ?? costs[0];
      if (opts.includeCost && cost) {
        try {
          costText = rupees(
            paiseForTier(
              units,
              cost.price_paise,
              String(cost.unit_level) as UnitTier,
              String(level) as UnitTier,
            ),
          );
        } catch {
          costText = '';
        }
      }
      rows.push([
        { num: '1' },
        { text: item.name },
        { text: unit },
        { num: rupees(price.price_paise) },
        retail && wholesale ? { num: rupees(wholesale.price_paise) } : { text: '' },
        costText ? { num: costText } : { text: '' },
        { num: gstText(item.tax_rate_bp) },
        { text: item.sku ?? '' },
      ]);
    }
  }
  return toCsv(ITEM_EXPORT_HEADER.split(','), rows);
}
