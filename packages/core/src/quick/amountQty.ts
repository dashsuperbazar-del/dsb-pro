// "₹20 of rice": quantity at the item's rate, rounded DOWN to the unit's step, so the line never exceeds the amount.
import { quantityTimesPaise } from '../fixedPoint';
import { normalizeUnitWord } from './quickEntry';

/** Decimal places the quantity may have for this selling unit: kg/l → 3 (1 g / 1 ml), everything else → 0. */
export function unitStepPlaces(unitName: string): 0 | 3 {
  const u = normalizeUnitWord(unitName) ?? (unitName.trim().toLowerCase() === 'lt' ? 'l' : null);
  return u === 'kg' || u === 'l' ? 3 : 0;
}

export type AmountQty = { qty: string; linePaise: number };

/** null when the amount buys less than one step. */
export function qtyForAmount(
  amountPaise: number,
  unitPricePaise: number,
  unitName: string,
): AmountQty | null {
  if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) return null;
  if (!Number.isSafeInteger(unitPricePaise) || unitPricePaise <= 0) return null;
  const places = unitStepPlaces(unitName);
  const scale = 10n ** BigInt(places);
  const steps = (BigInt(amountPaise) * scale) / BigInt(unitPricePaise); // floor
  if (steps <= 0n) return null;
  const whole = steps / scale;
  const frac = places ? (steps % scale).toString().padStart(places, '0').replace(/0+$/, '') : '';
  const qty = frac ? `${whole}.${frac}` : `${whole}`;
  const linePaise = quantityTimesPaise(qty, unitPricePaise);
  if (linePaise > amountPaise) throw new Error('invariant: amount line exceeds amount');
  return { qty, linePaise };
}
