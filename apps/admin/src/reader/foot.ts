import { figuresIn, plainFigure, type Figure } from './figures';
import { alike } from './names';
import { readFigure, THOUSANDS } from './glued';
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
  // Before "less": in "Less Advance" and "Less: Previous Balance" the second word says what it is.
  [
    'old',
    /^(?:old|prev\w*|bal|balance|dues?|baki|bakaya|bakya|purana|pichla|pichhla|udhaa?r|outstanding|opening)$/,
  ],
  ['paid', /^(?:paid|jama|cash|upi|advance|received|recd|naga?d|nakad)$/],
  [
    'less',
    /^(?:less|scheme|dis|cd|rebate|offer|returns?|claim|allowance|damages?|wapa?si?|vapa?si?)$/,
  ],
  [
    'add',
    /^(?:auto|bada|loading|unloading|labou?r|round(?:ed|ing)?|tax|cess|vat|packing|delivery|courier|porter|thela|coolie|majd?oo?ri|tulai)$/,
  ],
];
const TOTALS = /^(?:tot|net|payable|sum|grand|gross|kul)$/;
/** By hand it is read as "Tolal" or "Totel" as often as not. */
const total = (w: string) =>
  /^(?:g|sub)?tota?ls?$/.test(w) || (w.length > 3 && alike(w, 'total') >= 0.75);
const GLUE =
  /^(?:sub|ch|chgs?|charges?|exp|expenses?|amounts?|amt|off|by|for|to|on|of|rs|inr|rupees|and|the|van|vehicle|rent|no|nos|at|in|bill|invoice|value|input|output|central|state|incl|all|taxes|taxable|qty|quantity|items?|pcs|only|words|pay|credit|note|sales?|special|carried|brought|forward|over|bf|cf)$/;

const wordsOf = (t: string) =>
  t
    .toLowerCase()
    // "C.D.": the cash discount. "R/Off": the rounding.
    .replace(/\bc[./]\s?d\b/g, 'cd')
    .replace(/\br(?:nd|d)?[./]\s?off\b/g, 'roundoff')
    .match(/[a-z]{2,}/g) ?? [];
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

/** The seller's or the shop's GST number, not the tax. */
const GST_NO = /gstin|\bgst\s*\.?\s*(?:no|num|number|reg\w*|in|#)\b/i;
/** "Soap 24 x 45 disc 4%": a discount on these goods alone. */
const onGoods = (t: string) => {
  const [, before = ''] =
    /^(.*[a-z].*\s\W*\d.*?)\bdisc\w*\W{0,3}\d{1,2}(?:\.\d+)?\s?%/i.exec(t) ?? [];
  // "Goods 1000 disc 5%" is that of the bill: goods have a count and a rate, or a unit.
  const counted =
    /\d(?![\d.,])\W*(?:[a-z]+\W*)?\d|\d\s?(?:pcs?|pkts?|kgs?|dz|doz|ctns?|box|no|nos)\b/i;
  return counted.test(before) && !onlyFootWords(before);
};
export function extraOf(row: Row): Extra | null {
  if (GST_NO.test(row.text)) return null;
  if (/\b(?:credit|cr)\.?\s*note\b/i.test(row.text)) return 'less';
  const words = wordsOf(row.text);
  const sure = kindIn(words, SURE);
  if (sure) return onGoods(row.text) ? null : sure;
  const alone = kindIn(words, ALONE);
  return alone && onlyFootWords(row.text) && !counted(row) ? alone : null;
}
/** A name with a figure after it that is no phone number: more goods. */
export const maybeGoods = (r: Row) =>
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
/** "Bill Amount", "Invoice Value", "To Pay": the last word of a bill as much as "Grand Total". */
const BILL = /\b(?:bill|inv|invoice)\.?\s*(?:amount|amt|value|total)\b|\bto\s+pay\b/i;
/** "Total", "G. Total", "Net payable", "Bill Amount". */
export const isTotal = (row: Row) => {
  const words = wordsOf(row.text);
  return (
    words.some((w) => /^(?:tot|payable)$/.test(w) || total(w)) ||
    ((words.some((w) => TOTALS.test(w)) || BILL.test(row.text)) && onlyFootWords(row.text))
  );
};
const LAST = /\b(?:grand|g\.?\s*total|net|payable)\b/i;
/** "C/F 629", "c/o 629", "Brought forward 629": the sum so far, written again. No goods, and nothing of an earlier bill. */
export const isCarried = (row: Row) =>
  /(?:^|\s)[bc]\s?(?:[/.]?\s?f|\/\s?o)\b|\b(?:carried|brought)\b/i.test(row.text) &&
  onlyFootWords(row.text);
/** A total of something else: of the tax, of the pieces, of what is owed altogether. */
const OTHER =
  /\b(?:taxable|tax|[csiu]?gst|qty|quantity|items?|pcs|nos|sav\w*|old|prev\w*|bal|balance|dues?|baki|outstanding|opening|mrp|weight|wt|disc\w*)\b/i;
const COUNT =
  /\b\d[\d.,]*\s*(?:pcs|pieces?|nos|kgs?|pkts?|packets?|units?|bags?|box(?:es)?|ctns?|items?)\b\.?/gi;
/** Whether the figure a total row ends with is one of something else: what stands right before it says so. In
 * "Total Qty 22  Net Payable 600" and "Total  22 PCS  679" it is that of the bill. */
const ofOther = (r: Row) =>
  OTHER.test(
    r.text
      .replace(COUNT, ' ')
      .split(/[\d₹][\d.,%/-]*/)
      .findLast((t) => /[a-z]/i.test(t)) ?? '',
  );
/** The words of a row that hold a figure. */
const figuresOf = (r: Row) => r.words.filter((w) => /\d/.test(w.text));

/** "Total 629 75": rupees and paise in columns of their own. */
export const paiseAt = (row: Row, i: number) =>
  /^\d\d$/.test(row.words[i]!.text) &&
  /^\D{0,3}\d[\d,]{2,}$/.test(row.words[i - 1]?.text ?? '') &&
  isTotal(row);
/** "263 00": the paise in a column of their own. The figure is the one before them. */
export const withoutNoughts = (row: Row): Row => {
  const words = row.words.slice(0, -1);
  return /^\W*00\W*$/.test(row.words.at(-1)?.text ?? '') &&
    /^\D{0,3}\d[\d,]+\D{0,2}$/.test(words.at(-1)?.text ?? '')
    ? { ...row, words, text: words.map((w) => w.text).join(' ') }
    : row;
};
/** The figure a row ends with, of `least` digits or more. */
export function endFigure(row: Row, least = 2): Figure[] {
  for (let i = row.words.length - 1; i >= Math.max(0, row.words.length - 4); i--) {
    const w = row.words[i]!;
    if (w.text.replace(/\D/g, '').length < least || !/\d/.test(w.text)) continue;
    // "-29.00" and "280-00" are figures, "20-12" is not.
    const rupees = /^\D*(\d[\d,]*)-(\d\d)\D*$/.exec(w.text);
    const paise = rupees && (rupees[2] === '00' || Number(rupees[1]!.replaceAll(',', '')) > 31);
    if (/%\d|%$/.test(w.text) || DATE.test(w.text) || row.words[i + 1]?.text.startsWith('%'))
      continue;
    if (/.-\d/.test(w.text) && !paise) continue;
    if (paiseAt(row, i)) continue;
    const list =
      THOUSANDS.test(w.text) || /^\W*rs\W?\d/i.test(w.text)
        ? readFigure(row, i)
        : figuresIn(w.piece, w.from, w.to);
    if (list.length) return list;
  }
  return [];
}

export const TAX = /\b(?:[csiu]?gst|tax|cess|vat)\b/i;
/** What is written among or under the goods that makes the bill dearer or cheaper than they are, in paise. */
export type Item = { kind: Extra; tax: boolean; paise: number };
export const itemsIn = (rows: Row[]): Item[] => {
  const taxed = rows.some(
    (r) => !isTotal(r) && extraOf(r) && TAX.test(r.text) && endFigure(r).length,
  );
  return rows.flatMap((r) => {
    // "Total GST 113.22" is the tax where no other row gives it.
    const kind = isTotal(r) ? (!taxed && TAX.test(r.text) ? extraOf(r) : null) : extraOf(r);
    // "Less 8", "GST 7": one digit is enough beside such a word.
    const paise = (endFigure(r)[0] ?? endFigure(r, 1)[0])?.paise ?? 0;
    // Up to a rupee is the rounding: every comparison allows for it.
    if (!kind || paise <= NEAR) return [];
    // By hand "Freight -130" is a dash; a round-off or an old balance below nothing is not.
    const minus =
      kind === 'less' ||
      kind === 'paid' ||
      (/round|old|prev|bal/i.test(r.text) && /(?:^|\s)-\d/.test(r.text));
    return [
      {
        kind,
        tax: TAX.test(r.text),
        paise: minus ? -paise : paise,
      },
    ];
  });
};
export const near = (a: number, b: number) => Math.abs(a - b) <= NEAR;
export const later = (i: Item) => i.kind === 'old' || i.kind === 'paid';
/** Which of them make up a difference: those of this bill alone if they can, else with an old balance or a payment. */
export function explain(gap: number, items: Item[]): Item[] | null {
  const list = items.slice(0, 10);
  let best: Item[] | null = null;
  let least = Infinity;
  for (let mask = 1; mask < 1 << list.length; mask++) {
    const use = list.filter((_, i) => mask & (1 << i));
    if (
      !near(
        use.reduce((n, i) => n + i.paise, 0),
        gap,
      )
    )
      continue;
    const cost = use.filter(later).length * 20 - use.length;
    if (cost < least) [best, least] = [use, cost];
  }
  return best;
}
/** The part of them that belongs to this bill. */
const ofBill = (use: Item[]) => use.filter((i) => !later(i)).reduce((n, i) => n + i.paise, 0);

/**
 * What the bill comes to, once it is known what its lines add up to. Below that sum there may be GST, freight or a
 * discount, and then the total: it is that one the shop owes, whatever word stands beside it. An old balance or a
 * payment is not part of the bill.
 * `settled`: the total the lines agree with. `words`: the total in words, in paise. `before`: what the earlier pages come
 * to, each with a total of its own. `told`: gets what a total looked like and what it was taken for, where they differ.
 */
export function billTotal(
  sum: number,
  settled: number | null,
  rows: Row[],
  words: number | null,
  items: Item[] = itemsIn(rows),
  before = 0,
  told: [number, number][] = [],
): number | null {
  const own = settled ?? sum;
  // "Total 4571.00 274.26 274.26 548.52": the last row of a tax summary, the bill is not in it.
  const ofTax = (r: Row) => {
    const all = figuresOf(r).map((w) => plainFigure(w.text) ?? 0);
    return all.length > 2 && Math.max(...all) > all.at(-1)!;
  };
  const seen = rows
    .filter((r) => !ofTax(r))
    .filter((r) => isTotal(r) || (onlyFootWords(r.text) && !extraOf(r) && !isCarried(r)))
    .map((r) => ({
      list: endFigure(r),
      named: isTotal(r) && !ofOther(r),
      /** "Total Outstanding", "Taxable Value": the bill only when what stands above it says so by name. */
      other: ofOther(r),
      last: LAST.test(r.text) || BILL.test(r.text),
    }))
    // Where nothing adds up, the sum itself may be far off: a "1" read as a "7".
    .filter((t) => t.list.length && t.list[0]!.paise >= own * (settled === null ? 0.1 : 0.5));
  const named = seen.filter((t) => t.named);
  const said = words !== null && words >= own * 0.5 ? words : null;
  const found = settled === null ? loose() : from(settled);
  // The total in words is hard to misread, but it leaves the paise out.
  if (said === null || (found !== null && near(found, said))) return found;
  if (settled !== null && explain(said - settled, items)?.some(later)) return found;
  return named.map((t) => t.list[0]!.paise).find((p) => near(p, said)) ?? said;

  function tell(list: Figure[], taken: number) {
    if (!near(list[0]!.paise, taken)) told.push([list[0]!.paise, taken]);
  }
  /** The lines add up to `goods`: the lowest row that what is written between them leads to. */
  function from(goods: number): number {
    /** The last figure is what the goods add up to. */
    let ends = false;
    for (const t of [...seen].reverse()) {
      const value = t.list[0]!.paise;
      // A doubtful figure that may be the one already known is that one. A total that says it ends the search: what
      // stands above it ("Gross Total", with the discount) is not the bill.
      // Not where what is written between them leads to it as it was read.
      const plain = explain(value - goods, items) ? t.list.slice(0, 1) : t.list;
      const known = plain.find(
        (f) => f.cost < 2 && (near(f.paise, goods) || near(f.paise, goods - before)),
      );
      if (known) {
        if (t.named) {
          tell(t.list, known.paise);
          break;
        }
        ends = true;
        continue;
      }
      for (const f of t.list.filter((f) => f.cost < 2).slice(0, 3)) {
        const use = explain(f.paise - goods, items);
        if (use) {
          tell(t.list, f.paise);
          return use.some(later) ? goods + ofBill(use) : f.paise;
        }
        // "Puja Offer 32.00" between them: a word nobody thought of, but its figure is what is missing.
        for (const row of t.other ? [] : oddRows(rows)) {
          const by = endFigure(row)[0]!.paise;
          const rest = f.paise - goods - (f.paise < goods ? -by : by);
          const more = near(rest, 0) ? [] : explain(rest, items);
          if (more && !more.some(later)) {
            tell(t.list, f.paise);
            return f.paise;
          }
        }
      }
      // Something is missing between the goods and this total: it stands, and the lines do not add up to it.
      // So it does when it is lower: "Rebate 29, Total 600".
      if (t.named) return ends && value > goods ? goods : value;
    }
    // "Balance Due 742.22" is the bill itself when only its GST or freight stands between.
    for (const r of rows.filter((r) => !isTotal(r) && extraOf(r) === 'old')) {
      const value = endFigure(r)[0]?.paise ?? 0;
      const use = near(value, goods) ? null : explain(value - goods, items);
      if (use && !use.some(later)) return value;
    }
    const same = named.filter((t) => near(t.list[0]!.paise, goods));
    return (same.findLast((t) => t.last) ?? same.at(-1))?.list[0]!.paise ?? goods;
  }
  /** Nothing adds up: the total that says it is the last one, else the biggest. */
  function loose(): number | null {
    const values = named.map((t) => t.list[0]!.paise);
    const total = named.findLast((t) => t.last)?.list[0]!.paise ?? Math.max(0, ...values);
    // Any total above it may be the bill's own.
    for (const p of values) {
      const use = p === total ? null : explain(total - p, items);
      if (use?.some(later)) return p + ofBill(use);
    }
    // "Total 1198, Less 79, Total 1119": the lower one is what is owed, though a line above was not read.
    for (const t of total ? [...seen].reverse() : []) {
      const use = explain(t.list[0]!.paise - total, items);
      if (use && !use.some(later)) return t.list[0]!.paise;
    }
    return (
      total || seen.findLast((t) => explain(t.list[0]!.paise - own, items))?.list[0]!.paise || null
    );
  }
}

/** What stands beside words that are neither goods nor known here. */
export const oddRows = (rows: Row[]) =>
  rows
    .filter((r) => /[a-z]{3}/i.test(r.text) && !onlyFootWords(r.text) && !GST_NO.test(r.text))
    .filter((r) => !isTotal(r) && !extraOf(r) && !counted(r) && !/\d:\d\d/.test(r.text))
    .filter((r) => (endFigure(r)[0]?.paise ?? 0) > NEAR);

/** The lowest total of the bill when it is unlike `total` and nothing between leads to it, or its figure was not read. The
 * owner is told of it: the reader may have stopped too early. `known`: the sum of the lines, or of those of this page. */
export function lastFigure(rows: Row[], total: number, items: Item[], known: number[]): Row | null {
  const row = rows.findLast((r) => {
    // A row of a tax summary, the total in words, the time of the day.
    const figures = figuresOf(r);
    if (figures.length > 2 || /\bwords?\b|\d:\d\d/i.test(r.text)) return false;
    const [first] = figures.length > 1 ? figures : [];
    if (first && [total, ...known].some((n) => near((plainFigure(first.text) ?? 0) * 100, n)))
      return false;
    if (isTotal(r)) return onlyFootWords(r.text) && !ofOther(r);
    // A figure without a word: with its paise, or as big as the bill or bigger (a phone number is far bigger).
    const [f] = /[a-z]{2}/i.test(r.text) || isCarried(r) ? [] : endFigure(r);
    return !!f && (/\.\d\d\W*$/.test(r.text) || (f.paise > total * 0.5 && f.paise < total * 20));
  });
  if (!row) return null;
  const list = endFigure(row);
  // "17,3 .00" of 17,340.00 is that total, half read.
  const start = /[\d,]+/.exec(row.text.replace(/^\D+/, ''))?.[0].replace(/,/g, '') ?? '';
  if (start.length > 2 && String(Math.round(total / 100)).startsWith(start)) return null;
  const led = (p: number) =>
    [total, ...known].some((n) => near(p, n)) ||
    explain(p - total, items) ||
    explain(total - p, items);
  return list.some((f) => led(f.paise)) ? null : row;
}

const UNIT = /^(?:pcs|pieces?|nos|kgs?|pkts?|packets?|units?|bags?|box(?:es)?|ctns?|items?)\.?$/i;
/** "Goods once sold are not taken back      Previous Bal 1000.00": what the figure at the end belongs to. The text beside it
 * is no part of it; a tax or a count beside it ("GST 5% 14.98     Net Payable 600.00") is a row of its own. */
export function besideFigure(row: Row): Row[] {
  const wide = (row.bottom - row.top) * 1.8;
  const gap = (i: number) => row.words[i]!.x0 - row.words[i - 1]!.x1 > wide;
  let from = row.words.length - 1;
  // The figures themselves, then the words next to them.
  while (
    from > 0 &&
    (!/[a-z]{2}|[a-z][./][a-z]/i.test(row.words[from]!.text) || UNIT.test(row.words[from]!.text))
  )
    from--;
  while (from > 0 && !gap(from)) from--;
  const left = row.words.slice(0, from);
  const words = row.words.slice(from);
  const text = words.map((w) => w.text).join(' ');
  const beside = left.map((w) => w.text).join(' ');
  const plain = onlyFootWords(beside);
  if (!left.length || !/\d/.test(text) || !onlyFootWords(text) || (plain && !/\d/.test(beside)))
    return [row];
  const own = { ...row, left: words[0]!.x0, words, text };
  return plain && /[a-z]{2}/i.test(beside)
    ? [{ ...row, right: left.at(-1)!.x1, words: left, text: beside }, own]
    : [own];
}
