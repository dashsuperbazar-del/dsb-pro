import type { Item } from '@dsb-pro/adapters';
import { stockState, type StockState } from './posPicker';

// Billing groups (0110): several items of one price billed as one ("Biscuits 5"). The group keeps no stock: it has that
// of its items together. Between them it is only split by a guess until they are counted.
type Grouped = Pick<Item, 'id' | 'name'> &
  Partial<Pick<Item, 'is_group' | 'group_id' | 'left_group_id'>>;

/** The group an item is counted with: its own, or the one it left and was not counted since. */
export const countedWith = (i: Partial<Pick<Item, 'group_id' | 'left_group_id'>>): string | null =>
  i.group_id ?? i.left_group_id ?? null;
export const isGroup = (i: Pick<Item, 'is_group'>): boolean => i.is_group === true;
/** The items that can be bought, counted, repacked or put in the online shop: a group is only a way to bill. */
export const realItems = <T extends { is_group?: boolean }>(items: readonly T[]): T[] =>
  items.filter((i) => !i.is_group);
export const membersOf = <T extends Grouped>(items: readonly T[], groupId: string): T[] =>
  items.filter((i) => i.group_id === groupId).sort((a, b) => a.name.localeCompare(b.name));
export const groupOf = <T extends Grouped>(
  items: readonly T[],
  item: Pick<Grouped, 'group_id'>,
): T | undefined => (item.group_id ? items.find((i) => i.id === item.group_id) : undefined);

/** Stock per item, with each group's as the sum of its items, those that left and are still counted with it too. */
export function withGroupStock(
  items: readonly Grouped[],
  stock: ReadonlyMap<string, number>,
): Map<string, number> {
  const out = new Map(stock);
  const sums = new Map<string, number>();
  for (const i of items) {
    if (i.is_group) sums.set(i.id, sums.get(i.id) ?? 0);
    const group = countedWith(i);
    if (group) sums.set(group, (sums.get(group) ?? 0) + (stock.get(i.id) ?? 0));
  }
  for (const [id, n] of sums) out.set(id, Math.round(n * 1e6) / 1e6);
  return out;
}

/** An item of a group is out only when all of them together are: the split may be wrong, the total is not. */
export function groupedState(
  item: Grouped & { min_stock?: number | null },
  stock: ReadonlyMap<string, number> | null,
): StockState {
  if (!stock) return null;
  const own = stock.get(item.id) ?? 0;
  const group = countedWith(item);
  if (group && own <= 0 && (stock.get(group) ?? own) > 0) return null;
  return stockState(own, item.min_stock ?? 0);
}

/** "about 12 PC" for an item of a group, else as it is. */
export const aboutStock = (
  item: Partial<Pick<Item, 'group_id' | 'left_group_id'>>,
  words: string,
): string => (countedWith(item) ? `about ${words}` : words);

// ---- counting ----
export type CountUnit = { unit: string; per: number };
type UnitsOf = {
  unit1: string;
  unit2?: string | null;
  unit3?: string | null;
  conv1?: number | null;
  conv2?: number | null;
};
/** The units an item is counted in, biggest first: its own, and the group's packet (loose packets on the shelf). */
export function countUnits(
  item: UnitsOf,
  group?: { unit1: string; unit2: string | null; conv1: number | null },
): CountUnit[] {
  const c2 = item.unit3 ? Number(item.conv2 ?? 1) : 1;
  const own: CountUnit[] = [
    { unit: item.unit1, per: item.unit2 ? Number(item.conv1 ?? 1) * c2 : 1 },
    ...(item.unit2 ? [{ unit: item.unit2, per: c2 }] : []),
    ...(item.unit3 ? [{ unit: item.unit3, per: 1 }] : []),
  ];
  if (group?.unit2 && group.conv1 && !own.some((u) => u.per === Number(group.conv1)))
    own.push({ unit: group.unit1, per: Number(group.conv1) });
  return own.sort((a, b) => b.per - a.per);
}
/** Typed per unit → pieces. null: nothing typed. NaN: not a quantity. */
export function countedPieces(
  units: readonly CountUnit[],
  typed: readonly string[],
): number | null {
  let any = false;
  let sum = 0;
  units.forEach((u, k) => {
    const t = (typed[k] ?? '').trim();
    if (!t) return;
    any = true;
    sum += /^\d{1,7}(\.\d{1,3})?$/.test(t) ? Number(t) * u.per : NaN;
  });
  return any ? Math.round(sum * 1e6) / 1e6 : null;
}

export type CountRow = {
  onHand: number;
  counted: number;
  /** Of the item, kept for online orders. */
  reserved: number;
  /** Taken by the group's bills since the last count, as split. */
  groupSold: number;
  /** Set when the figure is carried over from a bill: pieces the group sold since then. */
  soldSince?: number;
};
/** What a count of every item says, as the server works it out: pieces missing or found, all items together. */
export function countResult(rows: readonly CountRow[]): { missing: number; found: number } {
  const round = (n: number) => Math.round(n * 1e6) / 1e6;
  const over = round(rows.reduce((s, r) => s + r.counted - r.onHand, 0));
  if (over <= 0) return { missing: Math.abs(over), found: 0 };
  // A count from a bill was taken at another moment: what is too much was sold from that item, never found.
  const sold = rows.reduce((s, r) => s + r.groupSold, 0);
  const room = rows
    .filter((r) => r.soldSince !== undefined)
    .reduce(
      (s, r) =>
        s + Math.min(r.counted - r.reserved, Math.max(r.soldSince!, r.counted - r.onHand, sold)),
      0,
    );
  return { missing: 0, found: round(over - Math.min(over, room)) };
}
