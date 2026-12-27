import { figuresIn, plainFigure, type Figure } from './figures';
import { billTotal, extraOf, onlyFootWords, totalsOf } from './foot';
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
  unit: string;
  /** The amount before tax, where the bill puts the tax on top. */
  net?: number;
  /** Quantity × rate gives the amount. */
  checked: boolean;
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
  /** The lines add up to the total. */
  adds: boolean;
  /** One GST rate, written under the goods, was put on every line. */
  taxed?: number;
};

/** The figure a line ends with: the last word that can be one. A stray mark may stand after it. */
function amountIn(row: Row): { at: number; list: Figure[] } | null {
  for (let i = row.words.length - 1; i >= Math.max(0, row.words.length - 3); i--) {
    const w = row.words[i]!;
    const digits = w.text.replace(/\D/g, '').length;
    if (digits < 2 || digits * 2 < w.text.replace(/[-=~_/.,₹]/g, '').length) continue;
    if (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(w.text)) return null;
    const list = figuresIn(w.piece, w.from, w.to).filter((f) => f.paise >= 100);
    if (list.length) return { at: i, list };
  }
  return null;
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
export function handwritten(rows: Row[]): Sheet {
  const cand = rows.map(amountIn);
  const extra = rows.map(extraOf);
  const total = totalsOf(rows);
  // A name, and something that may be its size or its count.
  const named = (i: number) =>
    /[a-z]{3}/i.test(rows[i]!.text) && /\d/.test(rows[i]!.text) && !extra[i] && !total[i];
  type Way = {
    from: number;
    to: number;
    cost: number;
    picks: Figure[];
    total: Figure;
    use: number[];
  };
  let best: Way | null = null;
  for (let k = 1; k < rows.length; k++) {
    const sum = cand[k];
    // A line with a name is goods: two others can add up to it by chance.
    if (!sum || (!total[k] && /[a-z]{3}/i.test(rows[k]!.text) && !onlyFootWords(rows[k]!.text)))
      continue;
    // Walks up from the total. Rows without a figure belong to the line above or below them.
    const use: number[] = [];
    for (let s = k - 1; s >= 0 && use.length < 40; s--) {
      if (!cand[s] || total[s]) {
        if (cand[s]) break;
        continue;
      }
      use.unshift(s);
      const lines = use.map((i) => {
        const list = cand[i]!.list.slice(0, 5);
        return extra[i] === 'less' ? list.map((f) => ({ ...f, paise: -f.paise })) : list;
      });
      const way = settle(lines, sum.list.slice(0, 5));
      if (!way) continue;
      const cost = way.cost - 0.9 * use.length;
      if (!best || cost < best.cost)
        best = { from: s, to: k, cost, picks: way.picks, total: way.total, use: [...use] };
    }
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
        if (i >= end || use.includes(i) || extra[i] || total[i] || !/[a-z]{3}/i.test(r.text))
          return false;
        // More lines with an amount in the same column, above the ones that add up.
        if (i < from && beside(i, end) && !HEAD.test(r.text)) return true;
        // Where the lines add up, a name alone is the rest of the one above it.
        if (adds) return i > from && named(i);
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
    const sum = best.total.paise;
    return sheet(use, goods, from, to, billTotal(sum, sum, rows.slice(to + 1), null));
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
        inColumn[i] && i > 1 && cand[i]!.list[0]!.paise === most && !/[a-z]{2}/i.test(r.text),
    );
  }
  const stop = end < 0 ? rows.length : end;
  const first = inColumn.findIndex((c, i) => c && i < stop);
  // A line whose amount could not be read is asked for, like any other.
  const use = rows
    .map((_, i) => i)
    .filter((i) => first >= 0 && i >= first && i < stop && (inColumn[i] || named(i)));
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
