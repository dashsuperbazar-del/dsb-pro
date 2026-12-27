import { figuresIn, type Figure } from './figures';
import { alike } from './names';
import type { Row } from './rows';
import { NEAR } from './sums';

/** What stands among or under the goods and is not goods: put on top, taken off, of an earlier bill, or paid. */
export type Extra = 'add' | 'less' | 'old' | 'paid';
/** Nobody sells these. */
const SURE: [Extra, RegExp][] = [
  ['less', /^disc(?:\w*nt\w*)?$/],
  ['add', /^(?:fr[ei]+ght|bhada|transport\w*|cartage|hamali|[csiu]?gst|roundoff)$/],
];
/** These are in the names of goods too ("Old Spice", "Round Biscuit"): only a line of nothing else is meant. */
const ALONE: [Extra, RegExp][] = [
  ['less', /^(?:less|scheme|dis)$/],
  ['old', /^(?:old|prev\w*|bal|balance|dues?|baki|outstanding|opening)$/],
  ['paid', /^(?:paid|jama|cash|upi|advance|received|recd)$/],
  ['add', /^(?:auto|bada|loading|unloading|labou?r|round(?:ed|ing)?|tax|cess|vat|packing)$/],
];
const TOTALS = /^(?:tot|net|payable|sum|grand)$/;
/** By hand it is read as "Tolal" or "Totel" as often as not. */
const total = (w: string) => /^g?tota?ls?$/.test(w) || (w.length > 3 && alike(w, 'total') >= 0.75);
const GLUE =
  /^(?:sub|ch|chgs?|charges?|exp|expenses?|amounts?|amt|off|by|for|to|on|of|rs|inr|rupees|and|the|van|vehicle|rent|no|nos|at|in|bill|invoice|value|input|output|central|state|incl|all|taxes|taxable|qty|quantity|items?|pcs|only|words)$/;

const wordsOf = (t: string) => t.toLowerCase().match(/[a-z]{2,}/g) ?? [];
const kindIn = (words: string[], list: [Extra, RegExp][]) =>
  list.find(([, re]) => words.some((w) => re.test(w)))?.[0] ?? null;
/** No word in it that could be the name of something. */
export const onlyFootWords = (t: string) =>
  wordsOf(t).every(
    (w) => TOTALS.test(w) || total(w) || GLUE.test(w) || kindIn([w], SURE) || kindIn([w], ALONE),
  );

const DATE = /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/;
/** A figure beside the last one: a size or a count, so the line is goods. */
const counted = (row: Row) =>
  row.words
    .filter((w) => /\d/.test(w.text))
    .slice(0, -1)
    .some((w) => !/%/.test(w.text) && !DATE.test(w.text));

export function extraOf(row: Row): Extra | null {
  const words = wordsOf(row.text);
  const sure = kindIn(words, SURE);
  if (sure) return sure;
  const alone = kindIn(words, ALONE);
  return alone && onlyFootWords(row.text) && !counted(row) ? alone : null;
}
/** A name with a figure after it that is no phone number: more goods. */
const maybeGoods = (r: Row) =>
  !isTotal(r) &&
  !extraOf(r) &&
  !onlyFootWords(r.text) &&
  /[a-z]{3}/i.test(r.text) &&
  /(?<!\d)\d{2,5}(?!\d)/.test(r.text) &&
  !/\d{6}/.test(r.text);
/** Which rows of a bill are its totals. "Total Mint" and "Mosquito net" are goods, but "Totel Amouut" is no item: a total
 * with a strange word beside it counts when neither goods nor a plain one stand below it, and no size or count is in it. */
export function totalsOf(rows: Row[]): boolean[] {
  const plain = rows.map((r) => isTotal(r) && onlyFootWords(r.text));
  const last = rows.findLastIndex((r, i) => plain[i] || maybeGoods(r));
  return rows.map((r, i) => plain[i]! || (i > last && isTotal(r) && !counted(r)));
}
/** "Total", "G. Total", "Net payable". */
export const isTotal = (row: Row) => {
  const words = wordsOf(row.text);
  return (
    words.some((w) => /^(?:tot|payable)$/.test(w) || total(w)) ||
    (words.some((w) => TOTALS.test(w)) && onlyFootWords(row.text))
  );
};
const LAST =
  /\b(?:grand|g\.?\s*total|net|payable|bill\s+(?:amount|amt|value)|invoice\s+(?:total|value))\b/i;
/** A total of something else: of the tax, of the pieces, of what is owed altogether. */
const OTHER =
  /\b(?:taxable|tax|[csiu]?gst|qty|quantity|items?|pcs|nos|sav\w*|old|prev\w*|bal|balance|dues?|baki|outstanding|opening)\b/i;

/** The figure a row ends with. */
export function endFigure(row: Row): Figure[] {
  for (const w of row.words.slice(-4).reverse()) {
    if (!/\d{2}/.test(w.text) || /[-%]\d|%$/.test(w.text) || DATE.test(w.text)) continue;
    const list = figuresIn(w.piece, w.from, w.to);
    if (list.length) return list;
  }
  return [];
}

/**
 * What the bill comes to, once it is known what its lines add up to. Below that sum there may be GST, freight or a
 * discount, and then the total: it is that one the shop owes. An old balance or a payment is not part of the bill.
 * `settled`: the total the lines agree with. `words`: the total in words, in paise.
 */
export function billTotal(
  sum: number,
  settled: number | null,
  rows: Row[],
  words: number | null,
): number | null {
  const own = settled ?? sum;
  const near = (a: number, b: number) => Math.abs(a - b) <= NEAR;
  const seen = rows
    .filter((r) => isTotal(r) && !OTHER.test(r.text))
    .map((r) => ({ list: endFigure(r), last: LAST.test(r.text) }))
    // Where nothing adds up, the sum itself may be far off: a "1" read as a "7".
    .filter((t) => t.list.length && t.list[0]!.paise >= own * (settled === null ? 0.1 : 0.5));
  // A doubtful figure that may be the one already known is that one.
  const value = (t: (typeof seen)[number]) =>
    settled !== null && t.list.some((f) => f.cost < 2 && near(f.paise, settled))
      ? settled
      : t.list[0]!.paise;
  const last = seen.filter((t) => t.last).map(value);
  const biggest = Math.max(0, ...seen.map(value));
  const said = words !== null && words >= own * 0.5 ? words : null;
  // The total in words is hard to misread, but it leaves the paise out.
  if (said !== null && !last.some((p) => p === settled)) {
    const same = [settled ?? 0, ...seen.map(value)].find((p) => near(p, said));
    return same ?? said;
  }
  const total = last.at(-1) ?? (biggest > (settled ?? 0) ? biggest : settled);
  if (!total || total === settled) return total || null;
  const sumOf = (kind: Extra) =>
    rows
      .filter((r) => !isTotal(r) && extraOf(r) === kind)
      .reduce((n, r) => n + (endFigure(r)[0]?.paise ?? 0), 0);
  const [old, paid] = [sumOf('old'), sumOf('paid')];
  if (old || paid)
    // Where nothing adds up, any total above the last one may be the bill's own.
    for (const p of settled !== null ? [settled] : seen.map(value).filter((v) => v !== total))
      for (const bill of [p + sumOf('add') - sumOf('less'), p])
        if (near(total, bill + old - paid)) return bill;
  return total;
}
