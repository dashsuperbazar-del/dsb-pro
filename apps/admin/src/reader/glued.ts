import { figuresIn, type Figure } from './figures';
import type { Row, Word } from './rows';

/** A figure, and where in the row it was read: word `at`, from its letter `cut` on. */
export type Seen = Figure & {
  at: number;
  cut: number;
  tail?: boolean;
  /** The word it was taken from, where all of it could be the figure as well. */
  word?: string;
  /** "1,25000": a lakh whose second comma was not read, or 1,250.00 without its dot. */
  either?: boolean;
};

/** Part of a word: its letters from `a` up to `b`. */
export function partOf(w: Word, a: number, b = w.text.length): Word {
  const { piece, first } = w;
  // Between two letters, in the middle.
  const edge = (i: number) => ((piece.at[first + i - 1] ?? 0) + (piece.at[first + i] ?? 1)) / 2;
  const step = (i: number) => Math.round(edge(i) * piece.steps);
  const x = (i: number) =>
    piece.cx - (piece.w / 2) * Math.cos(piece.a) + edge(i) * piece.w * Math.cos(piece.a);
  return {
    piece,
    first: first + a,
    text: w.text.slice(a, b),
    x0: a > 0 ? x(a) : w.x0,
    x1: b < w.text.length ? x(b) : w.x1,
    from: a > 0 ? step(a) : w.from,
    to: b < w.text.length ? step(b) : w.to,
  };
}

const DAY = 864e5;
/** "28/12", "28/12126", "281/12/26": the day a word stands for, its strokes read as ones. Only a day of the last weeks:
 * any other is more likely a figure, or a day that was misread. `said`: the word "Date" stands in the row. */
export function dayOf(text: string, today: string, said = false): string | null {
  const t = text.replace(/^[^\d]+|[^\d]+$/g, '');
  if (!/^\d[\d/|.-]*\d$/.test(t) || !(/\d[/|]\d/.test(t) || /^\d{8}$/.test(t) || said)) return null;
  const now = Date.parse(today);
  const found: { day: string; ones: number }[] = [];
  const marks = ['[/|.-]', '1', '[/|.-]1', '1[/|.-]'];
  for (const a of marks)
    for (const b of ['', ...marks])
      for (const y of b ? ['\\d{4}', '\\d\\d'] : ['']) {
        const g = new RegExp(`^(\\d\\d?)${a}(\\d\\d?)${b}(${y})$`).exec(t);
        if (!g) continue;
        const year = y ? Number(g[3]) + (g[3]!.length < 4 ? 2000 : 0) : Number(today.slice(0, 4));
        // Without a year it is the last such day.
        for (const back of y ? [0] : [0, 1]) {
          const day = `${year - back}-${g[2]!.padStart(2, '0')}-${g[1]!.padStart(2, '0')}`;
          const at = Date.parse(day);
          if (!Number.isFinite(at) || new Date(at).toISOString().slice(0, 10) !== day) continue;
          if (at <= now && at >= now - 45 * DAY)
            found.push({ day, ones: (a + b).replace(/[^1]/g, '').length });
        }
      }
  found.sort((a, b) => a.ones - b.ones);
  return found[0] && !found.some((f) => f.ones === found[0]!.ones && f.day !== found[0]!.day)
    ? found[0].day
    : null;
}
/** The word "Date" in it. */
export const saysDate = (row: Row) => /\bda?te?d?\b/i.test(row.text);

/** A letter that is a badly read figure when figures stand beside it. */
const D = '[\\doOyYSsIlzZbBgqAD]';
/** What stands before the amount in the same word: "6D.", "2Br.", "850/-", "16009-". */
const FRONT = new RegExp(`^(.*(?:[a-z][-=~.:_>]+|\\d/[-=~]+|\\d{2}[-=~]+|\\d[-=~]+(?=\\d{4})))(\\d${D}*(?:[.,]${D}+)*)$`, 'i'); // prettier-ignore
/** "28,840200": what follows the thousands is "=00". */
export const THOUSANDS = /^(\d{1,3}(?:,\d\d)*,\d{3})\d?(\d\d)$/;

/** "1,25000". */
const LAKH = /^\d,\d{5}$/;

const digitsIn = (t: string) => t.replace(/\D/g, '');
/** Where the amount stands in a word that has more in it. */
function amountOf(text: string): { a: number; b: number; paise: number } | null {
  // "4500-w", "1860-2": noughts written as one stroke.
  let b =
    /^(.*(?:\d{3}[-=~]+\d|\d\d[-=~]+[a-z])[.'"]?)$/i.exec(text)?.[1]!.replace(/[-=~]+\w\W*$/, '')
      .length ?? text.length;
  let t = text.slice(0, b);
  let a = 0;
  const front = FRONT.exec(t);
  // "263-00": the paise. "2Br.72": an amount.
  if (
    front &&
    !/^0+$/.test(front[2]!) &&
    digitsIn(front[2]!).length >= (/(?:[a-z]\W*|\/-)$/i.test(front[1]!) ? 2 : 3)
  ) {
    a = front[1]!.length;
    t = front[2]!;
  }
  // "Rs3400": the "s" is no 5.
  const rs = a ? null : /^\W*(?:rs\.?|₹)\s?(?=\d)/i.exec(t);
  if (rs) {
    a = rs[0].length;
    t = t.slice(a);
  }
  let paise = 0;
  const more = LAKH.test(t) ? null : THOUSANDS.exec(t);
  if (more) {
    b = a + more[1]!.length;
    paise = Number(more[2]);
  }
  return a || b < text.length ? { a, b, paise } : null;
}

/** The ways to read a figure when something before it was taken for a part of it: "8928840" for 28840. With one figure
 * too many it is not said: a "1" lost in a line and in the total would add up as well. Nor below a thousand: a line of
 * 10,000 that was not read leaves 700 of 10,700. */
export function tailsOf(f: Figure, cost: number): Figure[] {
  const all = String(Math.floor(f.paise / 100));
  const out: Figure[] = [];
  for (let i = 2; i <= all.length - 4; i++)
    if (all[i] !== '0') out.push({ paise: Number(all.slice(i)) * 100 + (f.paise % 100), cost });
  return out;
}

/** The figure a word of a row stands for, best reading first. */
export function readFigure(row: Row, i: number, least = 2): Seen[] {
  const w = row.words[i]!;
  // "34x325": a count and a rate.
  if (/\d\s?[x×*]\s?\d/i.test(w.text)) return [];
  const part = amountOf(w.text);
  const own = part ? partOf(w, part.a, part.b) : w;
  const digits = digitsIn(own.text).length;
  if (digits < least || digits * 2 < own.text.replace(/[-=~_/.,₹]/g, '').length) return [];
  // "12, 980": the thousands stand in the word before.
  const last = row.words[i - 1];
  const front =
    digits === 3 && !part?.a && last && w.x0 - last.x1 < w.piece.h * 1.6
      ? /^\D?(\d{1,3}(?:,\d\d)*),$/.exec(last.text)?.[1]
      : '';
  const more = (part?.paise ?? 0) + Number(digitsIn(front ?? '')) * 1e5;
  const list = figuresIn(own.piece, own.from, own.to)
    .filter((f) => f.paise >= (front ? 0 : 100))
    .map((f) => ({ ...f, paise: f.paise + more, at: front ? i - 1 : i, cut: part?.a ?? 0 }));
  // "Soap 12, 980": a comma behind the count, for once.
  if (front)
    list.push(...list.slice(0, 1).map((f) => ({ ...f, paise: f.paise % 1e5, cost: 1.8, at: i })));
  // "1-2560" can be 12,560 all the same: only what the lines add up to can say it.
  const whole = part && /^[\d.,=~-]+$/.test(w.text) ? figuresIn(w.piece, w.from, w.to)[0] : null;
  if (whole && list[0] && whole.paise !== list[0].paise) {
    list.splice(1, 0, { paise: whole.paise, cost: 1.8, at: i, cut: 0 });
    return list.map((f) => ({ ...f, word: w.text }));
  }
  if (list[0] && LAKH.test(own.text.replace(/\W+$/, ''))) {
    list.splice(1, 0, { ...list[0], paise: list[0].paise / 100, cost: 1 });
    return list.map((f) => ({ ...f, word: w.text, either: true }));
  }
  return list;
}
