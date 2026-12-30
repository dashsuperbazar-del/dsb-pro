import { extraOf } from './foot';
import { readFigure } from './glued';
import type { Row, Word } from './rows';
import { NEAR } from './sums';

type Cell = { row: Row; word: Word; paise: number[]; digits: string };
/** A sum written out under the goods: "8,820", "135", "8,685". */
export type Taken = {
  /** What is taken off, one figure below the other, in paise. */
  off: number[];
  left: number;
  /** The figures of it, and the goods' sum wherever it is written again below them. */
  words: Set<Word>;
  /** What a word beside it says: goods that came back or never came, a discount, or no more than that it goes off.
   * 'paid': a payment, 'word': some other word. */
  says: 'back' | 'discount' | 'less' | 'paid' | 'word' | null;
  /** Two of them, and only one was paid: "Short 90, Paid 1000". */
  mixed: boolean;
  /** The words that stand beside it, for the owner. */
  text: string;
};

/** Money that was paid or is owed, or what a shop says was saved: no part of what the bill comes to. */
const PAID =
  /\b(?:paid|jama|cash|upi|advance|adv|bal|balance|baki|bakaya|bakya|dues?|udhaa?r|recd?|rec[ei]{2}ved|receipts?|g\s?pay|google|phone\s?pe|paytm|online|nagad|naqad|chq|cheque|neft|rtgs|imps|bank|closing|opening|points?|saved?|savings?)\b/i;
const BACK = /\b(?:short(?:age)?|ret(?:urn(?:ed|s)?)?|wapa?si?|vapa?si?|damaged?s?|dmg|claim)\b/i;
/** "Less 44": goods that did not come, or a discount. No payment. */
const LESS = /\b(?:less|kam)\b/i;
const DISCOUNT =
  /\b(?:dis(?:c(?:\w*nt\w*)?)?|sch(?:eme)?|rebate|offer|[ct]\.?\s?d|chh?oo?t|chh?ut|cash\s?back)\b|%/i;
/** What is still open once the rest was paid. */
const OWED = /\b(?:bal|balance|baki|bakaya|bakya|dues?|udhaa?r|closing|opening|outstanding)\b/i;
/** "Not received", "Recd short": it never came. */
const NEVER =
  /\b(?:(?:not|nahi|nhi|less|short|kam)\W{0,3}rec[a-z]*|rec[a-z]*\W{0,3}(?:not|less|short|kam))\b/i;
/** What the words of one row make of the figure on it. "Cash disc" and "Online offer" are no payments. */
function kindOf(row: Row): 'discount' | 'back' | 'paid' | null {
  const t = row.text;
  if (DISCOUNT.test(t)) return 'discount';
  if (BACK.test(t) || NEVER.test(t)) return 'back';
  return PAID.test(t) || extraOf(row) === 'paid' ? 'paid' : null;
}

/** The reading of it that is `paise`, with or without the paise that were written behind it: "8685", "8685200" for 8,685
 * and "=00". */
const reads = (c: Cell, paise: number, by: number): number | null =>
  c.paise.find((p) => Math.abs(p - paise) <= by) ??
  (paise % 100 === 0 && new RegExp(`^${paise / 100}\\d?\\d0$`).test(c.digits) ? paise : null);
/** Another paper lies beside the bill: `row` stands wholly left or right of its lines, or on both sides of them. */
export function besideBill(row: Row, lines: Row[], both: boolean): boolean {
  const others = lines.filter((o) => o !== row && o.page === row.page);
  if (others.length < 2) return false;
  const middle = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1]!;
  const high = Math.max(...row.words.map((w) => w.piece.h)) * 0.5;
  const from = middle(others.map((o) => o.left)) - high;
  const to = middle(others.map((o) => o.right)) + high;
  const left = row.words.filter((w) => w.x1 < from).length;
  const right = row.words.filter((w) => w.x0 > to).length;
  return left + right === row.words.length && (!both || (left > 0 && right > 0));
}

/** Looks for it below the last of the `goods`, which come to `sum`. */
export function takenOff(rows: Row[], goods: Row[], sum: number): Taken | null {
  const of = new Set(goods.flatMap((g) => g.words));
  const last = rows.findLastIndex((r) => r.words.some((w) => of.has(w)));
  const under = rows.slice(last + 1).filter((r) => r.page === rows[last]?.page);
  const cells = under.flatMap((row) =>
    row.words.flatMap((word, i): Cell[] => {
      const digits = word.text.replace(/\D/g, '');
      if (digits.length < 2) return [];
      const paise = readFigure(row, i)
        .filter((f) => f.cost < 2)
        .map((f) => f.paise);
      return [{ row, word, paise, digits }];
    }),
  );
  const sums = cells.filter((c) => reads(c, sum, NEAR) !== null);
  for (const top of sums) {
    // What stands below it in the same column, without a gap.
    const column = [top];
    const below = cells
      .filter((c) => c.word.piece.cy > top.word.piece.cy + top.word.piece.h * 0.4)
      .sort((a, b) => a.word.piece.cy - b.word.piece.cy);
    for (const c of below) {
      const [a, b] = [top.word, c.word];
      const shared = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      if (shared < 0.3 * Math.min(a.x1 - a.x0, b.x1 - b.x0)) continue;
      const { cy, h } = column.at(-1)!.word.piece;
      if (b.piece.cy - cy > 4 * Math.max(h, b.piece.h)) break;
      column.push(c);
    }
    const found = walk(column, 1, sum, sum % 100 ? NEAR : 0);
    if (!found) continue;
    const { off, end, left } = found;
    const [from, to] = [top.word.piece.cy, column[end]!.word.piece.cy];
    const beside = under.filter(
      (r) => r.words.some((w) => w.piece.cy > from - 1 && w.piece.cy <= to) || r === top.row,
    );
    const text = beside.map((r) => r.text).join(' ');
    // Beside the figures below the first: that one is the total, and "Total" stands beside it.
    const words = beside
      .flatMap((r) => r.words)
      .filter((w) => /[a-z]\W?[a-z]|%/i.test(w.text) && w.piece.cy > from + top.word.piece.h * 0.4)
      .map((w) => w.text.trim())
      .filter((w) => !/^\W*(?:grand|sub|total|net|rs|only|amt|amount)\W*$/i.test(w));
    const other = words.some((w) => !LESS.test(w));
    // Freight is put on top, never taken off: then it is some other sum.
    if (beside.some((r) => /old|add/.test(extraOf(r) ?? ''))) return null;
    // The word beside the figure itself comes first. "Cash" beside what is left says how that was paid.
    const own = off.map((_, i) => column[i + 1]!.row);
    const last = column[end]!.row;
    const kinds = beside.map((r) => {
      const kind = kindOf(r);
      return kind === 'paid' && r === last && !own.includes(r) && !OWED.test(r.text) ? null : kind;
    });
    const at = own.map((r) => kinds[beside.indexOf(r)] ?? null);
    const paid = at.includes('paid') || (at.includes(null) && kinds.includes('paid'));
    return {
      off,
      left,
      words: new Set([...sums, ...column.slice(0, end + 1)].map((c) => c.word)),
      says: paid
        ? 'paid'
        : kinds.includes('discount')
          ? 'discount'
          : kinds.includes('back')
            ? 'back'
            : other
              ? 'word'
              : LESS.test(text)
                ? 'less'
                : null,
      mixed:
        paid &&
        off.length > 1 &&
        (LESS.test(text) || kinds.some((k) => k !== null && k !== 'paid')),
      text: words.join(' '),
    };
  }
  return null;
}

/** One to three figures from `at` on, and below them what is left of `rest`: the shortest way. */
function walk(
  column: Cell[],
  at: number,
  rest: number,
  by: number,
): { off: number[]; end: number; left: number } | null {
  const next = column[at + 1];
  if (!next || at > 3) return null;
  const ways = column[at]!.paise.filter((p) => p < rest);
  for (const p of ways) {
    const left = reads(next, rest - p, p % 100 ? NEAR : by);
    if (left !== null) return { off: [p], end: at + 1, left };
  }
  for (const p of ways) {
    const more = walk(column, at + 1, rest - p, p % 100 ? NEAR : by);
    if (more) return { ...more, off: [p, ...more.off] };
  }
  return null;
}
