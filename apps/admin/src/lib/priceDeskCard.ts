// Price Desk card helpers (kept out of priceDesk.ts, which is in the first-load bundle).
import { marginBp } from '@dsb-pro/core';
import type { DeskItem } from './priceDesk';

/** Stock in the item's units, biggest first: qty_base is in the smallest unit ("2 Jar 10 Pcs"). */
export function stockText(i: DeskItem, qtyBase: number): string {
  const levels: { unit: string; per: number }[] = [];
  const c1 = i.unit2 ? Number(i.conv1 ?? 0) : 0;
  const c2 = i.unit3 ? Number(i.conv2 ?? 0) : 0;
  if (i.unit3 && c2 > 0 && c1 > 0) {
    levels.push(
      { unit: i.unit1, per: c1 * c2 },
      { unit: i.unit2!, per: c2 },
      { unit: i.unit3, per: 1 },
    );
  } else if (i.unit2 && !i.unit3 && c1 > 0) {
    levels.push({ unit: i.unit1, per: c1 }, { unit: i.unit2, per: 1 });
  } else {
    const u = i.unit3 ?? i.unit2 ?? i.unit1;
    return `${fmtQ(qtyBase)} ${u}`;
  }
  if (qtyBase <= 0) return `${fmtQ(qtyBase)} ${levels[levels.length - 1]!.unit}`;
  let left = Math.round(qtyBase * 1000) / 1000;
  const parts: string[] = [];
  levels.forEach((l, k) => {
    const n = k === levels.length - 1 ? left : Math.floor(left / l.per + 1e-9);
    left = k === levels.length - 1 ? 0 : Math.round((left - n * l.per) * 1000) / 1000;
    if (n > 0) parts.push(`${fmtQ(n)} ${l.unit}`);
  });
  return parts.join(' ') || `0 ${levels[levels.length - 1]!.unit}`;
}
function fmtQ(n: number): string {
  return String(Math.round(n * 1000) / 1000);
}
/** Profit per unit at a sale price on the last cost: paise and margin %, null when either is unknown. */
export function profitAt(sale: number | null, cost: number | null) {
  if (sale == null || cost == null) return null;
  return { paise: sale - cost, marginBp: marginBp(sale, cost) };
}
