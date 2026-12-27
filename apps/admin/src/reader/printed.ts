import { figuresIn, plainFigure, rupeesInWords, type Figure } from './figures';
import { billTotal, endFigure, extraOf, onlyFootWords } from './foot';
import { isUnit, type Goods, type Sheet } from './handwritten';
import type { Row, Word } from './rows';
import { NEAR, settle } from './sums';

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
  ['other', /^(pack|batch|exp\.?|hsn\w*|n?\.?m\.?r\.?p\.?|mfg|mfr|code|barcode|sch\.?)$/i],
];
const kindOf = (w: Word): Kind | null =>
  HEADS.find(([, re]) => re.test(w.text.replace(/[:|()]/g, '')))?.[0] ?? null;

/** The table's heading, when this row is one: it names the goods or the quantity, and the amount. */
function headings(row: Row): Column[] | null {
  const cols: Column[] = [];
  for (const w of row.words) {
    const kind = kindOf(w);
    if (kind) cols.push({ kind, x0: w.x0, x1: w.x1 });
  }
  const has = (k: Kind) => cols.some((c) => c.kind === k);
  if (cols.length < 3 || !(has('amount') || has('rate')) || !(has('name') || has('qty')))
    return null;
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
  row.words.forEach((w, i) => {
    // Everything between the neighbours of the name column is the name, figures too: "200 GM HALDI".
    const mid = (w.x0 + w.x1) / 2;
    const inName =
      name &&
      mid > (prev ? prev.x1 : -1) &&
      mid < (next ? next.x0 : Infinity) &&
      w.x1 < (next ? next.x0 + (next.x1 - next.x0) * 0.4 : Infinity);
    let kind: Kind = inName ? 'name' : columnOf(w, cols);
    // A unit written after a figure belongs to that figure's column.
    if (isUnit(w.text) && i > 0 && /^\d/.test(row.words[i - 1]!.text) && kind !== 'name')
      kind = 'per';
    (out[kind] ??= []).push(w);
  });
  return out;
}

const num = (list: Word[] | undefined): number | null => {
  for (const w of list ?? []) {
    const n = plainFigure(w.text);
    if (n !== null) return n;
  }
  return null;
};
const END =
  /\b(sub\s*-?\s*total|total|grand|amount chargeable|rupees|in words|round\w*|taxable|e\.?\s*&\s*o)\b/i;

/** Written under an item, about the same item. */
const DETAIL = /^\W*(batch|b\.?\s*no|lot|exp|mfg|hsn|mrp|m\.r\.p)\b/i;

/** Reads a bill with a printed table, or null when there is none. */
export function printed(rows: Row[]): Sheet | null {
  const top = rows.findIndex((r) => headings(r));
  if (top < 0) return null;
  let cols = headings(rows[top]!)!;
  type Line = Goods & { list: Figure[]; tax: number; ways: number[]; read: boolean };
  const lines: Line[] = [];
  const extras: Row[] = [];
  const missed: Row[] = [];
  let end = rows.length;
  let empty = 0;
  for (let i = top + 1; i < rows.length; i++) {
    const row = rows[i]!;
    const again = headings(row);
    if (again) {
      // What stands above the table of a further page is its letterhead.
      if (row.page > rows[top]!.page)
        for (let k = missed.length; k-- > 0;) if (missed[k]!.page === row.page) missed.splice(k, 1);
      cols = again;
      continue;
    }
    const c = cellsOf(row, cols);
    const said = c.name ?? [];
    // A batch or code number beside the name is not part of it.
    while (said.length > 1 && /^\d{4,}$/.test(said.at(-1)!.text)) said.pop();
    const name = said.map((w) => w.text).join(' ');
    let qty = num(c.qty);
    const rate = num(c.rate);
    // "Grand Masala", "Round Biscuit": the words that end a table are in names too, beside a quantity or a rate.
    if (
      lines.length &&
      END.test(row.text) &&
      ((qty === null && rate === null) || onlyFootWords(name))
    ) {
      end = i;
      break;
    }
    // GST, freight and the like stand in the table on some bills.
    if (extraOf(row) && !(qty !== null && rate !== null)) {
      extras.push(row);
      continue;
    }
    const cell = c.amount?.find((w) => /\d/.test(w.text));
    let free = num(c.free) ?? 0;
    const plus = /^(\d+)\+(\d+)$/.exec((c.qty ?? []).map((w) => w.text).join(''));
    if (plus) {
      qty = Number(plus[1]);
      free = Number(plus[2]);
    }
    // Nothing is sold in noughts: it was not read.
    if (!qty) qty = null;
    // The sum of the lines so far, without a word beside it.
    if (cell && !name && qty === null && rate === null && lines.length) {
      const sum = lines.reduce((n, l) => n + (l.list[0]?.paise ?? 0), 0);
      if (Math.abs((endFigure(row)[0]?.paise ?? 0) - sum) <= NEAR) continue;
    }
    if (!cell && ((qty === null && rate === null) || DETAIL.test(name))) {
      // The rest of a long name, or an empty row of the form.
      if (
        lines.length &&
        /[a-z]{3}/i.test(name) &&
        !c.qty &&
        !c.rate &&
        empty === 0 &&
        row.page === lines.at(-1)!.row.page
      ) {
        const last = lines.at(-1)!;
        if (row.top - last.row.bottom < (last.row.bottom - last.row.top) * 0.6)
          last.name += ` ${name}`;
        else missed.push(row);
      } else if (/[a-z]{3}/i.test(name) && (c.qty || c.rate || c.amount)) missed.push(row);
      else if (lines.length && ++empty > 8) {
        end = i;
        break;
      }
      continue;
    }
    empty = 0;
    const cut = c.disc ? (num(c.disc) ?? 0) : 0;
    const taxes = (c.tax ?? []).map((w) => plainFigure(w.text) ?? 0).filter((n) => n <= 40);
    const tax = taxes.reduce((n, t) => n + t, 0);
    const list = cell ? figuresIn(cell.piece, cell.from, cell.to) : [];
    let ways: number[] = [];
    if (qty !== null && rate !== null) {
      const net = qty * rate * (cut > 0 && cut < 100 ? 1 - cut / 100 : 1) * 100;
      // The amount may leave the tax out or have it in; the reading nearest to one of them says which.
      const seen = list[0]?.paise ?? -1;
      ways = [...new Set([net, net * (1 + tax / 100), qty * rate * 100].map((n) => Math.round(n)))];
      const whole = ways.reduce((a, b) => (Math.abs(b - seen) < Math.abs(a - seen) ? b : a));
      const known = list.find((f) => ways.some((n) => Math.abs(f.paise - n) <= 6));
      if (known)
        list.unshift(...list.splice(list.indexOf(known), 1).map((f) => ({ ...f, cost: 0 })));
      // Covered or cut off: what can still be read must be the end or the start of what it should be.
      else if (whole > 0) {
        const should = (whole / 100).toFixed(2);
        const read = cell?.text.replace(/[^\d.]/g, '') ?? '';
        const part = read.length > 2 && (should.endsWith(read) || should.startsWith(read));
        const first = read.length === should.length && read.slice(1) === should.slice(1);
        list.push({ paise: whole, cost: part || !cell ? -0.1 : first ? 0.8 : 2.5 });
        list.sort((a, b) => a.cost - b.cost);
      }
    }
    if (!list.length && !/[a-z]{3}/i.test(name)) {
      missed.push(row);
      continue;
    }
    lines.push({
      row,
      name,
      amount: null,
      middle: [],
      qty,
      ...(free ? { free } : {}),
      rate,
      unit: [...(c.per ?? [])].map((w) => w.text).find(isUnit) ?? '',
      checked: false,
      sure: c.name?.length ? Math.min(...c.name.map((w) => w.piece.sure)) : 0,
      list,
      tax,
      ways,
      read: !!cell,
    });
  }
  if (!lines.length) return null;

  const foot = rows.slice(end);
  const totals: Figure[] = [];
  const goodsSum = lines.reduce((n, l) => n + (l.list[0]?.paise ?? 0), 0);
  // The tax is written in words too; that is not the bill.
  const words =
    foot
      .filter((r) => !/\b(tax|[csiu]?gst)\b/i.test(r.text))
      .map((r) => rupeesInWords(r.text))
      .find((n) => n !== null && n * 100 >= goodsSum * 0.5 && n >= 1) ?? null;
  if (words !== null) totals.push({ paise: words * 100, cost: 0 });
  for (const r of foot) {
    const named = /\b(total|net|payable|grand)\b/i.test(r.text);
    for (const w of r.words.slice(-4)) {
      if (!/\d{2}/.test(w.text) || w.text.includes('-')) continue;
      for (const f of figuresIn(w.piece, w.from, w.to).slice(0, 3))
        if (f.paise >= 100) totals.push({ paise: f.paise, cost: f.cost + (named ? 0.3 : 1.2) });
    }
  }
  const priced = lines.filter((l) => l.list.length);
  const lists = priced.map((l) => l.list.slice(0, 6));
  const beside = extras.flatMap((r) => {
    const list = endFigure(r).slice(0, 3);
    const sign = extraOf(r) === 'less' ? -1 : 1;
    return list.length ? [list.map((f) => ({ ...f, paise: f.paise * sign }))] : [];
  });
  const way =
    settle(lists, totals) ?? (beside.length ? settle([...lists, ...beside], totals) : null);
  const picked = new Map(priced.map((l, i) => [l, (way?.picks[i] ?? l.list[0]!).paise]));
  const sum = [...picked.values()].reduce((n, p) => n + p, 0);
  const total = billTotal(sum, way?.total.paise ?? null, foot, words !== null ? words * 100 : null);

  // With the tax on top, the bill's total is what was paid and what the goods cost (owner, 18 Dec: costs hold the GST).
  // Each line has its own rate, or one rate for all gives the total to the rupee.
  let withTax: Map<Line, number> | null = null;
  let taxed = 0;
  if (total !== null && Math.abs(total - sum) > NEAR) {
    const taxRow = [...extras, ...foot].some((r) => /\b(tax|[csiu]?gst)\b/i.test(r.text));
    const near = Math.min(NEAR, Math.max(20, sum * 0.002));
    for (const rate of [null, ...(taxRow ? [3, 5, 12, 18, 28, 40] : [])]) {
      const each = new Map(
        [...picked].map(([l, p]) => [l, Math.round(p * (1 + (rate ?? l.tax) / 100))]),
      );
      const all = [...each.values()].reduce((n, p) => n + p, 0);
      if (Math.abs(all - total) > (rate === null ? NEAR * 2 : near)) continue;
      withTax = each;
      taxed = rate ?? 0;
      break;
    }
  }
  // Two discounts, or one the bill does not give: the same part is missing from other lines too.
  const part = (l: Line) => (l.ways[0] && picked.has(l) ? picked.get(l)! / l.ways[0] : null);
  const parts = lines.map(part);
  const goods = lines.map((l, i): Goods => {
    const { list, tax: _t, ways, read, ...g } = l;
    void [list, _t];
    const net = picked.get(l) ?? null;
    const near = (n: number) => net !== null && Math.abs(n - net) <= Math.max(50, net * 0.002);
    const mine = parts[i];
    const alike =
      !!mine &&
      mine > 0.5 &&
      mine < 1.5 &&
      parts.some((p, k) => k !== i && !!p && Math.abs(p / mine - 1) <= 0.003);
    return {
      ...g,
      amount: withTax?.get(l) ?? net,
      ...(net !== null ? { net } : {}),
      // An amount that was only worked out from them proves nothing, unless the bill then adds up.
      checked: (ways.some(near) && (read || !!way || !!withTax)) || (read && alike),
    };
  });
  return {
    goods,
    head: rows.slice(0, top),
    foot,
    // Not the rows of a tax summary: those have a figure in every column.
    extras: [
      ...extras,
      ...foot.filter((r) => extraOf(r) && r.words.filter((w) => /\d/.test(w.text)).length <= 2),
    ],
    missed,
    total,
    adds:
      total !== null &&
      Math.abs(total - goods.reduce((n, g) => n + (g.amount ?? 0), 0)) <= NEAR * 2,
    ...(taxed ? { taxed } : {}),
  };
}
