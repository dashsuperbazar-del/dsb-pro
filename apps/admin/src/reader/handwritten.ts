import { figuresIn, plainFigure, type Figure } from './figures';
import {
  billTotal,
  extraOf,
  isCarried,
  isTotal,
  maybeGoods,
  onlyFootWords,
  paiseAt,
  totalsOf,
} from './foot';
import type { Pack } from './packs';
import type { Row, Word } from './rows';
import { NEAR, settle } from './sums';

/** One line of goods, before anything is known about the item. Money in paise. */
export type Goods = {
  row: Row;
  /** What stands before the figures. */
  name: string;
  amount: number | null;
  /** The figures between the name and the amount, as written, and how sure they were. */
  middle: Word[];
  qty: number | null;
  /** Goods that came free, on top of `qty`. */
  free?: number;
  rate: number | null;
  /** The whole quantity that the rate and the amount give, tax and discount beside them counted. */
  worked?: number;
  unit: string;
  /** The amount before tax, where the bill puts the tax on top. */
  net?: number;
  /** Counted in packs, priced by weight. */
  pack?: Pack;
  /** The count and the rate as the paper writes them, when they are not in `middle`. */
  written?: string;
  /** Quantity × rate gives the amount. */
  checked: boolean;
  /** The amount is quantity × rate, though the bill was read otherwise. */
  doubt?: boolean;
  /** How sure the name was read, 0 to 1. */
  sure: number;
};
export type Sheet = {
  goods: Goods[];
  /** The rows above the goods: who it is from, the date, the number. */
  head: Row[];
  /** What stands below them. */
  foot: Row[];
  /** Rows among and under the goods that are none, and the owner should know of: freight, an old balance. */
  extras: Row[];
  /** Rows that may be goods, but nothing on them could be used. */
  missed: Row[];
  total: number | null;
  /** What the pages before the last one come to, each with a total of its own. */
  before?: number;
  /** The lines add up to the total. */
  adds: boolean;
  /** GST that stands beside or under the goods was put on every line: each its own rate, or one for all. */
  taxed?: number | 'each';
  /** The rows that hold the date and the number of this bill, and the number itself, where others stand on the photo. */
  day?: Row[];
  no?: string;
  /** Goods given back: a credit note or a return, no purchase. */
  back?: boolean;
  /** The numbers of the other bills on the photo ('' when not read). */
  others?: string[];
};

/** The figure a line ends with: the last word that can be one. A stray mark may stand after it. */
function amountIn(row: Row, paise = 0): { at: number; list: Figure[] } | null {
  for (let i = row.words.length - 1; i >= Math.max(0, row.words.length - 3); i--) {
    const w = row.words[i]!;
    const digits = w.text.replace(/\D/g, '').length;
    if (digits < 2 || digits * 2 < w.text.replace(/[-=~_/.,₹]/g, '').length) continue;
    if (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(w.text)) return null;
    if (paiseAt(row, i)) continue;
    const list = figuresIn(w.piece, w.from, w.to).filter((f) => f.paise >= 100);
    if (list.length)
      return { at: i, list: paise ? list.map((f) => ({ ...f, paise: f.paise + paise })) : list };
  }
  return null;
}

/** A cash memo has a column for the rupees and one for the paise: "263 | 50". So it is when the figures left of the last
 * ones add up to the one in the total row. Gives what the amount of each row is without its paise, and those. */
function apart(rows: Row[]): ({ row: Row; paise: number } | null)[] | null {
  const pairs = rows.map((row) => {
    const i = row.words.findLastIndex((w) => /\d/.test(w.text));
    const cents = /^\W*(\d\d)\W*$/.exec(row.words[i]?.text ?? '')?.[1];
    const whole = cents && i > 0 ? plainFigure(row.words[i - 1]!.text) : null;
    return whole !== null && Number.isInteger(whole)
      ? {
          row: {
            ...row,
            words: row.words.slice(0, i),
            text: row.words
              .slice(0, i)
              .map((w) => w.text)
              .join(' '),
          },
          paise: Number(cents),
          whole,
        }
      : null;
  });
  const t = rows.findIndex((r, i) => pairs[i] && isTotal(r));
  const above = pairs.slice(0, Math.max(0, t)).filter((p) => p !== null);
  const sum = above.reduce((n, p) => n + p.whole, 0);
  if (above.length < 2 || pairs[t]!.whole < sum || pairs[t]!.whole > sum + above.length)
    return null;
  return pairs;
}

/** Splits what stands before the amount into a name and its figures. */
function parts(row: Row, at: number): Pick<Goods, 'name' | 'middle' | 'sure'> {
  const before = row.words.slice(0, at);
  // The name ends with the last word that holds two letters side by side and is not a unit after a figure.
  let end = 0;
  before.forEach((w, i) => {
    if (/[a-z]{2}/i.test(w.text) && !(i > 0 && /\d/.test(before[i - 1]!.text) && isUnit(w.text)))
      end = i + 1;
  });
  const name = before.slice(0, Math.max(end, before.length ? 1 : 0));
  return {
    name: name.map((w) => w.text).join(' '),
    middle: before.slice(name.length),
    sure: name.length ? Math.min(...name.map((w) => w.piece.sure)) : 0,
  };
}

const UNITS =
  /^(kgs?|gms?|g|ltrs?|l|ml|pcs?|p|pkts?|packets?|packs?|dzn?|doz|dozens?|ctns?|cartons?|box|bx|bags?|bori|cases?|peti|bundles?|bdl|jars?|sets?|tins?|btls?|bottles?|nos?|strips?)\.?$/i;
export const isUnit = (t: string) => UNITS.test(t);

const HEAD =
  /\b(date|dt|no|bill|inv\w*|memo|ph\w*|mob\w*|gst\w*|m\/s|to|road|dist|pin)\b|\d[-/.]\d{1,2}[-/.]\d|\d{6}/i;
/** Reads a bill without a table: names on the left, amounts on the right, the total under them. */
export function handwritten(read: Row[]): Sheet {
  const pairs = apart(read);
  const rows = read.map((r, i) => pairs?.[i]?.row ?? r);
  const cand = rows.map((r, i) => amountIn(r, pairs?.[i]?.paise));
  const extra = rows.map(extraOf);
  const total = totalsOf(rows);
  // A name, and something that may be its size or its count.
  const named = (i: number) =>
    /[a-z]{3}/i.test(rows[i]!.text) && /\d/.test(rows[i]!.text) && !extra[i] && !total[i];
  // "C/F", "B/F" and a sum without a word below what it sums up: no goods.
  const carried = rows.map(isCarried);
  // Goods go on below it: a name, a size or a count, and an amount. "Ramu 500" under the total is a note.
  const more = (k: number) =>
    rows.some(
      (r, i) =>
        i > k && !!cand[i] && maybeGoods(r) && r.words.filter((w) => /\d/.test(w.text)).length > 1,
    );
  /** Looks more like the sum so far than like goods, though a figure above it does not fit. */
  const maybe: number[] = [];
  /** Left out as the sum so far, though it is not that to the rupee: the owner is told. */
  const loose: boolean[] = [];
  let run = 0;
  let of = 0;
  rows.forEach((r, i) => {
    const paise = cand[i]?.list[0]!.paise ?? 0;
    if (!paise || extra[i] || total[i] || carried[i]) return;
    // "10x2 1900" goes on with the name above it.
    if (/[a-z]{2}/i.test(r.text) || r.words.filter((w) => /\d/.test(w.text)).length > 1) {
      run += paise;
      of++;
    } else if (of > 1 && Math.abs(paise - run) <= NEAR) carried[i] = true;
    // One of the figures above it was read a little wrong, or not at all.
    else if (of > 1 && Math.abs(paise / run - 1) <= 0.02 && more(i)) carried[i] = loose[i] = true;
    else if (of > 1 && Math.abs(paise / run - 1) <= 0.3 && more(i)) maybe.push(i);
  });
  type Way = {
    from: number;
    to: number;
    cost: number;
    picks: Figure[];
    total: Figure;
    use: number[];
  };
  let best = null as Way | null;
  const seek = () => {
    for (let k = 1; k < rows.length; k++) {
      const sum = cand[k];
      // A line with a name is goods: two others can add up to it by chance.
      if (!sum || (!total[k] && /[a-z]{3}/i.test(rows[k]!.text) && !onlyFootWords(rows[k]!.text)))
        continue;
      // "250 x1 26": a count is in it.
      if (!total[k] && /(?:^|[\s\d])[x×*]\s?\d/i.test(rows[k]!.text)) continue;
      // What is owed or was paid is no total of goods, nor is the sum of the first few of them.
      if (/old|paid/.test(extra[k] ?? '') || (carried[k] && more(k))) continue;
      // Walks up from the total. Rows without a figure belong to the line above or below them.
      const use: number[] = [];
      for (let s = k - 1; s >= 0 && use.length < 40; s--) {
        if (!cand[s] || carried[s]) continue;
        if (total[s]) break;
        use.unshift(s);
        const lines = use.map((i) => {
          const list = cand[i]!.list.slice(0, 5);
          return /less|paid/.test(extra[i] ?? '')
            ? list.map((f) => ({ ...f, paise: -f.paise }))
            : list;
        });
        const way = settle(lines, sum.list.slice(0, 5));
        if (!way || !use.some((i) => !extra[i] && /[a-z]{2}/i.test(rows[i]!.text))) continue;
        // One line and its total: when they differ, either of the two can be the wrong one.
        if (way.total.cost > 3 || (use.length === 1 && way.cost > 2)) continue;
        // Goods go on below a sum without a word: the sum so far, also when a figure above it was read wrongly first.
        if (!total[k] && use.length > 1 && more(k)) {
          carried[k] = true;
          break;
        }
        const cost = way.cost - 0.9 * use.length;
        if (!best || cost < best.cost)
          best = { from: s, to: k, cost, picks: way.picks, total: way.total, use: [...use] };
      }
    }
  };
  seek();
  // It is the sum so far only when the rest adds up without it. Else it is an amount whose name was not read: asked for.
  if (!best && maybe.length) {
    maybe.forEach((i) => (carried[i] = loose[i] = true));
    seek();
    if (!best) maybe.forEach((i) => (carried[i] = loose[i] = false));
  }
  // One line and the same figure below it is no proof: it can be a phone number written twice.
  if (best && best.use.length === 1 && !total[best.to] && cand.filter(Boolean).length > 3)
    best = null;

  const wide = Math.max(1, ...rows.map((r) => r.right));
  const beside = (i: number, k: number) =>
    !!cand[i] &&
    !!cand[k] &&
    Math.abs(rows[i]!.words[cand[i]!.at]!.x1 - rows[k]!.words[cand[k]!.at]!.x1) < wide * 0.14;
  const make = (i: number, amount: number | null): Goods => ({
    row: rows[i]!,
    ...parts(rows[i]!, amount === null ? rows[i]!.words.length : cand[i]!.at),
    amount,
    qty: null,
    rate: null,
    unit: '',
    checked: false,
  });
  const sheet = (use: number[], goods: Goods[], from: number, end: number, sum: number | null) => {
    const adds =
      sum !== null && Math.abs(goods.reduce((n, g) => n + (g.amount ?? 0), 0) - sum) <= NEAR;
    return {
      goods,
      head: rows.slice(0, from),
      foot: rows.slice(end + 1),
      extras: rows.filter((_, i) => i >= from && i !== end && extra[i]),
      missed: rows.filter((r, i) => {
        if (loose[i] && i < end) return true;
        if (i >= end || use.includes(i) || extra[i] || total[i] || carried[i]) return false;
        if (!/[a-z]{3}/i.test(r.text)) return false;
        // More lines with an amount in the same column, above the ones that add up.
        if (i < from && beside(i, end) && !HEAD.test(r.text)) return true;
        // Where the lines add up, a name alone is the rest of the one above it.
        const counts = r.words.filter((w) => /\d/.test(w.text)).length;
        if (adds)
          return named(i) && (i > from || (i === from - 1 && counts > 1 && !HEAD.test(r.text)));
        // Right above the first line there may be one whose amount could not be read, or the date and the number.
        return i > from || (i === from - 1 && !HEAD.test(r.text));
      }),
      total: sum,
      adds,
    };
  };
  if (best) {
    const { from, to, picks, use } = best;
    const goods = use.flatMap((i, n) => (extra[i] ? [] : [make(i, picks[n]!.paise)]));
    // An old balance or a payment among the goods is in that total, and is no part of this bill.
    const later = use.reduce(
      (n, i, k) => (/old|paid/.test(extra[i] ?? '') ? n + picks[k]!.paise : n),
      0,
    );
    let sum = best.total.paise - later;
    let end = to;
    // "19663", "1880", "21543": what stands between two sums without a word is asked for, as a line of its own.
    const bare = (i: number) =>
      !!cand[i] && !total[i] && !/[a-z]{2}/i.test(rows[i]!.text) && rows[i]!.words.length === 1;
    const between: number[] = [];
    for (let i = to + 1; !total[to] && i < rows.length && bare(i); i++) {
      const paise = cand[i]!.list[0]!.paise;
      const more = between.reduce((n, k) => n + cand[k]!.list[0]!.paise, 0);
      if (between.length && Math.abs(best.total.paise + more - paise) <= NEAR) {
        goods.push(...between.map((k) => make(k, cand[k]!.list[0]!.paise)));
        use.push(...between);
        sum = paise - later;
        end = i;
        break;
      }
      between.push(i);
    }
    return sheet(use, goods, from, end, billTotal(sum, sum, rows.slice(end + 1), null));
  }
  // Nothing adds up. The amounts stand in one column at the right; the total is the row that says so, or the biggest
  // figure without a name, below the others.
  const right = cand.flatMap((c, i) => (c ? [rows[i]!.words[c.at]!.x1] : [])).sort((a, b) => a - b);
  const edge = right[Math.floor(right.length * 0.6)] ?? 0;
  const inColumn = cand.map(
    (c, i) => !!c && Math.abs(rows[i]!.words[c.at]!.x1 - edge) < wide * 0.14,
  );
  let end = rows.findIndex((_, i) => inColumn[i] && i > 0 && total[i]);
  if (end < 0) {
    const most = Math.max(0, ...cand.map((c, i) => (inColumn[i] ? c!.list[0]!.paise : 0)));
    end = rows.findIndex(
      (r, i) =>
        inColumn[i] &&
        i > 1 &&
        cand[i]!.list[0]!.paise === most &&
        !/[a-z]{2}/i.test(r.text) &&
        // Goods go on below it: it is one of the amounts, or the sum so far.
        !more(i),
    );
  }
  const stop = end < 0 ? rows.length : end;
  const first = inColumn.findIndex((c, i) => c && i < stop);
  // A line whose amount could not be read is asked for, like any other.
  const use = rows
    .map((_, i) => i)
    .filter(
      (i) => first >= 0 && i >= first && i < stop && !carried[i] && (inColumn[i] || named(i)),
    );
  const goods = use
    .filter((i) => !extra[i])
    .map((i) => make(i, inColumn[i] ? cand[i]!.list[0]!.paise : null));
  const sum = goods.reduce((n, g) => n + (g.amount ?? 0), 0);
  const seen = end < 0 ? null : billTotal(sum, null, rows.slice(end), null);
  return sheet(
    use,
    goods,
    first < 0 ? rows.length : first,
    stop,
    seen ?? (end < 0 ? null : cand[end]!.list[0]!.paise),
  );
}

/** Every whole or part number that can be seen in the figures of a line, in the order written. */
export function numbersIn(
  words: Word[],
): { value: number; sure: number; unit: string; after: string }[] {
  const text = words.map((w) => w.text).join(' ');
  const sure = Math.min(1, ...words.map((w) => w.piece.sure));
  return [...text.matchAll(/([x×X*@=/-]?)\s*(\d+(?:\.\d+)?)\s*([a-zA-Z]*)/g)].flatMap((m) => {
    const value = plainFigure(m[2]!);
    return value === null ? [] : [{ value, sure, unit: m[3]!, after: m[1]! }];
  });
}
