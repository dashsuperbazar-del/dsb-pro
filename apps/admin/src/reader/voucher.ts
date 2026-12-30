import { figuresIn, plainFigure, retold, type Figure } from './figures';
import { endFigure, extraOf, isTotal, onlyFootWords } from './foot';
import { type Goods, type Sheet } from './handwritten';
import { isUnit } from './said';
import { countIn, nearly, packFrom, weightUnit } from './packs';
import type { Row, Word } from './rows';
import { NEAR, settle } from './sums';

/** "55.80/Kg", "480.00/pkt": a rate and what it is for, in one word. Accounting programs print it so. */
const RATE = /^\W{0,2}(\d[\d,]*(?:\.\d{1,3})?)\/([a-z][a-z0-9]{0,6})\W?$/i;
/** "27-Dec-26 To Sales A/c": a voucher starts. */
const HEAD = /\b(?:sales|purchases?)\W{0,2}\s*a\W?\s?c\b/i;
/** "By Credit Note A/c", "By Sales Return": goods that went back. */
const BACK = /\b(?:credit\s*note|debit\s*note|(?:sales?|purchases?)\s*returns?)\b/i;
/** "New Ref 3610  86,490.00 Dr": what the voucher comes to, and its number. */
const REF = /\b(?:new|agst)\s*\.?\s*ref\b\.?\s*([a-z0-9][a-z0-9/-]{0,24})?/i;

type Line = {
  row: Row;
  name: string;
  words: Word[];
  counted: ReturnType<typeof countIn>;
  /** "20- 0": what is loose is written too. */
  dash: boolean;
  /** The count and the rate as they stand there. */
  figures: Word[];
  unit: string;
  rate: number | null;
  per: string;
  list: Figure[];
};
/** The amount at the end of a row: rupees and paise. */
function amountOf(row: Row): { at: number; list: Figure[] } | null {
  for (let i = row.words.length - 1; i >= Math.max(0, row.words.length - 3); i--) {
    const w = row.words[i]!;
    if (!/\d\.\d\d\D{0,2}$/.test(w.text) || w.text.includes('/')) continue;
    const list = figuresIn(w.piece, w.from, w.to).filter(
      // Printed with its paise: "10,250.00" is never 1025000.
      (f, _, all) => !all.some((g) => g.cost < f.cost && [10, 100].includes(f.paise / g.paise)),
    );
    if (list.length) return { at: i, list };
  }
  return null;
}
function lineOf(row: Row): Line | null {
  const words = row.words;
  const r = words.findLastIndex((w) => RATE.test(w.text));
  const end = amountOf(row);
  if (r < 1 || !end || end.at <= r) return null;
  const [, figure, per] = RATE.exec(words[r]!.text)!;
  const perUnit = weightUnit(per!) ?? per!.toLowerCase();
  let to = r;
  let unit = '';
  if (isUnit(words[to - 1]!.text)) unit = words[--to]!.text.replace(/\W/g, '');
  let counted: Line['counted'];
  // "20- 0", "5-0", "5": in one word or two.
  const two = to > 1 && /^\d{1,4}[-–]?$/.test(words[to - 2]!.text) ? words[to - 2]!.text : '';
  const one = to > 0 ? words[to - 1]!.text : '';
  const apart = two && /^[-–]?\d{1,3}$/.test(one) && (/[-–]/.test(two + one) || one === '0');
  if (apart) counted = countIn(`${two.replace(/\D/g, '')}-${one.replace(/\D/g, '')}`);
  else counted = countIn(one);
  // "90.500 Kg"
  if (!counted && unit && /^\d{1,5}\.\d{1,3}$/.test(one))
    counted = { count: Number(one), loose: 0 };
  const at = to;
  if (counted) to -= apart ? 2 : 1;
  const name = words.slice(0, to);
  return {
    row,
    // "50KG" was taken apart as a figure and its unit; in a name it is one word.
    name: name
      .map((w) => w.text)
      .join(' ')
      .replace(/(\d) (?=(?:kgs?|gms?|g|ltrs?|l|ml)\b)/gi, '$1'),
    words: name,
    counted,
    dash: /[-–]/.test(two && apart ? two + one : one),
    figures: [...words.slice(to, at), words[r]!],
    unit,
    rate: plainFigure(figure!),
    per: perUnit,
    list: end.list,
  };
}

type Voucher = { from: number; to: number; ref: number | null; at: number[]; headed: boolean };
/** Reads a voucher as accounting programs show it in a ledger: goods without headings, each with "rate/unit". Null when
 * nothing on the photo looks like that. */
export function vouchers(rows: Row[]): Sheet | null {
  const lines = rows.map(lineOf);
  const back = rows.map((r, i) => !lines[i] && BACK.test(r.text));
  const head = rows.map((r, i) => !lines[i] && (HEAD.test(r.text) || back[i]!));
  const ref = rows.map((r, i) => !lines[i] && REF.test(r.text));
  // Proof that these are goods: one of them, at least, is quantity × rate.
  const proved = (l: Line) => {
    const amount = l.list[0]!.paise;
    if (!l.counted || !l.rate) return false;
    return weightUnit(l.per) && !weightUnit(l.unit)
      ? !!packFrom({ ...l.counted, unit: l.unit }, l.per, l.rate * 100, amount)
      : Math.abs(l.counted.count * l.rate * 100 - amount) <= Math.max(NEAR, amount * 0.002);
  };
  // A rate with its unit stands on other bills too: a voucher has its head or its reference.
  if (![...head, ...ref].some(Boolean) || !lines.some((l) => l && proved(l))) return null;

  // A photo of a ledger can show more than one bill, and parts of others.
  const all: Voucher[] = [];
  let now: Voucher | null = null;
  let start = 0;
  rows.forEach((_, i) => {
    if (head[i]) {
      now = null;
      start = i;
    } else if (ref[i]) {
      if (now) now.ref ??= i;
      now = null;
      start = i + 1;
    } else if (lines[i]) {
      if (!now) all.push((now = { from: start, to: i, ref: null, at: [], headed: !!head[start] }));
      now.to = i;
      now.at.push(i);
    }
  });
  const ends = (v: Voucher) => {
    if (v.ref !== null) return v.ref;
    const next = rows.findIndex((_, i) => i > v.to && (head[i] || ref[i]));
    return next < 0 ? rows.length : next;
  };
  const read = all.map((v) => one(rows, lines, v, ends(v)));
  // The whole one, from its head to its number; of two such, the longer one.
  const whole = (i: number) => Number(all[i]!.headed) + Number(all[i]!.ref !== null);
  const [first] = read
    .map((s, i) => ({ s, whole: whole(i), gone: back[all[i]!.from]! }))
    .sort(
      (a, b) =>
        Number(a.gone) - Number(b.gone) ||
        b.whole - a.whole ||
        b.s.goods.length - a.s.goods.length ||
        Number(b.s.adds) - Number(a.s.adds),
    );
  const pick = first!.s;
  const others = read.filter((s) => s !== pick);
  // Who it is from stands above the first of them; each has its own date.
  const top = rows.slice(0, all[0]!.from);
  return {
    ...pick,
    ...(first!.gone ? { back: true } : {}),
    day: pick.head,
    head: [...top, ...pick.head],
    ...(others.length ? { others: others.map((s) => s.no ?? '') } : {}),
  };
}

function one(rows: Row[], lines: (Line | null)[], v: Voucher, end: number): Sheet {
  const last = v.ref ?? v.to + 1;
  const right = v.at.map((i) => rows[i]!.right).sort((a, b) => a - b)[v.at.length >> 1]!;
  const wide = Math.max(1, ...rows.map((r) => r.right));
  const list: (Line & { extra?: boolean })[] = [];
  const extras: Row[] = [];
  // Above the first line that could be read, or below the last: goods too, when they have a rate or an amount.
  const under = (row: Row) => {
    const amount = amountOf(row);
    return !!amount && Math.abs(row.words[amount.at]!.x1 - right) < wide * 0.06;
  };
  const goodsToo = (row: Row) =>
    /[a-z]{3}/i.test(row.text) &&
    !extraOf(row) &&
    !isTotal(row) &&
    !onlyFootWords(row.text) &&
    (under(row) || row.words.some((w, i) => i > 0 && RATE.test(w.text)));
  const outside = [
    ...rows.slice(v.headed ? v.from + 1 : v.from, v.at[0]!),
    ...rows.slice(last, v.ref === null ? end : last),
  ];
  const missed: Row[] = outside.filter(goodsToo);
  for (let i = v.at[0]!; i < last; i++) {
    const row = rows[i]!;
    const l = lines[i];
    if (l) {
      list.push(l);
      continue;
    }
    if (extraOf(row)) {
      extras.push(row);
      continue;
    }
    if (isTotal(row) || !/[a-z]{3}/i.test(row.text)) continue;
    // Its amount stands under the others: goods, whose quantity or rate was not read.
    const amount = amountOf(row);
    if (amount && under(row) && !onlyFootWords(row.text))
      list.push({
        row,
        name: row.words.slice(0, amount.at).map((w) => w.text).join(' '),
        words: row.words.slice(0, amount.at),
        counted: null,
        dash: false,
        figures: [],
        unit: '',
        rate: null,
        per: '',
        list: amount.list,
      }); // prettier-ignore
    else if (/\d/.test(row.text)) missed.push(row);
  }
  // Right above the first line there may be one that was not read whole. The head of the voucher is no line.
  const head = rows.slice(v.from, v.at[0]!);
  const total = v.ref === null ? [] : endFigure(rows[v.ref]!);
  const way = settle(
    list.map((l) => l.list.slice(0, 5)),
    total.slice(0, 4),
  );
  const dashes = list.some((l) => l.dash);
  const goods = list.map((l, i): Goods => {
    const amount = way?.picks[i]!.paise ?? l.list[0]!.paise;
    const paise = (l.rate ?? 0) * 100;
    const weight = weightUnit(l.per);
    const n = paise ? amount / paise : 0;
    const fits = (q: number) => Math.abs(q * paise - amount) <= nearly(q);
    // "90" at a rate per kg for 90 kg: the count is in kg.
    const inIt = !l.unit && !!l.counted && !l.counted.loose && fits(l.counted.count);
    const pack =
      l.counted && paise && weight && !weightUnit(l.unit) && !inIt
        ? packFrom({ ...l.counted, unit: l.unit || 'pkt' }, weight, paise, amount)
        : null;
    // Nothing but these figures says what a pack holds. "30" among "20- 0" and "5- 0" may be "3- 0".
    const doubt =
      !!pack && (!l.unit || (dashes && !l.dash) || l.figures.some((w) => w.piece.sure < 0.93));
    // Priced by the pack, or a rate whose count does not give the amount.
    const whole = !pack && !!l.counted && !l.counted.loose && fits(l.counted.count);
    const loose = !pack && !!l.counted?.loose && !weight;
    return {
      row: l.row,
      name: l.name,
      amount,
      middle: [],
      written: [
        l.counted
          ? `${l.counted.count}${l.counted.loose ? `-${l.counted.loose}` : ''} ${l.unit}`.trim()
          : '',
        l.rate === null ? '' : `${l.rate.toFixed(2)}/${l.per}`,
      ]
        .filter(Boolean)
        .join(' '),
      // "2-6 pkt" priced by the pack: so many packs and a part of one.
      qty: whole ? l.counted!.count : loose && n > 0 ? Math.round(n * 1000) / 1000 : null,
      rate: l.rate,
      // The count was not read: so many kg, by the rate.
      ...(!l.counted && n >= 1 && fits(Math.round(n)) ? { worked: Math.round(n) } : {}),
      unit: pack || whole || loose ? l.unit || l.per : l.counted ? '' : l.per,
      ...(pack ? { pack } : {}),
      checked: whole,
      sure: Math.min(1, ...l.words.map((w) => w.piece.sure)),
      ...(loose || doubt ? { doubt: true } : {}),
      ...(whole ? {} : retold(way?.picks[i], l.list)),
    };
  });
  const sum = goods.reduce((n, g) => n + (g.amount ?? 0), 0);
  const said = way?.total.paise ?? total[0]?.paise ?? null;
  const { saw } = retold(way?.total, total);
  const no = v.ref === null ? null : REF.exec(rows[v.ref]!.text)?.[1];
  return {
    goods,
    head,
    foot: [],
    extras,
    missed,
    total: said,
    ...(way && saw ? { saw: [[saw, way.total.paise]] } : {}),
    adds: said !== null && Math.abs(said - sum) <= NEAR,
    ...(no && /\d/.test(no) ? { no } : {}),
  };
}
