// Cost and margin per unit level. One place, so buy-unit ≠ sale-unit can never give a wrong profit %.
import { multiplyPaiseByRatio } from '../fixedPoint';
import { smallestUnitsPerTier, type UnitLike, type UnitTier } from '../units';

/** Convert a price/cost known for one unit level to another level of the same item. */
export function paiseForTier(
  item: UnitLike,
  paise: number,
  fromTier: UnitTier,
  toTier: UnitTier,
): number {
  if (fromTier === toTier) return paise;
  return multiplyPaiseByRatio(
    paise,
    [smallestUnitsPerTier(item, toTier)],
    [smallestUnitsPerTier(item, fromTier)],
  );
}

/** Profit as % of SALE price, in basis points (2500 = 25%). null when it cannot be computed. */
export function marginBp(salePaise: number, costPaise: number): number | null {
  if (!(salePaise > 0) || !(costPaise >= 0)) return null;
  return Math.round(((salePaise - costPaise) * 10000) / salePaise);
}
/** Profit as % of COST (markup), in basis points. */
export function markupBp(salePaise: number, costPaise: number): number | null {
  if (!(costPaise > 0) || !(salePaise >= 0)) return null;
  return Math.round(((salePaise - costPaise) * 10000) / costPaise);
}
export const isBelowCost = (salePaise: number, costPaise: number | null | undefined) =>
  costPaise != null && costPaise > 0 && salePaise < costPaise;
