import { figuresIn, plainFigure, rupeesInWords, retold, type Figure } from './figures';
import {
  besideFigure,
  near as same,
  oddRows,
  billTotal,
  endFigure,
  explain,
  extraOf,
  isCarried,
  isTotal,
  itemsIn,
  onlyFootWords,
  TAX,
} from './foot';
import { type Goods, type Sheet } from './handwritten';
import { isUnit } from './said';
import { countIn, packFrom, weightUnit, type Pack } from './packs';
import type { Row, Word } from './rows';
import { NEAR, settle } from './sums';
import { besideBill } from './taken';

type Kind = 'no' | 'name' | 'qty' | 'free' | 'rate' | 'per' | 'disc' | 'tax' | 'amount' | 'other';
type Column = { kind: Kind; x0: number; x1: number };
const HEADS: [Kind, RegExp][] = [
  ['no', /^(s\.?n\.?|sr\.?|sl\.?|s\.?no\.?|no\.?)$/i],
  ['name', /^(desc\w*|particulars?|products?|items?|goods|material)$/i],
  ['free', /^(free|sch\.?qty)$/i],
  ['qty', /^(qty\.?|quantity|quan\w*|qnty\.?)$/i],
  ['per', /^(per|unit|uom)$/i],
  ['disc', /^(disc?\.?|discount|disc\.?%|dis\.?%)$/i],
  ['tax', /^([sci]?gst\.?%?|tax\.?%?|vat)$/i],
  ['amount', /^(amount|amt\.?|total|value|net\.?amt\.?)$/i],
  ['rate', /^(rate|price|p\.?rate|cost)$/i],
  ['other', /^(pack|batch|exp\.?|hsn.*|n?\.?m\.?r\.?p\.?|mfg|mfr|code|barcode|sch\.?)$/i],
];
const kindOf = (w: Word): Kind | null => {
  // "Amount(₹)", "Rate(Rs.)"
  const t = w.text.replace(/(.)\(.{0,5}$/, '$1').replace(/[:|()₹]/g, '');
  return HEADS.find(([, re]) => re.test(t))?.[0] ?? null;
};

/** The table's heading, when this row is one: it names the goods or the quantity, and the amount. */
function headings(row: Row): Column[] | null {
  const cols: Column[] = [];
  for (const w of row.words) {
    const kind = kindOf(w);
    const last = cols.at(-1);
    // "GST Rate": that of the tax, not of the goods.
    if (kind === 'rate' && last?.kind === 'tax' && w.x0 - last.x1 < (row.bottom - row.top) * 0.7)
      last.x1 = w.x1;
    else if (kind) cols.push({ kind, x0: w.x0, x1: w.x1 });
  }
  const has = (k: Kind) => cols.some((c) => c.kind === k);
  if (cols.length < 3 || !(has('amount') || has('rate')) || !(has('name') || has('qty')))
    return null;
  // "Rice Rs 20 rate 24 qty 12" by hand are goods.
  const told = row.words.filter(
    (w, i) => /^(?:qty|rate)$/.test(kindOf(w) ?? '') && /^\W*\d/.test(row.words[i + 1]?.text ?? ''),
  );
  if (told.length > 1) return null;
  // "Total Qty : 22   Invoice Total 629.00"
  if (isTotal(row) && endFigure(row).length) return null;
  // "Total" in a heading may stand for the amount column; the last one counts.
  const last = cols.map((c) => c.kind).lastIndexOf('amount');
  return cols.map((c, i) => (c.kind === 'amount' && i !== last ? { ...c, kind: 'other' } : c));
}

/** Which column a word stands in: the one it overlaps, else the nearest. Names run on to the right. */
function columnOf(w: Word, cols: Column[]): Kind {
  let best: Kind = 'other';
  let least = Infinity;
  for (const c of cols) {
    const over = Math.min(w.x1, c.x1) - Math.max(w.x0, c.x0);
    const off = over > 0 ? -over : -over + Math.abs((w.x0 + w.x1 - c.x0 - c.x1) / 2) * 0.2;
    if (off < least) {
      least = off;
      best = c.kind;
    }
  }
  return best;
}

type Cells = Partial<Record<Kind, Word[]>>;
function cellsOf(row: Row, cols: Column[]): Cells {
  const out: Cells = {};
  const name = cols.find((c) => c.kind === 'name');
  const next = name && cols.filter((c) => c.x0 > name.x1).sort((a, b) => a.x0 - b.x0)[0];
  const prev = name && cols.filter((c) => c.x1 < name.x0).sort((a, b) => b.x1 - a.x1)[0];
  let was: Kind = 'other';
  row.words.forEach((w, i) => {
    // Everything between the neighbours of the name column is the name, figures too: "200 GM HALDI".
    const mid = (w.x0 + w.x1) / 2;
    const inName =
      name &&
      mid > (prev ? prev.x1 : -1) &&
      mid < (next ? next.x0 : Infinity) &&
      w.x1 < (next ? next.x0 + (next.x1 - next.x0) * 0.4 : Infinity);
    let kind: Kind = inName ? 'name' : columnOf(w, cols);
    // A unit written after a figure belongs to that figure: "12 PKT" under Pack is the size of a carton, not the unit.
    if (isUnit(w.text) && i > 0 && /^\d/.test(row.words[i - 1]!.text) && kind !== 'name')
      kind = was === 'other' ? 'other' : 'per';
    was = kind;
    (out[kind] ??= []).push(w);
  });
  return out;
}

/** `part`: "5%" is a figure of the column. No quantity, rate or amount is written so. */
const num = (list: Word[] | undefined, part = false): number | null => {
  for (const [i, w] of (list ?? []).entries()) {
    if (!part && (/%$/.test(w.text) || list![i + 1]?.text === '%')) continue;
    const n = plainFigure(w.text.replace(/%$/, ''));
    if (n !== null) return n;
  }
  return null;
};
/** The two units of such a line: that of the count and that of the rate. */
type Packed = {
  count: number;
  loose: number;
  unit: string;
  of: string;
  dash: boolean;
  dim: boolean;
};
function packedIn(c: Cells): Packed | null {
  const units = (c.per ?? []).map((w) => w.text).filter(isUnit);
  const [unit, of] = [units[0], weightUnit(units.at(-1) ?? '')];
  const counted = countIn((c.qty ?? []).map((w) => w.text).join(''));
  return units.length > 1 && unit && of && !weightUnit(unit) && counted
    ? {
        ...counted,
        unit: unit.replace(/\W/g, ''),
        of,
        dash: (c.qty ?? []).some((w) => /[-–]/.test(w.text)),
        dim: [...(c.qty ?? []), ...(c.rate ?? [])].some((w) => w.piece.sure < 0.93),
      }
    : null;
}
const END =
  /\b(sub\s*-?\s*total|total|grand|amount chargeable|rupees|in words|round\w*|taxable|e\.?\s*&\s*o)\b/i;

/** Written under an item, about the same item. */
const DETAIL = /^\W*(batch|b\.?\s*no|lot|exp|mfg|hsn|mrp|m\.r\.p)\b/i;
/** No name of anything: such a detail, the tax, a size or a unit. */
const nameless = (name: string) =>
  DETAIL.test(name) ||
  !name
    .replace(/\b[csiu]?gst\b|[^a-z\s]/gi, ' ')
    .split(/\s+/)
    .some((w) => w.length > 1 && !isUnit(w));

/** The tax beside a line, in percent. "9%" beside "27.92": the rate is the one that says so. */
function taxOf(c: Cells): number {
  // "5 %" is read as two words.
  const said = (c.tax ?? []).filter((w, i, all) => /\d%$/.test(w.text) || all[i + 1]?.text === '%');
  return (said.length ? said : (c.tax ?? []))
    .map((w) => plainFigure(w.text.replace(/%$/, '')) ?? 0)
    .filter((n) => n <= 40)
    .reduce((n, t) => n + t, 0);
}

/** A printed "10250.00" is never 1025000. By hand the dot can be the pen touching the paper, here it is a dot. */
const readings = (w: Word): Figure[] => {
  const list = figuresIn(w.piece, w.from, w.to);
  return /\d\.\d\d\D*$/.test(w.text)
    ? list.filter(
        (f) => !list.some((g) => g.cost < f.cost && [10, 100].includes(f.paise / g.paise)),
      )
    : list;
};

const DATE = /^\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}$/;
/** The head of a bill, printed again on its next page. */
const LETTER =
  /\bgstin\b|\b(?:invoice|bill|inv|challan|order|po)\.?\s*(?:no|number|date|dt)\b|\b(?:date|phone|ph|mob\w*)\s*[.:]/i;
/** The name and, below it, its figures: one line of the bill. */
const join = (a: Row, b: Row): Row => ({
  ...b,
  top: Math.min(a.top, b.top),
  bottom: Math.max(a.bottom, b.bottom),
  left: Math.min(a.left, b.left),
  right: Math.max(a.right, b.right),
  words: [...a.words, ...b.words],
  text: `${a.text} ${b.text}`,
});

/** More than this of one thing is a code read as a quantity. */
const MANY = 9999;
/** Where goods go on below a total: the bill has a further page, or a sum for each tax rate. -1 when it is over. */
function goOn(rows: Row[], from: number, cols: Column[]): number {
  let head = -1;
  /** The row above holds a name and nothing else, as on a till roll. */
  let over = -1;
  for (let i = from; i < rows.length; i++) {
    const again = headings(rows[i]!);
    if (again) {
      cols = again;
      head = i;
      continue;
    }
    const c = cellsOf(rows[i]!, cols);
    const name = (c.name ?? []).map((w) => w.text).join(' ');
    const [qty, rate, amount] = [num(c.qty), num(c.rate), num(c.amount)];
    const said = /[a-z]{3}/i.test(name) && !onlyFootWords(name) && !extraOf(rows[i]!);
    if (said && !qty && !rate && !amount) {
      over = i;
      continue;
    }
    if (!said && (over !== i - 1 || !nameless(name))) continue;
    const first = said ? i : over;
    // Under a heading of its own, two of the three are enough.
    if (head >= 0 && [qty, rate, amount].filter(Boolean).length > 1) return head;
    if (!qty || qty > MANY || !amount) continue;
    // Without a heading of its own only the arithmetic says that a row down there is goods.
    const off = 1 - Math.min(99, num(c.disc, true) ?? 0) / 100;
    const fits = (n: number) =>
      [n, n * off, n / 100, (n * off) / 100].some(
        (v) => Math.abs(v - amount) <= Math.max(0.5, amount * 0.002),
      );
    const unit = c.per?.some((w) => isUnit(w.text));
    if (rate && (fits(qty * rate) || fits(qty * rate * (1 + taxOf(c) / 100)))) return first;
    if (unit && said) return first;
  }
  return -1;
}

/** Reads a bill with a printed table, or null when there is none. */
export function printed(rows: Row[]): Sheet | null {
  const top = rows.findIndex((r) => headings(r));
  if (top < 0) return null;
  let cols = headings(rows[top]!)!;
  type Line = Goods & {
    list: Figure[];
    tax: number;
    cut: number;
    ways: number[];
    read: boolean;
    /** "10-0 pkt | 55.50 | Kg": counted in packs, priced by weight. */
    packed: Packed | null;
  };
  const lines: Line[] = [];
  const extras: Row[] = [];
  const missed: Row[] = [];
  /** Sums of a part of the goods: of a page, or of one tax rate. */
  const sums: number[] = [];
  let end = rows.length;
  let empty = 0;
  /** On a till roll the name stands above its figures: a name without figures, for the row below it. */
  let held: Row | null = null;
  /** Whether that is so here: the first line without a name of its own says it. */
  let roll: boolean | null = null;
  /** The last line has no name beside its figures. */
  let above = false;
  /** The row above was read as the rest of the last line's name. */
  let tail: { line: Line; name: string; row: Row } | null = null;
  for (let i = top + 1; i < rows.length; i++) {
    let row = rows[i]!;
    const was = tail;
    tail = null;
    const again = headings(row);
    if (again) {
      // What stands above the table of a further page is its letterhead, but for goods that were read whole.
      if (row.page > rows[top]!.page) {
        const keep = (r: Row) => r.page !== row.page;
        missed.splice(0, missed.length, ...missed.filter(keep));
        extras.splice(0, extras.length, ...extras.filter(keep));
        const goods = lines.filter((l) => keep(l.row) || (l.qty !== null && l.rate !== null));
        lines.splice(0, lines.length, ...goods);
        held = null;
      }
      cols = again;
      continue;
    }
    let c = cellsOf(row, cols);
    // "Goods once sold are not taken back      Net Amount 629.00", right under the goods.
    const right = lines.length && !num(c.qty) && !num(c.rate) ? besideFigure(row).at(-1)! : row;
    if (right !== row && (isTotal(right) || extraOf(right))) {
      row = right;
      c = cellsOf(row, cols);
    }
    const said = c.name ?? [];
    // A batch or code number beside the name is not part of it.
    while (said.length > 1 && /^\d{4,}$/.test(said.at(-1)!.text)) said.pop();
    const name = said.map((w) => w.text).join(' ');
    let qty = num(c.qty);
    let rate = num(c.rate);
    // The sum so far, once more at the end of a page or the start of the next.
    if (isCarried(row)) {
      // It says what the lines above it come to: when they do not, one of them was misread.
      const so = lines.reduce((n, l) => n + (l.list[0]?.paise ?? 0), 0);
      const list = endFigure(row);
      if (!lines.length || (list.length && !list.some((f) => same(f.paise, so)))) missed.push(row);
      continue;
    }
    // "Grand Masala", "Round Biscuit": the words that end a table are in names too, beside a quantity or a rate.
    if (
      lines.length &&
      (END.test(row.text) || isTotal(row)) &&
      ((qty === null && rate === null) || onlyFootWords(name))
    ) {
      const next = goOn(rows, i + 1, cols);
      if (next < 0) {
        end = i;
        break;
      }
      sums.push(endFigure(row)[0]?.paise ?? 0);
      extras.push(...rows.slice(i + 1, next).filter((r) => r.page === row.page && extraOf(r)));
      i = next - 1;
      continue;
    }
    // GST, freight and the like stand in the table on some bills.
    // "GST 5%   15   1050.00" below a name of its own is that of a till roll.
    if (extraOf(row) && !(qty !== null && (rate !== null || (held && nameless(name))))) {
      extras.push(row);
      continue;
    }
    // "Invoice No: 45  Date: 20-12-2026" on a further page.
    if (row.page > rows[top]!.page && LETTER.test(row.text) && !(qty && rate)) continue;
    const cell = c.amount?.find((w) => /\d/.test(w.text) && !DATE.test(w.text));
    let free = num(c.free) ?? 0;
    const plus = /^(\d+)\+(\d+)$/.exec((c.qty ?? []).map((w) => w.text).join(''));
    if (plus) {
      qty = Number(plus[1]);
      free = Number(plus[2]);
    }
    // Nothing is sold in noughts: it was not read.
    if (!qty || qty > MANY) qty = null;
    if (free > MANY) free = 0;
    // The sum of the lines so far, without a word beside it.
    if (cell && !name && qty === null && rate === null && lines.length) {
      const sum = lines.reduce((n, l) => n + (l.list[0]?.paise ?? 0), 0);
      const value = endFigure(row)[0]?.paise ?? 0;
      if (Math.abs(value - sum) <= NEAR) {
        if (goOn(rows, i + 1, cols) >= 0) continue;
        end = i;
        break;
      }
      // With the GST or the freight above it: the total. So is a big figure at the very end, whatever stands between.
      if (
        explain(value - sum, itemsIn(extras)) ||
        (value > sum * 0.5 && goOn(rows, i + 1, cols) < 0)
      ) {
        end = i;
        break;
      }
    }
    if (!lines.length && !rate && isTotal(row) && onlyFootWords(row.text)) continue;
    if (
      !cell &&
      ((qty === null && rate === null) || (DETAIL.test(name) && !(held && qty && rate)))
    ) {
      // The rest of a long name, or an empty row of the form.
      if ((!lines.length || above) && /[a-z]{3}/i.test(name) && !c.qty && !c.rate) {
        const near: boolean = !!held && row.top - held.bottom < (held.bottom - held.top) * 0.6;
        if (held && !near && lines.length) missed.push(held);
        // "SURF EXCEL EASY", "WASH 1KG", and then the figures.
        held = onlyFootWords(name) ? null : near ? join(held!, row) : row;
      } else if (
        lines.length &&
        /[a-z]{3}/i.test(name) &&
        !c.qty &&
        !c.rate &&
        empty === 0 &&
        row.page === lines.at(-1)!.row.page
      ) {
        const last = lines.at(-1)!;
        if (row.top - last.row.bottom < (last.row.bottom - last.row.top) * 0.6) {
          tail = { line: last, name: last.name, row };
          last.name += ` ${name}`;
        } else missed.push(row);
      } else if (/[a-z]{3}/i.test(name) && (c.qty || c.rate || c.amount)) missed.push(row);
      else if (lines.length && ++empty > 8) {
        end = i;
        break;
      }
      continue;
    }
    empty = 0;
    const bare = nameless(name);
    // Below a line that has a name, a name alone and then figures alone: those two belong together.
    if (bare && was) {
      was.line.name = was.name;
      held = was.row;
      roll ??= true;
    }
    if (bare) roll ??= !!held;
    // Without a name above the first figures it cannot be told which name goes with which: all are asked for.
    const own: Row | null = bare && roll && held && held.page === row.page ? held : null;
    if (held && !own) missed.push(held);
    held = null;
    above = bare;
    const cut = num(c.disc, true) ?? 0;
    const tax = taxOf(c);
    const list = cell ? readings(cell) : [];
    let ways: number[] = [];
    if (qty !== null && rate !== null) {
      const off = cut > 0 && cut < 100 ? 1 - cut / 100 : 1;
      // The amount may leave the tax out or have it in; the reading nearest to one of them says which.
      const seen = list[0]?.paise ?? -1;
      // "250 KG at 4100.00, 10250.00": the rate is for a hundred.
      if (
        [1, 1 + tax / 100].some((f) => Math.abs(qty! * rate! * off * f - seen) <= 6) &&
        seen >= 100
      )
        rate /= 100;
      const net = qty * rate * off * 100;
      ways = [...new Set([net, net * (1 + tax / 100), qty * rate * 100].map((n) => Math.round(n)))];
      const left = cell?.text.replace(/[^\d.]/g, '') ?? '';
      const partOf = (n: number) => {
        const should = (n / 100).toFixed(2);
        return left.length > 2 && (should.endsWith(left) || should.startsWith(left));
      };
      const whole =
        ways.find(partOf) ??
        ways.reduce((a, b) => (Math.abs(b - seen) < Math.abs(a - seen) ? b : a));
      const known = list.find((f) => ways.some((n) => Math.abs(f.paise - n) <= 6));
      if (known)
        list.unshift(...list.splice(list.indexOf(known), 1).map((f) => ({ ...f, cost: 0 })));
      // Covered or cut off: what can still be read must be the end or the start of what it should be.
      else if (whole > 0) {
        const should = (whole / 100).toFixed(2);
        const part = partOf(whole);
        const first = left.length === should.length && left.slice(1) === should.slice(1);
        // It never stands above what was read: a quantity can be misread too.
        list.push({ paise: whole, cost: !cell ? 0 : part ? 0.4 : first ? 0.8 : 2.5, made: true });
        list.sort((a, b) => a.cost - b.cost);
      }
    }
    if (!list.length && !own && !/[a-z]{3}/i.test(name)) {
      missed.push(row);
      continue;
    }
    lines.push({
      row: own ? join(own, row) : row,
      // "TATA SALT" and below it "1KG PKT  10  26.30  263.00": the size belongs to the name.
      name: own
        ? [
            own,
            ...(DETAIL.test(name) || /gst/i.test(name) || !/\d/.test(name)
              ? []
              : [{ words: said }]),
          ]
            .flatMap((r) => r.words.map((w) => w.text))
            .join(' ')
        : bare
          ? ''
          : name,
      amount: null,
      middle: [],
      qty,
      ...(free ? { free } : {}),
      rate,
      unit: [...(c.per ?? [])].map((w) => w.text).find(isUnit) ?? '',
      packed: packedIn(c),
      checked: false,
      sure: Math.min(1, ...(own?.words ?? c.name ?? []).map((w) => w.piece.sure)),
      list,
      tax,
      cut,
      ways,
      read: !!cell,
    });
  }
  if (!lines.length) return null;
  if (held) missed.push(held);
  for (const l of [...lines]) {
    const others = lines.filter((o) => o.read).map((o) => o.row);
    if (!besideBill(l.row, others, false)) continue;
    lines.splice(lines.indexOf(l), 1);
    missed.push(l.row);
  }
  // "1 NIMA ROSE", "2 VIM BAR": the number of the line is no part of the name.
  const nos = lines.map((l) => /^(\d{1,3})[.)]?\s+(?=[a-z]{3})/i.exec(l.name));
  const numbered = nos.flatMap((m) => (m ? [Number(m[1])] : []));
  if (
    numbered.length >= lines.filter((l) => l.name).length * 0.6 &&
    numbered[0]! <= 3 &&
    numbered.every((n, i) => !i || (n > numbered[i - 1]! && n <= numbered[i - 1]! + 2))
  )
    lines.forEach((l, i) => (l.name = nos[i] ? l.name.slice(nos[i][0].length) : l.name));
  // "Puja Offer 51.00" right under the goods, without a quantity or a rate: what was taken off, when the total says so.
  const under = lines.at(-1)!;
  if (lines.length > 1 && under.qty === null && under.rate === null && !under.unit) {
    const off = under.list[0]?.paise ?? 0;
    const rest = lines.slice(0, -1).reduce((n, l) => n + (l.list[0]?.paise ?? 0), 0) - off;
    const at = rows.indexOf(under.row);
    if (at > 0 && rows.slice(end).some((r) => same(endFigure(r)[0]?.paise ?? -1, rest))) {
      lines.pop();
      end = at;
    }
  }

  const below = rows.slice(end);
  const foot = below.flatMap(besideFigure);
  const totals: Figure[] = [];
  const before = sums.reduce((n, p) => n + p, 0);
  const goodsSum = lines.reduce((n, l) => n + (l.list[0]?.paise ?? 0), 0);
  // The tax is written in words too; that is not the bill.
  const words =
    foot
      .filter((r) => !/\b(tax|[csiu]?gst)\b/i.test(r.text))
      .map((r, i, all) => {
        const n = rupeesInWords(r.text);
        if (n === null || /\bonly\b/i.test(r.text)) return n;
        // "Rupees Seventeen Thousand" goes on in the row below it, or a figure says the same.
        const next = all[i + 1] ? rupeesInWords(`${r.text} ${all[i + 1]!.text}`) : null;
        return next ?? (foot.some((f) => same(endFigure(f)[0]?.paise ?? -1, n * 100)) ? n : null);
      })
      .find((n) => n !== null && n * 100 >= goodsSum * 0.5 && n >= 1) ?? null;
  if (words !== null) totals.push({ paise: words * 100, cost: 0 });
  for (const r of foot) {
    const named = isTotal(r) || /\b(total|net|payable|grand)\b/i.test(r.text);
    const figures = r.words.filter((w) => /\d/.test(w.text));
    // A row of the tax summary; the figure of a total row with a count in it is the last one.
    if (figures.length > 2 && !named) continue;
    for (const w of figures.length > 2 ? figures.slice(-1) : r.words.slice(-4)) {
      if (!/\d{2}/.test(w.text) || w.text.includes('-')) continue;
      const list = readings(w).slice(0, 3);
      for (const f of list)
        if (f.paise >= 100) {
          totals.push({
            paise: f.paise,
            cost: f.cost + (named ? 0.3 : 1.2),
            ...retold(f, list),
          });
          // Each page has its own total.
          if (named && before) {
            const { saw } = retold(f, list);
            totals.push({
              paise: before + f.paise,
              cost: f.cost + 0.6,
              ...(saw ? { saw: before + saw } : {}),
            });
          }
        }
    }
  }
  const priced = lines.filter((l) => l.list.length);
  const lists = priced.map((l) => l.list.slice(0, 6));
  const beside = extras.flatMap((r) => {
    const list = endFigure(r).slice(0, 3);
    const sign = /less|paid/.test(extraOf(r)!) ? -1 : 1;
    return list.length ? [list.map((f) => ({ ...f, paise: f.paise * sign }))] : [];
  });
  const items = itemsIn([...extras, ...foot]);
  // As read, the goods and what is written under them come to a total: then no amount was misread, however well
  // another reading would fit too.
  const base = lists.reduce((n, l) => n + l[0]!.paise, 0);
  const plain = totals.some(
    (t) => t.cost < 1 && Math.abs(t.paise - base) > NEAR && explain(t.paise - base, items),
  );
  const found =
    settle(lists, totals) ?? (beside.length ? settle([...lists, ...beside], totals) : null);
  // The edge of the paper is off the photo: the first figure is missing from more than one amount, and quantity × rate
  // still ends in what is left of it. That comes first: with so many wrong amounts others can fit the total by chance.
  const short = lists.map((l) => l.find((f) => f.made && f.cost > 0 && f.cost < 1));
  const cutOff =
    short.filter(Boolean).length > 1
      ? lists.map((l, i) => (short[i] ? [{ ...short[i]!, cost: 0 }, ...l] : l))
      : null;
  const way =
    plain && found?.picks.some((f) => f.cost >= 1)
      ? null
      : ((cutOff ? settle(cutOff, totals) : null) ?? found);
  const chosen = new Map(priced.map((l, i) => [l, way?.picks[i] ?? (cutOff ?? lists)[i]![0]!]));
  const picked = new Map([...chosen].map(([l, f]) => [l, f.paise]));
  const sum = [...picked.values()].reduce((n, p) => n + p, 0);
  // An old balance among the goods is in the total they add up to, and is no part of this bill.
  const old =
    beside.length && way && way.picks.length > lists.length
      ? extras
          .filter((r) => endFigure(r).length)
          .reduce(
            (n, r, i) =>
              /old|paid/.test(extraOf(r)!) ? n + way.picks[lists.length + i]!.paise : n,
            0,
          )
      : 0;
  const told: [number, number][] = way?.total.saw ? [[way.total.saw, way.total.paise]] : [];
  const total = billTotal(
    sum,
    way ? way.total.paise - old : null,
    foot,
    words !== null ? words * 100 : null,
    way && way.picks.length > lists.length ? itemsIn(foot) : items,
    before,
    told,
  );

  // With the tax on top, the bill's total is what was paid and what the goods cost (owner, 18 Dec: costs hold the GST).
  // Each line has its own rate, or one rate for all gives the tax the bill names, to the rupee.
  const holds = (l: Line) => {
    const [bare, full] = l.ways;
    const p = picked.get(l)!;
    return l.tax > 0 && !!full && Math.abs(p - full) <= 50 && Math.abs(p - bare!) > 50;
  };
  let withTax: Map<Line, number> | null = null;
  let taxed: number | 'each' | null = null;
  if (total !== null && Math.abs(total - sum) > NEAR) {
    const rows = [...extras, ...foot].filter((r) => TAX.test(r.text) && extraOf(r));
    const named = explain(total - sum, items)?.filter((i) => i.tax) ?? [];
    // With freight on top as well, only the tax goes into the lines.
    const aim = named.length ? sum + named.reduce((n, i) => n + i.paise, 0) : total;
    const written = rows.reduce(
      (n, r) => n + Number(/(\d+(?:\.\d+)?)\s*%/.exec(r.text)?.[1] ?? 0),
      0,
    );
    const near = Math.min(NEAR, Math.max(20, sum * 0.002));
    for (const rate of [null, 3, 5, 12, 18, 28, 40]) {
      // Amounts that hold it already do not get it once more.
      if (rate === null && priced.some(holds)) continue;
      if (rate !== null && !named.length && rate !== written) continue;
      const each = new Map(
        [...picked].map(([l, p]) => [l, Math.round(p * (1 + (rate ?? l.tax) / 100))]),
      );
      const all = [...each.values()].reduce((n, p) => n + p, 0);
      if (all === sum || Math.abs(all - aim) > (rate === null ? NEAR : near)) continue;
      withTax = each;
      taxed = rate ?? 'each';
      break;
    }
  }
  // The lines come to the total, and so do a taxable value and the tax: the GST was in the prices all along.
  const taxes = [
    items.reduce((n, i) => n + (i.tax ? i.paise : 0), 0),
    ...foot.filter((r) => TAX.test(r.text)).map((r) => endFigure(r)[0]?.paise ?? 0),
  ].filter((n) => n > NEAR);
  const inside =
    total !== null &&
    Math.abs(total - sum) <= NEAR &&
    below.some((r) =>
      r.words.some((w) => {
        const value = (plainFigure(w.text) ?? 0) * 100;
        return value > NEAR && taxes.some((n) => Math.abs(value + n - total) <= NEAR);
      }),
    );
  // Two discounts, or one the bill does not give: the same part is missing from other lines too.
  // Not where its own tax or discount explains it: another line's GST proves nothing about this quantity.
  const part = (l: Line) => {
    const p = picked.get(l);
    if (!p || !l.ways[0]) return null;
    return l.ways.some((n) => Math.abs(n - p) <= Math.max(50, p * 0.002)) ? null : p / l.ways[0];
  };
  const parts = lines.map(part);
  const dashes = lines.some((l) => l.packed?.dash);
  const goods = lines.map((l, i): Goods => {
    const { list, tax: rate, cut, ways, read: cell, packed, ...g } = l;
    const read = cell && !chosen.get(l)?.made;
    const net = picked.get(l) ?? null;
    const near = (n: number) => net !== null && Math.abs(n - net) <= Math.max(50, net * 0.002);
    const off = 1 - (cut > 0 && cut < 100 ? cut / 100 : 0);
    const worked = [off, off * (1 + rate / 100), 1]
      .map((f) => ({ one: g.rate ? g.rate * 100 * f : 0, n: 0 }))
      .map((w) => ({ ...w, n: w.one && net ? Math.round(net / w.one) : 0 }))
      .find((w) => w.n >= 1 && w.n <= MANY && near(w.n * w.one))?.n;
    const mine = parts[i];
    const alike =
      !!mine &&
      mine > 0.5 &&
      mine < 1.5 &&
      parts.some((p, k) => k !== i && !!p && Math.abs(p / mine - 1) <= 0.003);
    // What stands in the amount column is count × weight × rate: the count alone never gives it.
    const pack: Pack | null =
      packed && g.rate && net && !ways.some(near)
        ? packFrom(
            { count: packed.count, loose: packed.loose, unit: packed.unit },
            packed.of,
            g.rate * 100 * off,
            net,
          )
        : null;
    return {
      ...g,
      ...(pack
        ? {
            pack,
            // What a pack holds is said by nothing but these figures.
            ...(packed!.dim || (dashes && !packed!.dash) ? { doubt: true } : {}),
            unit: pack.unit,
            written: `${pack.count}${pack.loose ? `-${pack.loose}` : ''} ${pack.unit} ${g.rate!.toFixed(2)}/${pack.of}`,
          }
        : {}),
      amount: withTax?.get(l) ?? net,
      ...(net !== null ? { net } : {}),
      ...(worked ? { worked } : {}),
      ...(cell && (chosen.get(l)?.made ? chosen.get(l)!.cost >= 1 : false) ? { doubt: true } : {}),
      // Quantity × rate and the total both say so: no question.
      // The size of a pack is worked out from the amount: it says nothing about it.
      ...(ways.some(near) && !pack ? {} : retold(chosen.get(l), list)),
      // An amount that was only worked out from them proves nothing, unless the bill then adds up.
      checked: (ways.some(near) && (read || !!way || !!withTax)) || (read && alike),
    };
  });
  return {
    goods,
    head: rows.slice(0, top),
    foot: below,
    // Not the rows of a tax summary: those have a figure in every column.
    extras: [
      ...extras,
      ...foot.filter((r) => extraOf(r) && r.words.filter((w) => /\d/.test(w.text)).length <= 2),
      // A word nobody knows beside a figure that may belong to the bill.
      ...oddRows(foot).filter((r) => endFigure(r)[0]!.paise < (total ?? sum)),
    ].filter((r) => !inside || !TAX.test(r.text)),
    // Three figures in the columns of the goods, below what was taken for the total.
    missed: [
      ...missed,
      ...foot.filter((r) => {
        const c = cellsOf(r, cols);
        const name = (c.name ?? []).map((w) => w.text).join(' ');
        return (
          /[a-z]{3}/i.test(name) &&
          !onlyFootWords(name) &&
          !extraOf(r) &&
          num(c.amount) &&
          (num(c.qty) || num(c.rate))
        );
      }),
    ],
    total,
    ...(told.length ? { saw: told } : {}),
    ...(before ? { before } : {}),
    adds:
      total !== null && Math.abs(total - goods.reduce((n, g) => n + (g.amount ?? 0), 0)) <= NEAR,
    ...(taxed ? { taxed } : {}),
  };
}
