import { normalizeUnitWord } from '@dsb-pro/core';
import type { Item } from '@dsb-pro/adapters';

// Carton sizes (0108): one item, bought and sold in cartons of 120 and of 144. On its own, so that the POS does not
// load New Bill's code for it.
export const MAX_PACK = 999_999;
export const validPack = (n: unknown): n is number =>
  typeof n === 'number' && n > 0 && n <= MAX_PACK && Math.round(n * 1e6) / 1e6 === n;
const own = (item: Item) => (item.unit2 && item.conv1 ? Number(item.conv1) : null);
/** The size the line is in: the one chosen, else the item's own; null when the item has no smaller unit. */
export const packOf = (item: Item, pack: number | undefined): number | null =>
  own(item) === null ? null : (pack ?? own(item));
/** The item as this line counts it: a carton of 144 on this bill. For showing figures only, never saved. */
export const sizedItem = (item: Item, pack: number | undefined): Item =>
  pack === undefined || own(item) === null ? item : { ...item, conv1: pack };
/** What is sent: a size only on a line in the big unit, and only when it is not the item's own. */
export const sentPack = (item: Item, level: 1 | 2 | 3, pack: number | undefined) =>
  level === 1 && pack !== undefined && own(item) !== null && pack !== own(item) ? { pack } : {};
/** "1 kg = 1000 g" is no carton: a measure has one size, everywhere. */
export function hasSizes(item: Item): boolean {
  return own(item) !== null && !MEASURES.has(measure(item.unit1));
}
/** Pieces in the carton of a saved line; null for a small unit, an item with one unit, and a measure (1000 g). */
export const cartonOf = (unit: string, level: number, conv1: unknown): number | null =>
  level === 1 && Number(conv1) > 1 && !MEASURES.has(measure(unit)) ? Number(conv1) : null;
/** "CTN of 144": a purchase line keeps its unit and its carton size apart (a sale line's saved name has both). */
export const sizedUnit = (unit: string, level: number, conv1: unknown): string => {
  const size = cartonOf(unit, level, conv1);
  return size ? `${unit} of ${size}` : unit;
};
const MEASURES = new Set(['kg', 'g', 'l', 'ml', 'dz', 'quintal', 'qtl', 'ton', 'gross']);
const measure = (u: string) => (normalizeUnitWord(u) ?? u).trim().toLowerCase();
