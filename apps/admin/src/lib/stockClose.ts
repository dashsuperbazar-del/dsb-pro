// Stock close (MIG 0102): pure helpers for the count screen. Quantities are in the item's smallest unit,
// the unit stock is kept in; amounts are integer paise.
export type CloseItem = {
  id: string;
  unit1: string;
  unit2: string | null;
  unit3: string | null;
  conv1: number | null;
  conv2: number | null;
};
export type RetailPrice = {
  item_id: string;
  kind: string;
  unit_level: 1 | 2 | 3;
  price_paise: number;
  shop_id?: string | null;
  effective_from?: string;
};

export function smallestUnit(item: CloseItem): string {
  return item.unit3 ?? item.unit2 ?? item.unit1;
}

/** How many smallest units one unit of this level holds. */
function factor(item: CloseItem, level: 1 | 2 | 3): number {
  if (level === 3) return 1;
  if (level === 2) return item.unit3 ? (item.conv2 ?? 1) : 1;
  return (item.unit2 ? (item.conv1 ?? 1) : 1) * (item.unit3 ? (item.conv2 ?? 1) : 1);
}

/** Retail price of one smallest unit: the smallest level priced, divided down (fractional paise kept). */
// Same choice as the server's sp_list_price: in effect now, the shop's own price before the shared one,
// then the latest effective_from.
export function retailPerSmallest(
  item: CloseItem,
  prices: RetailPrice[],
  shopId = '',
  now = new Date().toISOString(),
): number | null {
  const own = prices
    .filter(
      (p) =>
        p.item_id === item.id &&
        p.kind === 'retail' &&
        (!p.effective_from || p.effective_from <= now) &&
        (!p.shop_id || p.shop_id === shopId),
    )
    .sort(
      (a, b) =>
        Number(!!b.shop_id) - Number(!!a.shop_id) ||
        (b.effective_from ?? '').localeCompare(a.effective_from ?? ''),
    );
  for (const level of [3, 2, 1] as const) {
    const p = own.find((x) => x.unit_level === level);
    if (p && factor(item, level) > 0) return p.price_paise / factor(item, level);
  }
  return null;
}

export type CloseRow = { system: number; counted: number | null; damaged: number };

/** Sold = system − counted − damaged, never below 0 (more on the shelf than the system = found stock). */
export function soldQty(r: CloseRow): number {
  if (r.counted === null) return 0;
  return Math.max(0, round6(r.system - r.counted - r.damaged));
}
/** Stock change that is not a sale: −damaged, or + found above the system figure. */
export function adjustmentQty(r: CloseRow): number {
  if (r.counted === null) return 0;
  return round6(r.counted - r.system + soldQty(r));
}
export function suggestedAmount(sold: number, perSmallest: number | null): number | null {
  if (sold <= 0) return 0;
  return perSmallest === null ? null : Math.round(sold * perSmallest);
}
function round6(n: number) {
  return Math.round(n * 1e6) / 1e6;
}
