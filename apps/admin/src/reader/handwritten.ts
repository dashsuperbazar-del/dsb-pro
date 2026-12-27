import { figuresIn, plainFigure, type Figure } from './figures';
import type { Row, Word } from './rows';
import { settle } from './sums';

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
  /** Amount and bill agree, or quantity × rate does. */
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
  total: number | null;
  /** The lines add up to the total. */
  adds: boolean;
};

const EXTRA =
  /\b(fr[ei]+ght|bh?ada|auto|transport|cartage|hamali|loading|labou?r|old|prev\w*|bal\w*|due|baki|discount|disc|less|scheme|round\w*|paid|jama|cash|upi)\b/i;
const TOTAL = /\b(g\.?\s*total|total|totl|tot|net|payable|sum)\b/i;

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

/** Reads a bill without a table: names on the left, amounts on the right, the total under them. */
export function handwritten(rows: Row[]): Sheet {
  const cand = rows.map(amountIn);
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
    const total = cand[k];
    if (!total) continue;
    // Walks up from the total. Rows without a figure belong to the line above or below them.
    const use: number[] = [];
    for (let s = k - 1; s >= 0 && use.length < 40; s--) {
      if (!cand[s] || TOTAL.test(rows[s]!.text)) {
        if (cand[s]) break;
        continue;
      }
      use.unshift(s);
      const lines = use.map((i) => {
        const list = cand[i]!.list.slice(0, 5);
        return /\b(less|disc\w*)\b/i.test(rows[i]!.text)
          ? list.map((f) => ({ ...f, paise: -f.paise }))
          : list;
      });
      const way = settle(lines, total.list.slice(0, 5));
      if (!way) continue;
      const cost = way.cost - 0.9 * use.length;
      if (!best || cost < best.cost)
        best = { from: s, to: k, cost, picks: way.picks, total: way.total, use: [...use] };
    }
  }
  // One line and the same figure below it is no proof: it can be a phone number written twice.
  if (best && best.use.length === 1 && cand.filter(Boolean).length > 3) best = null;

  const make = (i: number, amount: number | null, checked: boolean): Goods => ({
    row: rows[i]!,
    ...parts(rows[i]!, cand[i]!.at),
    amount,
    qty: null,
    rate: null,
    unit: '',
    checked,
  });
  if (best) {
    const { from, to, picks, total, use } = best;
    const goods = use
      .map((i, n) => make(i, picks[n]!.paise, true))
      .filter((g) => !EXTRA.test(g.row.text));
    const kept = new Set(goods.map((g) => g.row));
    return {
      goods,
      head: rows.slice(0, from),
      foot: [
        ...rows.slice(from, to).filter((r) => !kept.has(r) && EXTRA.test(r.text)),
        ...rows.slice(to + 1),
      ],
      total: total.paise,
      adds: goods.length > 0,
    };
  }
  // Nothing adds up. The amounts stand in one column at the right; the total is the row that says so, or the biggest
  // figure without a name, below the others.
  const right = cand.flatMap((c, i) => (c ? [rows[i]!.words[c.at]!.x1] : [])).sort((a, b) => a - b);
  const edge = right[Math.floor(right.length * 0.6)] ?? 0;
  const wide = Math.max(1, ...rows.map((r) => r.right));
  const inColumn = cand.map(
    (c, i) => !!c && Math.abs(rows[i]!.words[c.at]!.x1 - edge) < wide * 0.14,
  );
  let end = rows.findIndex((r, i) => inColumn[i] && i > 0 && TOTAL.test(r.text));
  if (end < 0) {
    const most = Math.max(0, ...cand.map((c, i) => (inColumn[i] ? c!.list[0]!.paise : 0)));
    end = rows.findIndex(
      (r, i) =>
        inColumn[i] && i > 1 && cand[i]!.list[0]!.paise === most && !/[a-z]{2}/i.test(r.text),
    );
  }
  const stop = end < 0 ? rows.length : end;
  const use = rows.map((_, i) => i).filter((i) => i < stop && inColumn[i]);
  const goods = use
    .map((i) => make(i, cand[i]!.list[0]!.paise, false))
    .filter((g) => !EXTRA.test(g.row.text));
  return {
    goods,
    head: rows.slice(0, use[0] ?? rows.length),
    foot: end < 0 ? [] : rows.slice(end + 1),
    total: end < 0 ? null : cand[end]!.list[0]!.paise,
    adds: false,
  };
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
