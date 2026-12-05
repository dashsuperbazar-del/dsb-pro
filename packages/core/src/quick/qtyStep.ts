// Line − / + (Calculator 0.0.111 rule C3): step 1 for counted units, 0.5 for kg/l below 2 (1 from 2 up), 50 for g/ml.
// − never makes a quantity zero or negative (0.333 kg stays; use × to remove). Exact decimals, no floats.
import { canonicalQuantity } from '../fixedPoint';

const SCALE = 1_000_000n;
const micros = (q: string): bigint => {
  const [w = '0', f = ''] = canonicalQuantity(q).split('.');
  return BigInt(w) * SCALE + BigInt((f + '000000').slice(0, 6));
};
const text = (m: bigint): string =>
  canonicalQuantity(`${m / SCALE}.${String(m % SCALE).padStart(6, '0')}`);

export function qtyStepMicros(qty: string, unit: string): bigint {
  const u = unit.toLowerCase();
  if (u === 'g' || u === 'ml') return 50n * SCALE;
  if (u === 'kg' || u === 'l') return micros(qty) < 2n * SCALE ? SCALE / 2n : SCALE;
  return SCALE;
}

/** The next quantity for + (dir 1) or − (dir -1), or null when − would reach zero or below. */
export function stepQty(qty: string, unit: string, dir: 1 | -1): string | null {
  const m = micros(qty);
  if (dir === 1) return text(m + qtyStepMicros(qty, unit));
  // going down from 2 kg uses the smaller step (2 → 1.5)
  const step =
    m <= 2n * SCALE && (unit === 'kg' || unit === 'l') ? SCALE / 2n : qtyStepMicros(qty, unit);
  const next = m - step;
  return next > 0n ? text(next) : null;
}
