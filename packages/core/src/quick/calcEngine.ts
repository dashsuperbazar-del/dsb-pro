// Calculator engine (pure). Exact rationals; × ÷ before + −; shop-calculator percent rules.
import {
  add,
  div,
  formatRational,
  isZero,
  mul,
  parseRational,
  rat,
  sub,
  ZERO,
  type Grouping,
  type Rational,
} from './rational';

export type Op = '+' | '-' | '×' | '÷';
export type CalcState = {
  /** Completed operands and operators, e.g. [12, '+', 3, '×']. */
  terms: Array<Rational | Op>;
  /** Number being typed ('' = none). */
  entry: string;
  /** Exact value placed on the display by MR or % (next digit starts fresh). Wins over `entry`. */
  recalled: Rational | null;
  /** Last result after '=' (next digit starts fresh, next op continues from it). */
  result: Rational | null;
  memory: Rational;
  error: string | null;
  /** History of finished calculations: "12+3×2" → 18. */
  history: Array<{ expr: string; value: Rational }>;
};
export type CalcKey =
  | { k: 'digit'; d: string } // '0'-'9' or '00'
  | { k: 'dot' }
  | { k: 'back' }
  | { k: 'clear' }
  | { k: 'op'; op: Op }
  | { k: 'percent' }
  | { k: 'equals' }
  | { k: 'gst'; rateBp: number; mode: 'add' | 'remove' }
  | { k: 'mc' }
  | { k: 'mr' }
  | { k: 'mplus' }
  | { k: 'mminus' };

const MAX_DIGITS = 15;
const HISTORY_MAX = 100;
const HUNDRED = rat(100n);

export function initialCalc(): CalcState {
  return {
    terms: [],
    entry: '',
    recalled: null,
    result: null,
    memory: ZERO,
    error: null,
    history: [],
  };
}
const isOp = (t: Rational | Op): t is Op => typeof t === 'string';

/** Evaluate terms (must end with a number) with precedence. */
export function evaluate(terms: Array<Rational | Op>): Rational {
  const sums: Array<Rational | Op> = [];
  let acc: Rational | null = null;
  let pending: Op | null = null;
  for (const t of terms) {
    if (isOp(t)) {
      if (t === '×' || t === '÷') pending = t;
      else {
        if (acc) sums.push(acc);
        sums.push(t);
        acc = null;
        pending = null;
      }
    } else if (acc && pending) {
      if (pending === '÷' && isZero(t)) throw new Error('Cannot divide by 0');
      acc = pending === '×' ? mul(acc, t) : div(acc, t);
      pending = null;
    } else acc = t;
  }
  if (acc) sums.push(acc);
  let total: Rational = ZERO;
  let sign: Op = '+';
  for (const t of sums) {
    if (isOp(t)) sign = t;
    else total = sign === '-' ? sub(total, t) : add(total, t);
  }
  return total;
}

function current(s: CalcState): Rational | null {
  if (s.recalled) return s.recalled;
  if (s.entry !== '' && s.entry !== '.') return parseRational(s.entry);
  return null;
}
/** The number shown on the display. */
export function displayValue(s: CalcState): Rational {
  const c = current(s);
  if (c) return c;
  if (s.result && s.terms.length === 0) return s.result;
  const nums = s.terms.filter((t): t is Rational => !isOp(t));
  return nums[nums.length - 1] ?? ZERO;
}
export function exprText(terms: Array<Rational | Op>, g: Grouping = 'none'): string {
  return terms.map((t) => (isOp(t) ? (t === '-' ? '−' : t) : formatRational(t, 8, g))).join('');
}

export function pressCalc(s: CalcState, key: CalcKey): CalcState {
  try {
    return step(
      s.error ? { ...s, error: null, entry: '', recalled: null, terms: [], result: null } : s,
      key,
    );
  } catch (e) {
    return {
      ...s,
      error: e instanceof Error ? e.message : 'Error',
      entry: '',
      recalled: null,
      terms: [],
      result: null,
    };
  }
}

function step(s: CalcState, key: CalcKey): CalcState {
  switch (key.k) {
    case 'digit': {
      if (!/^(\d|00)$/.test(key.d)) return s;
      const base = fresh(s);
      if (base.entry.replace('.', '').length + key.d.length > MAX_DIGITS) return base;
      let e = base.entry === '0' ? '' : base.entry;
      e = e + key.d;
      if (/^0+$/.test(e)) e = '0';
      return { ...base, entry: e };
    }
    case 'dot': {
      const base = fresh(s);
      if (base.entry.includes('.')) return base;
      return { ...base, entry: (base.entry || '0') + '.' };
    }
    case 'back':
      return s.recalled ? { ...s, recalled: null } : { ...s, entry: s.entry.slice(0, -1) };
    case 'clear':
      return s.entry !== '' || s.recalled
        ? { ...s, entry: '', recalled: null }
        : { ...s, terms: [], result: null };
    case 'op': {
      const c = current(s);
      if (c) return { ...s, terms: [...s.terms, c, key.op], entry: '', recalled: null };
      if (s.terms.length && isOp(s.terms[s.terms.length - 1]!)) {
        return { ...s, terms: [...s.terms.slice(0, -1), key.op] };
      }
      if (s.result) return { ...s, terms: [s.result, key.op], result: null };
      return { ...s, terms: [ZERO, key.op] };
    }
    case 'percent': {
      const c = current(s) ?? (s.result && s.terms.length === 0 ? s.result : null);
      if (!c) return s;
      const last = s.terms[s.terms.length - 1];
      let v = div(c, HUNDRED);
      if (last === '+' || last === '-') {
        // "200 + 10%" = 200 + 20: percent of the running total before the sign.
        v = mul(evaluate(s.terms.slice(0, -1)), v);
      }
      return { ...s, entry: '', recalled: v, result: null };
    }
    case 'equals': {
      const c = current(s);
      const terms = c
        ? [...s.terms, c]
        : s.terms.length && isOp(s.terms[s.terms.length - 1]!)
          ? s.terms.slice(0, -1)
          : s.terms;
      if (terms.length === 0) return s;
      const value = evaluate(terms);
      const history =
        terms.length > 1
          ? [{ expr: exprText(terms), value }, ...s.history].slice(0, HISTORY_MAX)
          : s.history;
      return { ...s, terms: [], entry: '', recalled: null, result: value, history };
    }
    case 'gst': {
      if (!Number.isInteger(key.rateBp) || key.rateBp < 0 || key.rateBp > 10000) return s;
      const base = equalsValue(s);
      const f = rat(10000n + BigInt(key.rateBp), 10000n);
      const value = key.mode === 'add' ? mul(base, f) : div(base, f);
      return { ...s, terms: [], entry: '', recalled: null, result: value };
    }
    case 'mc':
      return { ...s, memory: ZERO };
    case 'mr':
      return { ...s, entry: '', recalled: s.memory, result: null };
    case 'mplus':
      return { ...s, memory: add(s.memory, equalsValue(s)) };
    case 'mminus':
      return { ...s, memory: sub(s.memory, equalsValue(s)) };
  }
}

/** A digit or dot after '=', MR or % starts a new number. */
function fresh(s: CalcState): CalcState {
  if (s.recalled) return { ...s, recalled: null, entry: '' };
  if (s.result && s.terms.length === 0 && s.entry === '') return { ...s, result: null };
  return s;
}

function equalsValue(s: CalcState): Rational {
  const c = current(s);
  const terms = c
    ? [...s.terms, c]
    : s.terms.length && isOp(s.terms[s.terms.length - 1]!)
      ? s.terms.slice(0, -1)
      : s.terms;
  if (terms.length) return evaluate(terms);
  return s.result ?? ZERO;
}

// ---- Tape (running Add / Sub list with undo) ---------------------------------------------------
export type TapeEntry = { sign: 1 | -1; value: Rational };
export function tapeTotal(tape: readonly TapeEntry[]): Rational {
  return tape.reduce<Rational>((t, e) => (e.sign === 1 ? add(t, e.value) : sub(t, e.value)), ZERO);
}
export function tapePush(tape: readonly TapeEntry[], sign: 1 | -1, value: Rational): TapeEntry[] {
  return isZero(value) ? [...tape] : [...tape, { sign, value }];
}
export function tapeUndo(tape: readonly TapeEntry[]): TapeEntry[] {
  return tape.slice(0, -1);
}
