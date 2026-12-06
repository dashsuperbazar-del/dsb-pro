// U7: when an item's pack size changed (1 box was 18 pcs, now 24), stock still left from older bills is shown
// per pack size, newest stock first (FIFO sells the oldest first, so what remains is from the newest bills).
// Display only: stock stays one number in the smallest unit; nothing here touches the ledger.
export type PackBuy = { baseQty: number; conv1?: number | null; conv2?: number | null };
export type PackItem = {
  unit2?: string | null;
  unit3?: string | null;
  conv1?: number | null;
  conv2?: number | null;
};
export type PackGroup = { size: number; packs: number; loose: number };

/** Smallest units in one biggest unit, from a conversion; null when the item has one unit or it is unset. */
export function bigSize(
  item: PackItem,
  c: { conv1?: number | null; conv2?: number | null },
): number | null {
  if (!item.unit2 || !c.conv1) return null;
  if (item.unit3) return c.conv2 ? c.conv1 * c.conv2 : null;
  return c.conv1;
}

/** Remaining stock split by the pack size of the bills it came from. Empty when only one size is in stock. */
export function packBreakdown(
  item: PackItem,
  onHand: number,
  buysNewestFirst: PackBuy[],
): PackGroup[] {
  const now = bigSize(item, item);
  if (!now || onHand <= 0) return [];
  const bySize = new Map<number, number>();
  let rest = onHand;
  for (const b of buysNewestFirst) {
    if (rest <= 0) break;
    const take = Math.min(rest, Math.max(0, b.baseQty));
    const size = bigSize(item, b) ?? now;
    bySize.set(size, (bySize.get(size) ?? 0) + take);
    rest -= take;
  }
  if (rest > 0) bySize.set(now, (bySize.get(now) ?? 0) + rest); // opening stock etc.: today's size
  const groups = [...bySize.entries()]
    .map(([size, qty]) => ({ size, packs: Math.floor(qty / size), loose: qty % size }))
    .sort((a, b) => b.size - a.size);
  return groups.filter((g) => g.packs > 0).length > 1 ? groups : [];
}

/** "1 box of 24 + 1 box of 18 + 3 pcs" */
export function packText(groups: PackGroup[], big: string, small: string): string {
  const parts = groups.filter((g) => g.packs > 0).map((g) => `${g.packs} ${big} of ${g.size}`);
  const loose = groups.reduce((s, g) => s + g.loose, 0);
  if (loose) parts.push(`${loose} ${small}`);
  return parts.join(' + ');
}
