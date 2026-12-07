// Price Desk (owner decisions 4 Dec 2026): cost / retail / wholesale / margin per unit level, items with no sale
// price first, inline edits saved one by one (each save = a new dated item_prices row, history kept).
// Cost is converted between unit levels ONLY through paiseForTier (box ≠ pc can never give a wrong margin).
import {
  marginBp,
  markupBp,
  isBelowCost,
  paiseForTier,
  smallestUnitsPerTier,
  parseRupeesToPaise,
  type UnitTier,
} from '@dsb-pro/core';

export type Level = 1 | 2 | 3;
export type SaleKind = 'retail' | 'wholesale';
export type DeskItem = {
  id: string;
  name: string;
  sku: string | null;
  unit1: string;
  unit2: string | null;
  unit3: string | null;
  conv1: number | null;
  conv2: number | null;
  image_path?: string | null;
};
export type DeskPrice = {
  item_id: string;
  kind: string;
  unit_level: number;
  price_paise: number;
  effective_from?: string;
};
export type DeskCell = {
  level: Level;
  unit: string;
  costPaise: number | null;
  retail: number | null;
  wholesale: number | null;
  marginBp: number | null; // retail margin on LAST cost
  belowCost: SaleKind[];
};
export type DeskRow = { item: DeskItem; cells: DeskCell[]; missing: boolean };

const units = (i: DeskItem) => ({
  unit1: i.unit1,
  unit2: i.unit2 ?? undefined,
  unit3: i.unit3 ?? undefined,
  conv1: i.conv1 ?? undefined,
  conv2: i.conv2 ?? undefined,
});
export const levelsOf = (i: DeskItem): Array<[Level, string]> =>
  (
    [
      [1, i.unit1],
      [2, i.unit2],
      [3, i.unit3],
    ] as Array<[Level, string | null]>
  ).filter((x): x is [Level, string] => !!x[1]);

/** Last buy cost at a unit level: that level's own cost row, else converted from the lowest level that has one. */
export function costAt(item: DeskItem, prices: readonly DeskPrice[], level: Level): number | null {
  const rows = prices
    .filter((p) => p.item_id === item.id && p.kind === 'cost_last')
    .sort((a, b) => a.unit_level - b.unit_level);
  const own = rows.find((r) => r.unit_level === level);
  if (own) return own.price_paise;
  const from = rows[0];
  if (!from) return null;
  try {
    return paiseForTier(
      units(item),
      from.price_paise,
      String(from.unit_level) as UnitTier,
      String(level) as UnitTier,
    );
  } catch {
    return null; // unit factors missing: show no cost rather than a wrong one
  }
}

export function deskRows(items: readonly DeskItem[], prices: readonly DeskPrice[]): DeskRow[] {
  const by = new Map<string, DeskPrice[]>();
  for (const p of prices) by.set(p.item_id, [...(by.get(p.item_id) ?? []), p]);
  const rows = items.map((item) => {
    const ps = by.get(item.id) ?? [];
    const get = (kind: SaleKind, level: Level) =>
      ps.find((p) => p.kind === kind && p.unit_level === level)?.price_paise ?? null;
    const cells = levelsOf(item).map(([level, unit]): DeskCell => {
      const costPaise = costAt(item, ps, level);
      const retail = get('retail', level);
      const wholesale = get('wholesale', level);
      const belowCost: SaleKind[] = [];
      if (retail != null && isBelowCost(retail, costPaise)) belowCost.push('retail');
      if (wholesale != null && isBelowCost(wholesale, costPaise)) belowCost.push('wholesale');
      return {
        level,
        unit,
        costPaise,
        retail,
        wholesale,
        marginBp: retail != null && costPaise != null ? marginBp(retail, costPaise) : null,
        belowCost,
      };
    });
    return { item, cells, missing: !cells.some((c) => c.retail != null || c.wholesale != null) };
  });
  return rows.sort(
    (a, b) => Number(b.missing) - Number(a.missing) || a.item.name.localeCompare(b.item.name),
  );
}

export const pct = (bp: number | null) => (bp == null ? '—' : `${(bp / 100).toFixed(1)}%`);
export const marginText = (sale: number | null, cost: number | null) =>
  sale == null || cost == null
    ? '—'
    : `${pct(marginBp(sale, cost))} margin · ${pct(markupBp(sale, cost))} markup`;

export type PriceEdit = {
  itemId: string;
  kind: SaleKind | 'mrp';
  level: Level;
  pricePaise: number;
};
export const editKey = (e: Pick<PriceEdit, 'itemId' | 'kind' | 'level'>) =>
  `${e.itemId}|${e.kind}|${e.level}`;

/** Text typed in a price box → paise, null for empty, or an error message. */
export function parsePriceText(text: string): number | null | string {
  const t = text.trim().replace(/^₹/, '').replace(/,/g, '');
  if (!t) return null;
  try {
    const p = parseRupeesToPaise(t);
    return p > 0 ? p : 'Price must be above zero.';
  } catch {
    return 'Not a valid price.';
  }
}

export type SaveResult = { edit: PriceEdit; ok: boolean; error?: string };
/** Sequential: one failed row never stops or hides the others; each row reports its own result. */
export async function saveAll(
  edits: readonly PriceEdit[],
  save: (e: PriceEdit) => Promise<unknown>,
): Promise<SaveResult[]> {
  const out: SaveResult[] = [];
  for (const edit of edits) {
    try {
      await save(edit);
      out.push({ edit, ok: true });
    } catch (e) {
      out.push({ edit, ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return out;
}

export type SeriesPoint = { date: string; paise: number };
/** Dated sale/cost price rows of one kind+level → step points (one per change), oldest first. */
export function priceSeries(
  history: readonly DeskPrice[],
  kind: string,
  level: Level,
): SeriesPoint[] {
  const byDate = new Map<string, number>();
  // Full timestamp order, so a second change on the same day wins (one point per day).
  for (const p of history
    .filter((h) => h.kind === kind && h.unit_level === level && h.effective_from)
    .sort((a, b) => a.effective_from!.localeCompare(b.effective_from!)))
    byDate.set(p.effective_from!.slice(0, 10), p.price_paise);
  return [...byDate]
    .map(([date, paise]) => ({ date, paise }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * "Last cost" = the last posted purchase (purchases never update the cost_last price row). An item with a purchase
 * gets one cost row at the bought unit level (converted per level by costAt); an item never bought keeps any
 * hand-set cost_last row.
 */
export function withPurchaseCosts(
  prices: readonly DeskPrice[],
  lastBuys: ReadonlyArray<{ itemId: string; unitLevel: number; unitPricePaise: number }>,
): DeskPrice[] {
  const bought = new Map(lastBuys.map((b) => [b.itemId, b]));
  return [
    ...prices.filter((p) => p.kind !== 'cost_last' || !bought.has(p.item_id)),
    ...lastBuys.map((b) => ({
      item_id: b.itemId,
      kind: 'cost_last',
      unit_level: b.unitLevel,
      price_paise: b.unitPricePaise,
    })),
  ];
}

/** "1 pack = 10 pcs" (and "1 Box = 6 pack = 60 pcs"): how this item's units convert. */
export function unitLine(i: DeskItem): string {
  const lv = levelsOf(i);
  if (lv.length < 2) return `Sold per ${i.unit1}`;
  try {
    const top = smallestUnitsPerTier(units(i), '1');
    if (lv.length === 2) return `1 ${i.unit1} = ${i.conv1} ${i.unit2}`;
    return `1 ${i.unit1} = ${i.conv1} ${i.unit2} = ${top} ${i.unit3}`;
  } catch {
    return `${lv.map((l) => l[1]).join(' / ')}: conversion not set`;
  }
}

/** Prices at the item's other unit levels from one typed price (same price kind). `approx` when rounded to paise. */
export function derivePrices(
  i: DeskItem,
  from: Level,
  paise: number,
): Array<{ level: Level; paise: number; approx: boolean }> {
  const out: Array<{ level: Level; paise: number; approx: boolean }> = [];
  for (const [level] of levelsOf(i)) {
    if (level === from) continue;
    try {
      const p = paiseForTier(units(i), paise, String(from) as UnitTier, String(level) as UnitTier);
      const back = paiseForTier(units(i), p, String(level) as UnitTier, String(from) as UnitTier);
      if (p > 0) out.push({ level, paise: p, approx: back !== paise });
    } catch {
      /* conversion not set: nothing to derive */
    }
  }
  return out;
}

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
