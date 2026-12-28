import { CLASSES, SIGNS } from './letters';
import type { Piece } from './see';

/** One way to read a figure. `cost` is 0 for the likeliest and grows as the reading gets less likely. */
export type Figure = {
  paise: number;
  cost: number;
  /** Not read: worked out from the quantity and the rate. */
  made?: boolean;
  /** A total: what it looked like, where this is not its likeliest reading. */
  saw?: number;
};

/** What a figure looked like, where the sums of the bill took another reading of it: the owner is told. */
export const retold = (
  f: Figure | null | undefined,
  list: Figure[] | null | undefined,
): { saw?: number } =>
  f && list?.[0] && Math.abs(f.paise - list[0].paise) > 100 ? { saw: list[0].paise } : {};

/** What a letter is when a figure is written there. */
const LIKE: Record<string, string> = {
  o: '0', O: '0', D: '0', Q: '0', l: '1', I: '1', '|': '1', i: '1', '!': '1', ']': '1', '[': '1', z: '2', Z: '2',
  y: '4', Y: '4', A: '4', S: '5', s: '5', b: '6', G: '6', T: '7', B: '8', g: '9', q: '9',
}; // prettier-ignore
const DOT = 10;
/** "263-00", "263=50": by hand the paise often stand behind a dash. */
const DASH = 11;
const NONE = 12;
const MEANS: [number, number][] = [
  [NONE, 1],
  ...[...SIGNS].map((c): [number, number] => {
    if (c >= '0' && c <= '9') return [Number(c), 1];
    if (c === '.') return [DOT, 1];
    if (c === '-' || c === '=' || c === '/') return [DASH, 1];
    const d = LIKE[c];
    return d ? [Number(d), 0.4] : [NONE, 1];
  }),
];

/** The likeliest ways to read a piece (or a part of it) as a figure, best first. */
export function figuresIn(piece: Pick<Piece, 'p' | 'steps'>, from = 0, to = piece.steps): Figure[] {
  type Beam = { s: string; blank: number; sign: number };
  let beams: Beam[] = [{ s: '', blank: 1, sign: 0 }];
  for (let t = Math.max(0, from); t < Math.min(piece.steps, to); t++) {
    const q = new Float64Array(13);
    for (let c = 0; c < CLASSES; c++) {
      const [k, w] = MEANS[c]!;
      q[k]! += piece.p[t * CLASSES + c]! * w;
    }
    const next = new Map<string, Beam>();
    const get = (s: string) => {
      let b = next.get(s);
      if (!b) next.set(s, (b = { s, blank: 0, sign: 0 }));
      return b;
    };
    for (const b of beams) {
      const all = b.blank + b.sign;
      const end = b.s.at(-1);
      const last = !end ? -1 : end === '.' ? DOT : end === '-' ? DASH : Number(end);
      get(b.s).blank += all * q[NONE]!;
      if (last >= 0) get(b.s).sign += b.sign * q[last]!;
      for (let k = 0; k <= DASH; k++) {
        if (q[k]! < 1e-4 || b.s.length > 11) continue;
        get(b.s + (k === DOT ? '.' : k === DASH ? '-' : k)).sign +=
          (k === last ? b.blank : all) * q[k]!;
      }
    }
    beams = [...next.values()].sort((a, b) => b.blank + b.sign - a.blank - a.sign).slice(0, 14);
    const top = beams[0]!.blank + beams[0]!.sign || 1;
    for (const b of beams) {
      b.blank /= top;
      b.sign /= top;
    }
  }
  const best = new Map<number, number>();
  const add = (paise: number, cost: number) => {
    if (paise > 0 && paise <= 1e10 && cost < 7)
      best.set(paise, Math.min(best.get(paise) ?? 9, cost));
  };
  let nought = Infinity;
  for (const b of beams) {
    const cost = -Math.log(b.blank + b.sign);
    const paise = /^-*(\d+)-+(\d\d)-*$/.exec(b.s);
    if (paise) add(Number(paise[1]) * 100 + Number(paise[2]), cost);
    const s = b.s.replaceAll('-', '');
    const m = /^(\d+)(?:\.(\d{0,2}))?$/.exec(s);
    if (m) add(Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0')), cost + (paise ? 1.5 : 0));
    // A dot in a handwritten figure is often only the pen touching the paper.
    if (s.includes('.')) add(Number(s.replaceAll('.', '')) * 100, cost + 1.5);
    if (/^[0.]*0[0.]*$/.test(s)) nought = Math.min(nought, cost);
  }
  const out = [...best].map(([paise, cost]) => ({ paise, cost })).sort((a, b) => a.cost - b.cost);
  const least = out[0]?.cost ?? 0;
  // "00" is the paise of the figure before it, not a badly written 10.
  if (nought < least) return [];
  return out.slice(0, 8).map((f) => ({ ...f, cost: f.cost - least }));
}

/** The figure a word stands for, or null: "1,640-", "₹55/-", "26.30". */
export function plainFigure(text: string): number | null {
  const t = text
    .replace(/^(?:₹|rs\.?)/i, '')
    .replace(/[-=~_/|.,]+$/, '')
    .replaceAll(',', '');
  return /^\d{1,8}(?:\.\d{1,3})?$/.test(t) ? Number(t) : null;
}

const SMALL =
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(
    ' ',
  );
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
/** "Rupees Seventeen Thousand Three Hundred Forty Only": the bill's total in words, in rupees. */
export function rupeesInWords(line: string): number | null {
  const words =
    line
      .toLowerCase()
      .replace(/fourty/g, 'forty')
      .match(/[a-z]+/g) ?? [];
  let sum = 0;
  let part = 0;
  let any = 0;
  for (const w of words) {
    if (w === 'paise' || w === 'paisa') return null;
    const n = SMALL.indexOf(w);
    const t = TENS.indexOf(w);
    if (n >= 0) part += n;
    else if (t >= 0) part += (t + 2) * 10;
    else if (w === 'hundred') part = (part || 1) * 100;
    else if (w === 'thousand' || w === 'lakh' || w === 'lac' || w === 'lakhs') {
      sum += (part || 1) * (w === 'thousand' ? 1000 : 100000);
      part = 0;
    } else if (any && w !== 'and' && w !== 'rupees' && w !== 'only') return null;
    else continue;
    any++;
  }
  return any >= 2 ? sum + part : null;
}
