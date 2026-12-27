import { figuresIn, plainFigure, rupeesInWords, type Figure } from './figures';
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

/** Reads a bill with a printed table, or null when there is none. */
export function printed(rows: Row[]): Sheet | null {
  const top = rows.findIndex((r) => headings(r));
  if (top < 0) return null;
  let cols = headings(rows[top]!)!;
  type Line = Goods & { list: Figure[]; tax: number; whole: number | null };
  const lines: Line[] = [];
  let end = rows.length;
  let empty = 0;
  for (let i = top + 1; i < rows.length; i++) {
    const row = rows[i]!;
    const again = headings(row);
    if (again) {
      cols = again;
      continue;
    }
    const c = cellsOf(row, cols);
    const said = c.name ?? [];
    // A batch or code number beside the name is not part of it.
    while (said.length > 1 && /^\d{4,}$/.test(said.at(-1)!.text)) said.pop();
    const name = said.map((w) => w.text).join(' ');
    if (lines.length && END.test(row.text) && !(c.qty && c.rate && /[a-z]{3}/i.test(name))) {
      end = i;
      break;
    }
    const cell = c.amount?.find((w) => /\d/.test(w.text));
    let qty = num(c.qty);
    let free = num(c.free) ?? 0;
    const plus = /^(\d+)\+(\d+)$/.exec((c.qty ?? []).map((w) => w.text).join(''));
    if (plus) {
      qty = Number(plus[1]);
      free = Number(plus[2]);
    }
    const rate = num(c.rate);
    if (!cell && (qty === null || rate === null)) {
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
      } else if (lines.length && ++empty > 8) {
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
    let whole: number | null = null;
    if (qty !== null && rate !== null && qty > 0) {
      const net = qty * rate * (cut > 0 && cut < 100 ? 1 - cut / 100 : 1) * 100;
      // The amount may leave the tax out or have it in; the reading nearest to one of them says which.
      const seen = list[0]?.paise ?? -1;
      const ways = [
        ...new Set([net, net * (1 + tax / 100), qty * rate * 100].map((n) => Math.round(n))),
      ];
      whole = ways.reduce((a, b) => (Math.abs(b - seen) < Math.abs(a - seen) ? b : a));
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
    if (!list.length) continue;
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
      whole,
    });
  }
  if (!lines.length) return null;

  const foot = rows.slice(end);
  const totals: (Figure & { named?: boolean })[] = [];
  const words = foot.map((r) => rupeesInWords(r.text)).find((n) => n !== null && n >= 1) ?? null;
  if (words !== null) totals.push({ paise: words * 100, cost: 0 });
  for (const r of foot) {
    const named = /\b(total|net|payable|grand)\b/i.test(r.text);
    for (const w of r.words.slice(-4)) {
      if (!/\d{2}/.test(w.text) || w.text.includes('-')) continue;
      for (const f of figuresIn(w.piece, w.from, w.to).slice(0, 3))
        if (f.paise >= 100)
          totals.push({ paise: f.paise, cost: f.cost + (named ? 0.3 : 1.2), named });
    }
  }
  const sum = lines.reduce((n, l) => n + l.list[0]!.paise, 0);
  const way = settle(
    lines.map((l) => l.list.slice(0, 6)),
    totals,
  );
  // With the tax on top: the bill's total is what was paid, and what the goods cost.
  const taxed = lines.map((l) => Math.round(l.list[0]!.paise * (1 + l.tax / 100)));
  const withTax = taxed.reduce((n, t) => n + t, 0);
  const paid =
    !way || (words !== null && Math.abs(words * 100 - way.total.paise) > NEAR)
      ? totals
          .filter((t) => Math.abs(t.paise - withTax) <= NEAR * 2)
          .sort((a, b) => a.cost - b.cost)[0]
      : undefined;
  const goods = lines.map(({ list, whole, ...line }, i): Goods => {
    const { tax: _, ...g } = line;
    void _;
    const amount = paid ? taxed[i]! : (way?.picks[i] ?? list[0]!).paise;
    return {
      ...g,
      amount,
      checked: !!way || !!paid || (whole !== null && Math.abs(whole - list[0]!.paise) <= 6),
    };
  });
  // A total that does not agree is only believed where the bill calls it one.
  const seenTotal =
    totals
      .filter((t) => t.named && t.paise >= sum * 0.7 && t.paise <= sum * 1.4)
      .sort((a, b) => a.cost - b.cost)[0]?.paise ?? null;
  return {
    goods,
    head: rows.slice(0, top),
    foot,
    total: paid?.paise ?? way?.total.paise ?? (words !== null ? words * 100 : seenTotal),
    adds: !!way || !!paid,
  };
}
