import type { Item, ItemPurchasePrice, LastPurchase } from '@dsb-pro/adapters';
import { costAt, levelsOf, type DeskItem, type Level } from './priceDesk';
import { stockText } from './priceDeskCard';

// Words and figures for one item, shared by the Items list, search results and the item page (old-DSB look).
export type UnitItem = DeskItem & { tax_rate_bp?: number | null; min_stock?: number | null };

export const smallUnit = (i: DeskItem) => i.unit3 || i.unit2 || i.unit1;
export const smallLevel = (i: DeskItem): Level => (i.unit3 ? 3 : i.unit2 ? 2 : 1);

/** "Bag → Pkt (5) · GST 5%" */
export function unitsText(i: UnitItem): string {
  const units = [
    i.unit1,
    i.unit2 && `${i.unit2}${i.conv1 ? ` (${i.conv1})` : ''}`,
    i.unit3 && `${i.unit3}${i.conv2 ? ` (${i.conv2})` : ''}`,
  ].filter(Boolean);
  const gst = i.tax_rate_bp ? ` · GST ${i.tax_rate_bp / 100}%` : '';
  return units.join(' → ') + gst;
}
export const isLow = (i: UnitItem, qty: number) =>
  Number(i.min_stock ?? 0) > 0 && qty <= Number(i.min_stock);

/** Stock as counted on the shelf ("12 Bag 2 Pkt"), with the total in the smallest unit when that differs. */
export function stockLines(i: DeskItem, qty: number): { main: string; total: string | null } {
  const small = `${Math.round(qty * 1000) / 1000} ${smallUnit(i)}`;
  const main = stockText(i, qty);
  return { main, total: main === small ? null : small };
}
export type CostLevel = { level: Level; unit: string; paise: number };
/** The last bought rate at every unit of the item (same conversion as Items Price Desk). */
export function lastCosts(
  i: DeskItem,
  last: Pick<LastPurchase, 'unitLevel' | 'unitPricePaise'> | null | undefined,
): CostLevel[] {
  if (!last) return [];
  const rows = [
    {
      item_id: i.id,
      kind: 'cost_last',
      unit_level: last.unitLevel,
      price_paise: last.unitPricePaise,
    },
  ];
  return levelsOf(i).flatMap(([level, unit]) => {
    const paise = costAt(i, rows, level);
    return paise == null ? [] : [{ level, unit, paise }];
  });
}
/** The newest purchase that had a price: bill date, then entry time, then line (the server's own cost order). */
export function newestPurchase(rows: readonly ItemPurchasePrice[]): ItemPurchasePrice | null {
  return (
    [...rows]
      .filter((r) => r.unitPricePaise > 0)
      .sort(
        (a, b) =>
          b.businessDate.localeCompare(a.businessDate) ||
          b.createdAt.localeCompare(a.createdAt) ||
          b.lineNo - a.lineNo,
      )[0] ?? null
  );
}
export function dayText(d: string): string {
  const [y, m, day] = d.split('-').map(Number);
  if (!y || !m || !day) return d;
  return new Date(y, m - 1, day).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
/** Every typed word must be in the name or SKU, in any order; names that start with the text come first. */
const order = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
export function searchItems<T extends Pick<Item, 'name' | 'sku'>>(list: T[], query: string): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  const words = q.split(/\s+/);
  const hits: Array<[number, T]> = [];
  for (const i of list) {
    const text = `${i.name} ${i.sku ?? ''}`.toLowerCase();
    if (!words.every((w) => text.includes(w))) continue;
    hits.push([text.startsWith(q) ? 0 : text.includes(q) ? 1 : 2, i]);
  }
  return hits.sort((a, b) => a[0] - b[0] || order.compare(a[1].name, b[1].name)).map(([, i]) => i);
}

/** After this long without the server's answer, a figure from the phone's copy is marked as such. */
export const SLOW_MS = 3000;
export const savedTime = (at: number) =>
  new Date(at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
