import type { ItemPurchasePrice } from '@dsb-pro/adapters';

// Line price per base (smallest) unit, so purchases in different units compare. It is the line price before
// any bill-level discount, extra charges or round-off. Paise, rounded for display only; nothing is stored or
// posted from it.
export type PricePoint = { date: string; perBasePaise: number; row: ItemPurchasePrice };

export function pricePoints(rows: ItemPurchasePrice[]): PricePoint[] {
  return (
    rows
      .filter((r) => r.baseQty > 0 && r.lineTotalPaise >= 0)
      .map((r) => ({
        date: r.businessDate,
        perBasePaise: Math.round(r.lineTotalPaise / r.baseQty),
        row: r,
      }))
      // Same business date: the bill entered later is the later purchase, and on one bill the later line.
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.row.createdAt.localeCompare(b.row.createdAt) ||
          a.row.lineNo - b.row.lineNo,
      )
  );
}

export function priceSummary(points: PricePoint[]) {
  if (!points.length) return null;
  const values = points.map((p) => p.perBasePaise);
  const last = points[points.length - 1]!;
  const prev = points.length > 1 ? points[points.length - 2]! : null;
  return {
    last: last.perBasePaise,
    min: Math.min(...values),
    max: Math.max(...values),
    changeFromPrevious: prev ? last.perBasePaise - prev.perBasePaise : null,
  };
}

// Polyline coordinates in a W×H box with padding; a flat series sits in the middle.
export function chartPoints(points: PricePoint[], w = 320, h = 100, pad = 12) {
  if (points.length < 2) return [];
  const values = points.map((p) => p.perBasePaise);
  const min = Math.min(...values);
  const range = Math.max(...values) - min;
  return points.map((p, i) => ({
    x: pad + (i / (points.length - 1)) * (w - pad * 2),
    y: range === 0 ? h / 2 : pad + (h - pad * 2) * (1 - (p.perBasePaise - min) / range),
    point: p,
  }));
}

/** The purchases that cost something, newest first: bill date, then entry time, then line (the server's cost order). */
export const paidPurchases = (rows: readonly ItemPurchasePrice[]): ItemPurchasePrice[] =>
  rows
    .filter((r) => r.lineTotalPaise > 0)
    .sort(
      (a, b) =>
        b.businessDate.localeCompare(a.businessDate) ||
        b.createdAt.localeCompare(a.createdAt) ||
        b.lineNo - a.lineNo,
    );
/** Smallest units in the unit it was bought in: 144 for a carton of 144, whatever the item's own size is. */
export const boughtPer = (r: Pick<ItemPurchasePrice, 'qty' | 'baseQty'>): number | undefined =>
  r.qty > 0 && r.baseQty > 0 ? r.baseQty / r.qty : undefined;
/** The purchase every "last cost" in the app comes from. */
export const newestPurchase = (rows: readonly ItemPurchasePrice[]): ItemPurchasePrice | null =>
  paidPurchases(rows)[0] ?? null;
