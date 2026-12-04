// Exact rational numbers (BigInt) for the calculator: no float error ever reaches a bill.
export type Rational = { n: bigint; d: bigint };

const abs = (v: bigint) => (v < 0n ? -v : v);
function gcd(a: bigint, b: bigint): bigint {
  a = abs(a);
  b = abs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1n;
}
export function rat(n: bigint, d = 1n): Rational {
  if (d === 0n) throw new Error('division by zero');
  if (d < 0n) [n, d] = [-n, -d];
  const g = gcd(n, d);
  return { n: n / g, d: d / g };
}
export const ZERO = rat(0n);
export const add = (a: Rational, b: Rational) => rat(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Rational, b: Rational) => rat(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a: Rational, b: Rational) => rat(a.n * b.n, a.d * b.d);
export const div = (a: Rational, b: Rational) => rat(a.n * b.d, a.d * b.n);
export const isZero = (a: Rational) => a.n === 0n;

/** "12.50" → 25/2. Plain decimals only. */
export function parseRational(text: string): Rational {
  const t = text.trim();
  if (!/^-?\d+(\.\d*)?$|^-?\.\d+$/.test(t)) throw new Error('not a number');
  const neg = t.startsWith('-');
  const [w = '', f = ''] = t.replace('-', '').split('.');
  const scale = 10n ** BigInt(f.length);
  const v = BigInt(w || '0') * scale + BigInt(f || '0');
  return rat(neg ? -v : v, scale);
}

/** Round half away from zero to `places` decimals, as a bigint scaled by 10^places. */
export function roundScaled(a: Rational, places: number): bigint {
  const s = 10n ** BigInt(places);
  const num = abs(a.n) * s;
  const q = num / a.d;
  const r = num % a.d;
  const v = r * 2n >= a.d ? q + 1n : q;
  return a.n < 0n ? -v : v;
}

/** Whole paise (half away from zero). Throws when out of safe range. */
export function toPaise(a: Rational): number {
  const v = roundScaled(a, 2);
  if (abs(v) > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('amount too large');
  return Number(v);
}

export type Grouping = 'in' | 'intl' | 'none';
function group(int: string, g: Grouping): string {
  if (g === 'none' || int.length <= 3) return int;
  const last3 = int.slice(-3);
  const rest = int.slice(0, -3);
  const re = g === 'in' ? /\B(?=(\d{2})+(?!\d))/g : /\B(?=(\d{3})+(?!\d))/g;
  return `${rest.replace(re, ',')},${last3}`;
}
/** Display text: at most `maxPlaces` decimals, trailing zeros trimmed. */
export function formatRational(a: Rational, maxPlaces = 8, g: Grouping = 'in'): string {
  const v = roundScaled(a, maxPlaces);
  const neg = v < 0n;
  const s = abs(v)
    .toString()
    .padStart(maxPlaces + 1, '0');
  const int = s.slice(0, s.length - maxPlaces);
  const frac = maxPlaces ? s.slice(-maxPlaces).replace(/0+$/, '') : '';
  return `${neg ? '-' : ''}${group(int, g)}${frac ? `.${frac}` : ''}`;
}
