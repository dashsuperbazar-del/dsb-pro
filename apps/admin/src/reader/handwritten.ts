import { plainFigure, type Figure, retold } from './figures';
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
import { dayOf, partOf, readFigure, saysDate, tailsOf, type Seen } from './glued';
import { plain as plainName } from './names';
import { countFirst, inOrder, numbered } from './order';
import type { Pack } from './packs';
import type { Row, Word } from './rows';
import { countSaid, isUnit, type Said } from './said';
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
  /** The words the name begins with, where they may be the count: "24 pcs Soap". */
  front?: Word[];
  /** The name is letter for letter that of an item, with the figures in it. */
  named?: boolean;
  /** The count was read from the shape of its unit: "-3Dn.". */
  said?: Omit<Said, 'name'>;
  /** Quantity × rate gives the amount. */
  checked: boolean;
  /** The amount is quantity × rate, though the bill was read otherwise. */
  doubt?: boolean;
  /** What the amount looked like, where another reading of it makes the bill add up. */
  saw?: number;
  /** The word it was cut from, where nothing says that this part of it is the amount. */
  word?: string;
  /** The figure beside the amount that was left out, though nothing explains it. */
  left?: number;
  /** Words behind the amount: many an owner notes there what the line is, in a hand of their own. */
  beside?: { text: string; sure: number };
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
  /** What a total looked like and what it was taken for, where the rest of the bill fits another reading of it. */
  saw?: [looked: number, taken: number][];
  /** A figure beside the total that is no part of it. */
  left?: number;
  /** The numbers of the other bills on the photo ('' when not read). */
  others?: string[];
};

/** The figure a line ends with, its likeliest reading first: the last word that can be one. A stray mark may stand after
 * it. `end`: only the words before that one. */
function amountIn(row: Row, today: string, paise = 0, end = row.words.length): Seen[] | null {
  const said = saysDate(row);
  for (let i = end - 1; i >= Math.max(0, end - 3); i--) {
    const { text } = row.words[i]!;
    if (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/.test(text) || dayOf(text, today, said)) return null;
    if (paiseAt(row, i)) continue;
    const list = readFigure(row, i);
    if (list.length) return list.map((f) => ({ ...f, paise: f.paise + paise }));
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
  // "54   54", "30   30": the same amount written twice, no paise.
  if (above.filter((p) => p.whole === p.paise).length * 2 >= above.length) return null;
  return pairs;
}

/** "-6ps.": a count with its unit. "2/pkt": what one costs. */
const countWord = (t: string) => {
  const per = /^\W*\d+(?:\.\d+)?\/([a-z]+)\W*$/i.exec(t)?.[1];
  if (per && isUnit(per)) return true;
  const unit = /^[^\da-z]*\d+(?:\.\d+)?([a-z]+)\W*$/i.exec(t)?.[1];
  return !!unit && isUnit(unit) && !/^(?:kgs?|kilos?|gms?|g|ml|ltrs?|l)$/i.test(unit);
};
/** Splits what stands before the amount into a name and its figures. */
function parts(before: Word[]): Pick<Goods, 'name' | 'middle' | 'sure'> {
  // The name ends with the last word that holds two letters side by side and is not a unit after a figure.
  let end = 0;
  before.forEach((w, i) => {
    if (
      /[a-z]{2}/i.test(w.text) &&
      !(i > 0 && ((/\d/.test(before[i - 1]!.text) && isUnit(w.text)) || countWord(w.text)))
    )
      end = i + 1;
  });
  const name = before.slice(0, Math.max(end, before.length ? 1 : 0));
  return {
    name: name.map((w) => w.text).join(' '),
    middle: before.slice(name.length),
    sure: name.length ? Math.min(...name.map((w) => w.piece.sure)) : 0,
  };
}

/** "200g x 15" is a size and a count. */
const SMALL = /^(?:gms?|g|ml)$/i;

/** The count and the rate where the writing runs into the name: "P1>10X1210", "TB-10e2060/-", "Nutra>1c/sx2240". They
 * stand only when they give the amount. */
function pairIn(
  before: Word[],
  amount: number,
): { name: string; qty: number; rate: number; unit: string; written: string } | null {
  const text = before.map((w) => w.text).join(' ');
  for (const m of [
    // "TB-10e2060": an @. In "Tide20" it is an e.
    ...text.matchAll(/(?:(?<=[\da-z/ ])\s?[x×*@]|(?<=\d)\s?e)\s?(\d[\d,]*(?:\.\d\d?)?)/gi),
  ].reverse()) {
    const figure = m[1]!.replaceAll(',', '');
    // The stroke of "2060/-" reads as one more figure.
    for (const r of /^\d{3,}[179]$/.test(figure) ? [figure, figure.slice(0, -1)] : [figure]) {
      const rate = Number(r);
      const qty = amount / 100 / rate;
      if (rate < 1 || qty > 999 || !Number.isInteger(qty)) continue;
      const left = /^(.*?)(\d+)\s?(c\/?[s5]|c1[s5]|[a-z]{0,6})\.?$/i.exec(text.slice(0, m.index));
      if (
        !left ||
        // "P1210x1240": the 12 belongs to the letter before it. "K1>12x100" is no 2 x 100.
        (left[2] !== String(qty) &&
          !(qty > 9 && /[a-z]$/i.test(left[1]!) && left[2]!.endsWith(String(qty)))) ||
        (left[3] && !isUnit(left[3]) && left[3].length > 3) ||
        SMALL.test(left[3]!)
      )
        continue;
      // "Soap 60 page 74 x 72 pcs": the unit stands with the count.
      const own = /^\s?([a-z]+)/i.exec(text.slice(m.index + m[0].length))?.[1];
      if (own && isUnit(own) && !left[3]) continue;
      const name = (left[1]! + left[2]!.slice(0, -String(qty).length))
        // "1X16=16X124": what the 16 is made of. The "Frame 6x9" is called so.
        .replace(/(\d+)\s?[x×*]\s?(\d+)\s?=?\s*$/i, (all, a, b) => (a * b === qty ? '' : all))
        .replace(/[^a-z\d)]+$/i, '');
      const unit =
        /^c/i.test(left[3]!) && !isUnit(left[3]!) ? 'case' : isUnit(left[3]!) ? left[3]! : '';
      return { name, qty, rate, unit, written: `${qty}${unit && ` ${unit}`} × ${rate}` };
    }
  }
  return null;
}

/** "3 peti  Oil  1500/-  4500": the rate stands before the amount, the count at the start of the line or right below it. */
function rateBefore(
  before: Word[],
  amount: number,
  below: Row | undefined,
): (Partial<Goods> & { qty: number; rate: number }) | null {
  const figure = /^\D?(\d{2,}(?:\.\d\d)?)[-/=~]+$/.exec(before.at(-1)?.text ?? '')?.[1];
  if (!figure || before.length < 2) return null;
  for (const r of /^\d{3,}[179]$/.test(figure) ? [figure, figure.slice(0, -1)] : [figure]) {
    const qty = amount / 100 / Number(r);
    if (!Number.isInteger(qty) || qty < 1 || qty > 999) continue;
    const alone = /^\W*(\d+)\W*$/.exec(before[0]!.text)?.[1];
    const here = alone === String(qty);
    // Of one the rate is the amount: only where the 1 is written.
    if (qty === 1 && !here) continue;
    if (!here && !below?.words.some((w) => w.text === String(qty))) continue;
    const unit = alone && isUnit(before[1]!.text) ? before[1]!.text : '';
    const name = before.slice(unit ? 2 : here ? 1 : 0, -1).map((w) => w.text);
    // "3 x 68/-": the count stands on the line.
    if (!here && /\d\s?[a-z]{0,6}\.?\s?[x×*@]$/i.test(name.join(' '))) continue;
    return {
      name: name.join(' '),
      qty,
      rate: Number(r),
      written: `${qty}${unit && ` ${unit}`} × ${r}`,
      ...(here ? { unit } : { doubt: true }),
    };
  }
  return null;
}

/** "2  1250  2500": the count and the rate in columns of their own. */
function inColumns(before: Word[], amount: number): boolean {
  const list = before.flatMap((w) => {
    const n = /^\W*(\d[\d,]*(?:\.\d\d?)?)(?:\/?[-=]*)$/.exec(w.text)?.[1];
    return n ? [Number(n.replaceAll(',', ''))] : [];
  });
  const [a = 0, b = 0] = list.slice(-2);
  return a > 1 && b > 1 && Math.min(a, b) <= 999 && Math.abs(a * b * 100 - amount) < 1;
}

/** What the count and the rate written before the amount come to: "10x2640", "12 peti Soap 298/-". */
function products(before: Word[]): number[] {
  const text = before.map((w) => w.text).join(' ');
  const [, n, unit, rate] =
    /(\d{1,3})\s?([a-z/]{0,6})\s?[x×*@]\s?(\d{2,6})\W*$/i.exec(text) ??
    /^\W*(\d{1,3}) ([a-z]+)\b.* \D?(\d{2,6})\/[-=~]+$/i.exec(text) ??
    [];
  if (!n || !rate || (unit && (SMALL.test(unit) || (!isUnit(unit) && unit.length > 3)))) return [];
  return (/^\d{3,}[179]$/.test(rate) ? [rate, rate.slice(0, -1)] : [rate]).map(
    (r) => Number(n) * Number(r) * 100,
  );
}

const HEAD =
  /\b(date|dt|no|bill|inv\w*|memo|ph\w*|mob\w*|gst\w*|m\/s|to|road|dist|pin)\b|\d[-/.]\d{1,2}[-/.]\d|\d{8}/i;
/** The likeliest readings of an amount, and those that leave out what is glued to it. */
const few = (list: Seen[]) => [
  ...list.filter((f) => !f.tail).slice(0, 5),
  ...list.filter((f) => f.tail).slice(0, 4),
];
/** Adds the lines up to a total that something else was read into. Not when a longer total fits as well, with the same
 * first figure missing in one of the lines: "120" for 2,120 and 815 of "282815" for 2,815. Nor when its commas stand
 * where they belong. The owner is told in any case. */
function cutTotal(lines: Seen[][], total: Seen, text: string) {
  if (/^\D*[1-9]\d?(?:,\d\d)*,\d{3}(?!\d)/.test(text)) return null;
  const tails = tailsOf(total, 2);
  const way = settle(lines, tails);
  if (!way) return null;
  const amounts = way.picks.map((p) => p.paise);
  const most = Math.max(...amounts);
  const lost = tails.some((t) => {
    const by = t.paise - way.total.paise;
    return amounts.some((a) => {
      const next = 10 ** String(Math.floor(a / 100)).length * 100;
      return (
        by >= next &&
        by < next * 10 &&
        by % next === 0 &&
        a + by < 15 * (a === most ? Math.max(1, ...amounts.filter((x) => x !== a)) : most)
      );
    });
  });
  return lost ? null : way;
}
/** Reads the figures with a dot like the others of the bill, without paise. */
function dotted(rows: Row[], cand: (Seen[] | null)[]): boolean {
  const dot = (i: number, f: Seen) => /\d\.\d/.test(rows[i]!.words[f.at]!.text.slice(f.cut));
  const small = cand.flatMap((c, i) => (c && c[0]!.paise < 1e4 && dot(i, c[0]!) ? [i] : []));
  const others = cand.flatMap((c, i) => (c && !small.includes(i) ? [c[0]!.paise] : []));
  if (
    small.length < 2 ||
    others.length < 3 ||
    others.filter((p) => p >= 1e4).length < others.length * 0.7
  )
    return false;
  for (const i of small) {
    const f = cand[i]![0]!;
    const { text } = rows[i]!.words[f.at]!;
    const all = text.slice(f.cut).replace(/\D/g, '');
    if (all.length > 2)
      cand[i] = [
        { ...f, paise: Number(all) * 100, cost: 0 },
        { ...f, cost: 1.5 },
      ];
  }
  return true;
}
/** "181188" among amounts of three and four figures: the "18" belongs to the quantity. */
function widen(rows: Row[], cand: (Seen[] | null)[], sure: boolean[]) {
  const long = (f: Figure) => String(Math.floor(f.paise / 100)).length;
  const all = cand.flatMap((c, i) => (c && !isTotal(rows[i]!) ? [long(c[0]!)] : []));
  const usual = all.sort((a, b) => a - b)[all.length >> 1] ?? 0;
  for (const [i, c] of cand.entries()) {
    const [f] = c ?? [];
    if (f && !sure[i] && all.length > 2 && long(f) >= Math.max(5, usual + 2))
      for (const t of tailsOf(f, 2))
        c!.push({ ...t, at: f.at, cut: f.cut + long(f) - long(t), tail: true, made: true });
  }
}

/** What an owner ticks a line off with. What was paid is known in `foot`. */
const NO_NAME =
  /^\W*(?:each|loose|khula|free|return(?:ed)?|not|come|came|aaya|nahi|nhi|short|done|okay|yes|chec?k(?:ed)?)\W*$/i;
/** "Rs 5" and "5/-" in a name are its 5. */
const joined = (t: string) =>
  plainName(t)
    .replace(/\brs(?=\W*\d)/g, '')
    .replaceAll(' ', '');
/** Reads a bill without a table: names on the left, amounts on the right, the total under them. The amount is the last
 * figure of a line: "Badi 12x10  120  2400". Only where that comes to no total may an earlier one be it: the last ones
 * are the sum so far, or stand on the paper beside the bill. */
export function handwritten(rows: Row[], today: string, names: string[] = []): Sheet {
  const read = numbered(rows);
  const own = names.map(joined);
  const called = (t: string) => own.some((n) => n.includes(joined(t)));
  // As it is written, first: nothing else is tried where that comes to the total.
  const asIs = readBy(read, today, called, {});
  if (asIs.sheet.adds && asIs.cost === Infinity) return asIs.sheet;
  const plain = asIs.strays ? readBy(read, today, called, { strays: true }) : asIs;
  const other = plain.others ? readBy(read, today, called, { strays: true, inner: true }) : null;
  // Without a total: every last figure is what the lines, or a few of them, come to so far.
  const running = plain.cost === Infinity && other?.running;
  const best = other && (running || other.cost < plain.cost - 0.01) ? other : plain;
  return asIs.cost < Infinity && asIs.cost <= best.cost + 0.01 ? asIs.sheet : best.sheet;
}
/** What is counted, not sold: "Page 2", "Bill No 5", "Bags 4". */
const COUNTED_ROW =
  /^(?:\W|\b(?:pages?|bill|memo|book|slip|invoice|challan|order|token|shop|sl|sr|no|nos|number|of|total|bags?|box(?:es)?|cartons?|ctns?|items?|pkts?|packets?|nags?|pieces|pcs|parcels?|bundles?|qty)\b)+[1-9]\W*$/i;

/** `strays`: a small last figure behind the amounts is left out, `strays` in the answer: one was seen.
 * `inner`: an earlier figure of the line that count times rate gives, or that ends where the amounts do, is the amount.
 * `others`: there are such lines. `running`: the last figures of them all are the sum so far. `cost`: how unlikely the
 * readings are that add up to the total. */
function readBy(
  read: Row[],
  today: string,
  called: (name: string) => boolean,
  drop: { strays?: boolean; inner?: boolean },
): { sheet: Sheet; cost: number; others: boolean; strays: boolean; running?: boolean } {
  const pairs = apart(read);
  const rows = read.map((r, i) => pairs?.[i]?.row ?? r);
  const cand = rows.map((r, i) => amountIn(r, today, pairs?.[i]?.paise));
  const wide = Math.max(1, ...rows.map((r) => r.right));
  const samePage = (i: number, k: number) => rows[i]!.page === rows[k]!.page;
  const x1 = (i: number, f: Seen) => rows[i]!.words[f.at]!.x1;
  /** Where the amounts of the lines around line `i` end. */
  const endsNow = () =>
    cand.map((_, i) => {
      const near = cand
        .flatMap((c, k) =>
          c && k !== i && samePage(i, k) && c[0]!.paise >= 1e4
            ? [[Math.abs(k - i), x1(k, c[0]!)]]
            : [],
        )
        .sort((a, b) => a[0]! - b[0]!)
        .slice(0, 5)
        .map((n) => n[1]!)
        .sort((a, b) => a - b);
      return near[near.length >> 1] ?? NaN;
    });
  let ends = endsNow();
  /** Count times rate gives it. */
  const proven = (i: number, f: Seen) => {
    const before = rows[i]!.words.slice(0, f.at);
    return (
      !!pairIn(before, f.paise) ||
      !!rateBefore(before, f.paise, undefined) ||
      inColumns(before, f.paise)
    );
  };
  /** Right of where the amounts end: on the paper beside it. */
  const beyond = (i: number, f: Seen) => rows[i]!.words[f.at]!.x0 > ends[i]! + wide * 0.03;
  /** The last figures of lines whose amount is one before them. */
  const dropped: (number | undefined)[] = [];
  let others = false;
  let strays = false;
  cand.forEach((c, i) => {
    // "Toffee 1    5": one digit is an amount where the amounts stand.
    const { words } = rows[i]!;
    const digit = (k: number) =>
      /^[1-9]$/.test(words[k]?.text ?? '') ? readFigure(rows[i]!, k, 1) : [];
    // "Hing 1x8    8  (3)": the number of the line.
    const at = words.findLastIndex((x) => !/^\(\d\)$/.test(x.text));
    const w = words[Math.max(0, at)]!;
    const lone = !c || w.x1 - x1(i, c[0]!) > wide * 0.1 ? digit(at) : [];
    if (
      lone.length &&
      /[a-z]{3}/i.test(rows[i]!.text) &&
      !COUNTED_ROW.test(rows[i]!.text) &&
      cand.some(
        (o, k) =>
          !!o &&
          k !== i &&
          samePage(i, k) &&
          o[0]!.paise >= 1e3 &&
          Math.abs(w.x1 - x1(k, o[0]!)) < wide * 0.04,
      )
    ) {
      cand[i] = lone;
      return;
    }
    if (!c || proven(i, c[0]!)) return;
    const inside = digit(c[0]!.at - 1);
    const other =
      inside.length && proven(i, inside[0]!) ? inside : amountIn(rows[i]!, today, 0, c[0]!.at);
    if (!other) return;
    const [f] = other;
    const last = c[0]!.paise;
    const off = beyond(i, c[0]!);
    const given = proven(i, f!);
    // "4500    27", "P1 10x24   240   27": the 27 is no amount of this bill.
    const stray = (off || given) && f!.paise >= 1e4 && last < 1e4 && last * 2 < f!.paise;
    const may = given || (off && Math.abs(x1(i, f!) - ends[i]!) < wide * 0.1);
    if (may && !stray) others = true;
    if (stray) strays = true;
    if (stray ? !drop.strays : !(drop.inner && may)) return;
    cand[i] = other;
    dropped[i] = last;
  });
  // The figures that were left out say nothing about where the amounts end.
  if (dropped.length) ends = endsNow();
  /** Those of them that are not the sum so far, or that of the lines since the last one. */
  const leftOut = (use: number[], amounts: number[]) => {
    let run = 0;
    let group = 0;
    const out = new Map<number, number>();
    use.forEach((i, k) => {
      run += amounts[k]!;
      group += amounts[k]!;
      const last = dropped[i];
      if (!last) return;
      if (Math.min(Math.abs(last - run), Math.abs(last - group)) > NEAR && last !== amounts[k])
        out.set(i, last);
      group = 0;
    });
    return out;
  };
  const sure = rows.map((_, i) => !!cand[i] && proven(i, cand[i]![0]!));
  widen(rows, cand, sure);
  const worked = cand.map((c, i) =>
    c && !sure[i] ? products(rows[i]!.words.slice(0, c[0]!.at)).filter((p) => p >= 1e3) : [],
  );
  // "2@18  34", "10@95  903", "5@12  57": net amounts. Then they are not what count times rate gives.
  const net = worked.filter((w) => w.length).length;
  const nets = net > 1 && net > sure.filter(Boolean).length;
  // The amount is not what the count and the rate beside it give: one of the three was read wrong. The total says which.
  cand.forEach((c, i) => {
    if (!c) return;
    const [f] = c;
    // Three figures that agree: another reading of one of them has to have a better reason.
    if (sure[i]) {
      cand[i] = [f!, ...c.slice(1).map((o) => ({ ...o, cost: o.cost + 3 }))];
      return;
    }
    const other = nets ? [] : worked[i]!;
    if (other.length)
      cand[i] = [
        { ...f!, cost: f!.cost + 2 },
        ...other.map((paise) => ({ ...f!, paise, cost: 1.5, made: true })),
        ...c.slice(1).map((o) => ({ ...o, cost: o.cost + 2 })),
      ];
  });
  const extra = rows.map(extraOf);
  const total = totalsOf(rows);
  /** Goods, or what goes on with the line above. */
  const word = (i: number) =>
    /[a-z]{3}/i.test(rows[i]!.text) &&
    !extra[i] &&
    !total[i] &&
    !rows[i]!.words.some((w) => dayOf(w.text, today, saysDate(rows[i]!)));
  // A name, and something that may be its size or its count.
  const named = (i: number) => /\d/.test(rows[i]!.text) && word(i);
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
  const beside = (i: number, k: number) =>
    !!cand[i] && !!cand[k] && Math.abs(x1(i, cand[i]![0]!) - x1(k, cand[k]![0]!)) < wide * 0.14;
  let run = 0;
  let of = 0;
  rows.forEach((r, i) => {
    const paise = cand[i]?.[0]!.paise ?? 0;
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
  // Figures without a name away from the amounts: a number of the page, or of the paper beside it.
  const bare = rows.flatMap((r, i) =>
    cand[i] && !carried[i] && !/[a-z]{2}/i.test(r.text) ? [i] : [],
  );
  const foreign = bare.filter((i) => beyond(i, cand[i]![0]!));
  const away = bare.filter((i) => Math.abs(x1(i, cand[i]![0]!) - ends[i]!) > wide * 0.17);
  const leave = (list: number[], out: boolean) =>
    list.forEach((i) => (carried[i] = loose[i] = out));
  type Way = {
    from: number;
    to: number;
    cost: number;
    picks: Seen[];
    total: Figure;
    use: number[];
    /** What the total looked like, when it is not that. */
    saw?: number;
    cut: boolean;
  };
  let best = null as Way | null;
  /** Belongs to the head of the bill. "Cuttack 753001" and "Tel 2345678 / 2345679" do; "Besan 10  121000" is a lakh. */
  const isHead = (r: Row) => {
    const figures = r.words.filter((w) => /\d/.test(w.text));
    const amongAmounts = () =>
      figures.some((w) =>
        cand.some((c, k) => !!c && rows[k] !== r && Math.abs(w.x1 - x1(k, c[0]!)) < wide * 0.05),
      );
    return HEAD.test(r.text) || (/\d{6}/.test(r.text) && (figures.length < 2 || !amongAmounts()));
  };
  /** An amount in the same column above line `s`. */
  const above = (s: number) =>
    cand.some((c, i) => !!c && i < s && c[0]!.paise >= 1e4 && beside(i, s) && !isHead(rows[i]!));
  /** Named goods with an amount in the same column stand above line `s`. */
  const dittoAbove = (s: number) =>
    cand.some((c, i) => !!c && i < s && !extra[i] && !total[i] && named(i) && beside(i, s));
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
          const list = few(cand[i]!);
          return /less|paid/.test(extra[i] ?? '')
            ? list.map((f) => ({ ...f, paise: -f.paise }))
            : list;
        });
        const plainly = settle(lines, few(sum.filter((f) => !f.tail)));
        // A scribble or the word "Total" beside it was read as part of it. Then every amount of the bill must be in it,
        // read as it stands, and no line may be without one.
        const cut =
          !plainly &&
          use.length > 1 &&
          !above(s) &&
          !rows.some((_, i) => i >= s - 1 && i < k && !cand[i] && (i < s ? named(i) : word(i)))
            ? cutTotal(
                lines.map((l) => l.filter((f, n) => !n || (f.made && !('tail' in f)))),
                sum[0]!,
                rows[k]!.words[sum[0]!.at]!.text,
              )
            : null;
        const way = plainly ?? cut;
        // Goods proven by count times rate stand above these: they are part of the bill.
        const p = sure.findLastIndex((y, i) => i < s && (y || total[i]));
        if (p >= 0 && !total[p] && !carried[p]) continue;
        if (!way || !use.some((i) => !extra[i] && (sure[i] || /[a-z]{2}/i.test(rows[i]!.text))))
          continue;
        // "21600  268880" and "Total 268880" under other lines like it: the sum so far, not one line and its total.
        if (use.length === 1 && above(s) && dittoAbove(s)) continue;
        // One line and its total: when they differ, either of the two can be the wrong one.
        if (way.total.cost > 3 || (use.length === 1 && way.cost > 2)) continue;
        // Goods go on below a sum without a word: the sum so far, also when a figure above it was read wrongly first.
        if (!total[k] && use.length > 1 && more(k)) {
          carried[k] = true;
          break;
        }
        // A figure without a name is taken along where it must be, never for its own sake.
        const cost = way.cost - 0.9 * use.filter((i) => /[a-z]/i.test(rows[i]!.text)).length;
        if (!best || cost < best.cost)
          best = {
            from: s,
            to: k,
            cost,
            picks: way.picks as Seen[],
            total: way.total,
            use: [...use],
            cut: !!cut,
            ...(cut ? { saw: sum[0]!.paise } : retold(way.total, sum)),
          };
      }
    }
  };
  // It is the sum so far only when the rest adds up without it. Else it is an amount whose name was not read: asked for.
  for (const list of [foreign, [], maybe, [...away, ...foreign]])
    if (!best) {
      leave(list, true);
      seek();
      if (!best) leave(list, false);
    }
  // Lines proven by count times rate need no stray figure of the page beside them.
  if (!best && sure.includes(true)) leave(foreign, true);
  // "1.80", "3.90" among amounts of hundreds: whoever writes no paise elsewhere only let the pen touch the paper.
  const asRead = [...cand];
  if (!best && dotted(rows, cand)) {
    seek();
    // Without a total that agrees nothing says so: they stay as written, for the owner to look at.
    if (!best)
      asRead.forEach((c, i) => {
        if (c !== cand[i]) cand[i] = c!.map((f) => ({ ...f, made: true }));
      });
  }
  // "8@210  1764", "Total 1680", "GST 84", "Total 1764": the lines as they are written come to a total further down.
  if (best) {
    const { use, picks, to } = best as Way;
    const written = use.reduce((n, i) => n + (extra[i] ? 0 : cand[i]![0]!.paise), 0);
    // Only an amount that was worked out: one that can be read so is no invention.
    const other = picks.some((f, n) => {
      const list = cand[use[n]!]!;
      return f.paise !== list[0]!.paise && !list.some((o) => !o.made && o.paise === f.paise);
    });
    if (
      other &&
      total.some((t, k) => t && k > to && Math.abs((cand[k]?.[0]!.paise ?? 0) - written) <= NEAR)
    )
      best = null;
  }
  // One line and the same figure below it is no proof: it can be a phone number written twice.
  if (best && best.use.length === 1 && !total[best.to] && cand.filter(Boolean).length > 3)
    best = null;

  /** `settled`: the total agrees with this reading. */
  const make = (
    i: number,
    f: Seen | null,
    { saw, left, settled }: { saw?: number; left?: number; settled?: boolean } = {},
  ): Goods => {
    const { words } = rows[i]!;
    const here = f ? words.slice(0, f.at) : words;
    if (f?.cut) here.push(partOf(words[f.at]!, 0, f.cut));
    const before = inOrder(here, called);
    const front = countFirst(before);
    const own = f ? words.slice(f.at + 1).filter((w) => /[a-z]{3}/i.test(w.text) && !isUnit(w.text) && !NO_NAME.test(w.text)) : []; // prettier-ignore
    const goods = {
      row: rows[i]!,
      ...parts(before),
      amount: f?.paise ?? null,
      qty: null,
      rate: null,
      unit: '',
      checked: false,
      // An amount worked out, not read: the total agrees, the paper is to be compared all the same.
      doubt: !!f?.made || !!f?.either || !!left,
      ...(front.length ? { front } : {}),
      ...(saw ? { saw } : {}),
      ...(left ? { left } : {}),
      ...(f?.word && !settled && !saw ? { word: f.word } : {}),
      // "paid", "cash", "baki" say nothing of the goods, and are never learnt as the name of one.
      ...(own.length && !onlyFootWords(own.map((w) => w.text).join(' '))
        ? {
            beside: {
              text: own.map((w) => w.text).join(' '),
              sure: Math.min(...own.map((w) => w.piece.sure)),
            },
          }
        : {}),
    };
    // Where the figures stand by themselves they are read as they are.
    const glued =
      /[a-z]\W*\d|\d[a-z]/i.test(goods.name) ||
      goods.middle.some((w) => /\dc\W?\w{1,2}\s?[x×]/i.test(w.text));
    const pair = f && glued ? pairIn(before, f.paise) : null;
    // Count times rate says which part of a word is the amount.
    const agreed = { word: undefined, doubt: !!f?.made || !!left, checked: true, middle: [] };
    if (pair) return { ...goods, ...pair, ...agreed };
    const count = f && rateBefore(before, f.paise, rows[i + 1]);
    if (count) return { ...goods, ...count, ...agreed, doubt: agreed.doubt || !!count.doubt };
    // Two figures that give the amount say more than one and its unit.
    const said = f && !inColumns(before, f.paise) ? countSaid(before, f.paise) : null;
    if (!said) return goods;
    const { name, ...counted } = said;
    const { more } = said;
    const behind = more ? ` ${more.free ? '+' : ''}${more.qty} ${more.unit}`.trimEnd() : '';
    return {
      ...goods,
      name,
      middle: [],
      said: counted,
      written: `${said.qty} ${said.unit}${behind}`,
    };
  };
  /** Letters and a count stand before the amount. */
  const counted = (r: Row, f: Seen) => {
    const before = r.words.slice(0, f.at + 1).map((w) => w.text);
    before.push(before.pop()!.slice(0, f.cut));
    return (
      /[a-z]/i.test(before.join('')) &&
      (/\d/.test(before.slice(1).join('') || before[0]!.slice(2)) ||
        // "7 Up 50"
        (/^\d{1,2}$/.test(before[0]!) && /[a-z]{2}/i.test(before[1] ?? ''))) &&
      !isHead(r)
    );
  };
  const sheet = (use: number[], goods: Goods[], from: number, end: number, sum: number | null) => {
    /** A total that was cut proves nothing about a line that is missing. */
    const adds =
      sum !== null && Math.abs(goods.reduce((n, g) => n + (g.amount ?? 0), 0) - sum) <= NEAR;
    return {
      goods,
      head: rows.slice(0, from),
      foot: rows.slice(end + 1),
      extras: rows.filter((_, i) => i >= from && i !== end && extra[i]),
      missed: rows.filter((r, i) => {
        if (loose[i] && i < end) return true;
        // A line of another photo that has a total of its own.
        if (i < from && rows[i]!.page !== rows[from]?.page && cand[i] && named(i) && !isHead(r))
          return true;

        if (i >= end || use.includes(i) || extra[i] || total[i] || carried[i]) return false;
        // "K1 -6 Dz 1812", above the ones that add up: goods with a short name.
        const f = cand[i]?.[0];
        if (f && i < from && counted(r, f) && (beside(i, end) || f.cut > 0)) return true;
        if (!/[a-z]{3}/i.test(r.text)) return false;
        // More lines with an amount in the same column, above the ones that add up.
        if (i < from && beside(i, end) && !isHead(r)) return true;
        // Where the lines add up, a name alone is the rest of the one above it.
        const counts = r.words.filter((w) => /\d/.test(w.text)).length;
        if (adds && !(best?.cut && i === from - 1))
          return named(i) && (i > from || (i === from - 1 && counts > 1 && !isHead(r)));
        // Right above the first line there may be one whose amount could not be read, or the date and the number.
        return i > from || (i === from - 1 && !isHead(r));
      }),
      total: sum,
      adds,
    };
  };
  if (best) {
    const { from, to, picks, use } = best;
    const left = leftOut(
      use,
      picks.map((p) => p.paise),
    );
    const goods = use.flatMap((i, n) =>
      extra[i]
        ? []
        : [
            make(i, picks[n]!, {
              ...retold(picks[n], cand[i]),
              left: left.get(i),
              settled: true,
            }),
          ],
    );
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
      const paise = cand[i]![0]!.paise;
      const more = between.reduce((n, k) => n + cand[k]![0]!.paise, 0);
      if (between.length && Math.abs(best.total.paise + more - paise) <= NEAR) {
        goods.push(...between.map((k) => make(k, cand[k]![0]!)));
        use.push(...between);
        sum = paise - later;
        end = i;
        break;
      }
      between.push(i);
    }
    const saw: [number, number][] = best.saw ? [[best.saw, best.total.paise]] : [];
    const bill = billTotal(sum, sum, rows.slice(end + 1), null, undefined, 0, saw);
    const besideTotal = dropped[to];
    return {
      cost: best.cost,
      others,
      strays,
      sheet: {
        ...sheet(use, goods, from, end, bill),
        ...(saw.length ? { saw } : {}),
        ...(besideTotal && Math.abs(besideTotal - best.total.paise) > NEAR
          ? { left: besideTotal }
          : {}),
      },
    };
  }
  // Nothing adds up. The amounts stand in one column at the right; the total is the row that says so, or the biggest
  // figure without a name, below the others.
  const right = cand
    .flatMap((c, i) => (c ? [rows[i]!.words[c[0]!.at]!.x1] : []))
    .sort((a, b) => a - b);
  const edge = right[Math.floor(right.length * 0.6)] ?? 0;
  const inColumn = cand.map(
    // "Soap-6pkt-444": in one word with its name it stands where the name ends.
    (c, i) =>
      !!c &&
      (Math.abs(x1(i, c[0]!) - edge) < wide * 0.14 ||
        sure[i] ||
        (c[0]!.cut > 0 && (named(i) || /^[a-z]\w?\W/i.test(rows[i]!.text)))),
  );
  let end = rows.findIndex((_, i) => inColumn[i] && i > 0 && total[i]);
  if (end < 0) {
    const most = Math.max(0, ...cand.map((c, i) => (inColumn[i] ? c![0]!.paise : 0)));
    end = rows.findIndex(
      (r, i) =>
        inColumn[i] &&
        i > 1 &&
        cand[i]![0]!.paise === most &&
        !/[a-z]{2}/i.test(r.text) &&
        !r.words.slice(0, cand[i]![0]!.at).some((w) => /[a-z]\W?\d|\d[a-z]/i.test(w.text)) &&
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
  // Figures among them that are not taken for goods: the owner is told.
  rows.forEach((_, i) => {
    if (cand[i] && i > first && i < stop && !use.includes(i) && !extra[i]) loose[i] = true;
  });
  // A lakh, and twenty times the usual line of a bill that does not add up: to be looked at. Ten lakh: no amount.
  const sizes = use.flatMap((i) => (inColumn[i] ? [cand[i]![0]!.paise] : [])).sort((a, b) => a - b);
  const most = Math.max(1e7, 20 * (sizes[sizes.length >> 1] ?? 0));
  // Unless count times rate gives it, or the total is as big.
  const below = end < 0 ? 0 : cand[end]![0]!.paise;
  const left = leftOut(
    use,
    use.map((i) => (inColumn[i] ? cand[i]![0]!.paise : 0)),
  );
  const goods = use
    .filter((i) => !extra[i])
    .map((i) => {
      const f = inColumn[i] ? cand[i]![0]! : null;
      const more = { left: left.get(i) };
      if (!f || f.paise <= most || sure[i] || f.paise <= below) return make(i, f, more);
      return make(i, f.paise < 1e8 ? { ...f, made: true } : null, more);
    });
  const sum = goods.reduce((n, g) => n + (g.amount ?? 0), 0);
  const seen = end < 0 ? null : billTotal(sum, null, rows.slice(end), null);
  const said = seen ?? (end < 0 ? null : cand[end]![0]!.paise);
  // The lines were read and come to nothing like it: "Total" or a stroke was read as a part of the figure.
  const wrong =
    said !== null && goods.every((g) => g.amount !== null) && said > Math.max(1e7, 20 * sum);
  const besideTotal = end < 0 ? undefined : dropped[end];
  return {
    cost: Infinity,
    others,
    strays,
    running: !left.size && use.some((i) => dropped[i]),
    sheet: {
      ...sheet(use, goods, first < 0 ? rows.length : first, stop, wrong ? null : said),
      ...(besideTotal ? { left: besideTotal } : {}),
    },
  };
}

/** Every whole or part number that can be seen in the figures of a line, in the order written. */
/** "Rs", "₹" or "@": the figure behind it is money. */
export const MONEY = /(?:\brs\.?|[₹@])\s*$/i;
export function numbersIn(
  words: Word[],
  /** The first figure stands behind one of those. */
  money = false,
): { value: number; sure: number; unit: string; after: string; digits: string; rate?: true }[] {
  const text = words.map((w) => w.text).join(' ');
  const sure = Math.min(1, ...words.map((w) => w.piece.sure));
  return [
    ...text.matchAll(
      /([x×X*@=/+-]?)\s*(\d+(?:\.\d+)?)(\/-|\s?\/\s?[a-zA-Z]{1,8}\b)?\s*([a-zA-Z]*)/g,
    ),
  ].flatMap((m, i) => {
    const value = plainFigure(m[2]!);
    // "54/-", "54/pc", "Rs 54" and an "@54" that begins are money, never a count. Of "54 @ 18" the price says which.
    const paid =
      m[3] || (m[1] === '@' && !i) || (money && !i) || MONEY.test(text.slice(0, m.index));
    const rate = paid ? { rate: true as const } : {};
    return value === null
      ? []
      : [{ value, sure, unit: m[4]!, after: m[1]!, digits: m[2]!, ...rate }];
  });
}
