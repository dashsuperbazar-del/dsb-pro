import { extraOf, itemsIn, lastFigure, later, maybeGoods, withoutNoughts } from './foot';
import { dayOf, saysDate } from './glued';
import { handwritten, MONEY, numbersIn, type Goods, type Sheet } from './handwritten';
import { isUnit } from './said';
import {
  alike,
  keyOf,
  measureIn,
  nameFit,
  plain,
  sizeIn,
  withoutSize,
  unitsIn,
  whichItem,
  type Known,
  type KnownItem,
  type Match,
} from './names';
import { printed } from './printed';
import { likeItsPack, madeSo, weightUnit, type Pack } from './packs';
import { quickCounts } from './quick';
import { rowsOf, type Row, type Word } from './rows';
import type { Page } from './see';
import { NEAR } from './sums';
import { besideBill, takenOff, type Taken } from './taken';
import { vouchers } from './voucher';

export type Party = { id: string; name: string; gstin: string | null };
export type About = {
  /** The day the bill is read, YYYY-MM-DD: no bill is from later. */
  today: string;
  shopName: string;
  parties: Party[];
  /** What the owner said while scanning. */
  supplierId: string | null;
  supplierName: string | null;
  note: string | null;
};
/** Where a line is on the photo, in % of the picture once it is turned upright by `turn` quarters. */
export type Strip = {
  page: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
  turn: number;
};
/** The same fields Claude sends (docs/AI_ENTRIES_DESIGN.md §10 to §12). */
export type DraftLine = {
  item_id?: string;
  proposed_item_name?: string;
  proposed_item?: Record<string, unknown>;
  unit_level: 1 | 2 | 3;
  qty: number;
  unit_price_paise: number;
  printed_line_total_paise?: number;
  source_text: string;
  confidence: number;
  flags: string[];
  /** Fewer came than the bill counts: what is missing was taken off under the goods. */
  received_qty?: number;
  strip: Strip;
};
export type BillDraft = {
  supplier_id?: string;
  proposed_supplier_name?: string;
  bill_no?: string;
  bill_date?: string;
  printed_total_paise?: number;
  ai_note?: string;
  lines: DraftLine[];
  /** Hardly anything on it could be read or proven: worth a better reader than this one. */
  poor?: true;
};

/** A figure that is no amount. */
const bare = (paise: number) => (paise / 100).toLocaleString('en-IN');
const rs = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const cap = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

const MONTHS = 'janfebmaraprmayjunjulaugsepoctnovdec';
const DAY = /(?<!\d)(\d{1,2})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(\d{4}|\d{2})(?!\d)/g;
/** "20-Dec-26", "20th December 2026": printed bills write it so. */
const DAY_NAMED =
  /(?<!\d)(\d{1,2})(?:st|nd|rd|th)?[\s\-/.,]{0,2}(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s\-/.,']{0,2}(\d{4}|\d{2})(?!\d)/gi;
/** What says that a day is that of a payment, an old balance, an order: not that of the bill. */
const OTHER_DAY =
  /due|exp|mfg|dob|order|\b(?:paid|payments?|jama|rec(?:eive)?d|ch(?:e)?q(?:ue)?|last|prev\w*|(?:old|purana)\s+(?:bal\w*|baki|bill|due|khata|hisab|udhar|total|am(?:oun)?t)|bakaya|adv(?:ance)?|bal(?:ance)?|baki|upi|neft|as\s+on)\b|\bp\.?\s?o\b|challan|deliver|despatch|dispatch|\back|\b(?:l\.?r|r\.?r|ref|valid|print|e-?way)\b/i;
/** The date on the bill: beside the word if there is one, never a day to come or more than a year ago. */
export function dateIn(rows: Row[], today: string): string | null {
  const now = Date.parse(today);
  const found: { day: string; near: boolean }[] = [];
  for (const r of rows)
    for (const m of [...r.text.matchAll(DAY), ...r.text.matchAll(DAY_NAMED)]) {
      const year = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
      const named = MONTHS.indexOf(m[2]!.slice(0, 3).toLowerCase()) / 3 + 1;
      const month = named >= 1 ? String(named) : m[2]!;
      const day = `${year}-${month.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
      const at = Date.parse(day);
      if (!Number.isFinite(at) || new Date(at).toISOString().slice(0, 10) !== day) continue;
      if (at > now || at < now - 400 * 864e5) continue;
      // What stands before it, back to the figure before that: "PO No 55 PO Date" is the date of the order.
      const left = r.text.slice(0, m.index);
      let before = left.split(/\d/).pop()!;
      // "Challan No 44 dt": the number says whose date it is.
      const no = /([^\d]*)(\d[^\s]*)[^\d]*$/.exec(left);
      if (
        no &&
        !/[-/.]\d+[-/.]/.test(no[2]!) &&
        !/[a-z]{2}/i.test(before.replace(/\b(da?te?d?|on)\b/gi, ''))
      )
        before = no[1]! + before;
      if (
        // The date of a payment or of an old balance is not that of the bill.
        OTHER_DAY.test(before)
      )
        continue;
      found.push({ day, near: /da?te?d?\b/i.test(before) });
    }
  const near = found.filter((f) => f.near);
  const days = new Set((near.length ? near : found).map((f) => f.day));
  return days.size === 1 ? [...days][0]! : null;
}

/** The one day that the words of these rows can stand for. "21/12" without a year may be a plot or a page: only beside
 * the word "Date", or in a row of its own. */
const strokes = (rows: Row[], today: string) => {
  const days = rows
    .filter((r) => !OTHER_DAY.test(r.text) && !extraOf(r) && !CASH.test(r.text))
    .flatMap((r) => {
      const said = saysDate(r);
      return r.words.flatMap((w) =>
        said ||
        w.text.replace(/\D/g, '').length > 5 ||
        (r.words.length === 1 && /^\W*\d\d\//.test(w.text))
          ? (dayOf(w.text, today, said) ?? [])
          : [],
      );
    });
  return new Set(days).size === 1 ? days[0]! : null;
};
/** What a number in the head of a bill is, when it is no date. */
const NUMBER_OF =
  /\b(?:n[o0a]s?|number|ph(?:one)?|mob\w*|cell|tel|pin|code|bal\w*|bak[iy]a?|bakaya|old|prev\w*|adv\w*|paid|jama|cash|upi|dues?|total|rs|shop|plot|room|page|sl|sr|gst\w*|bill|inv\w*|memo|challan)\b/i;
/** "28/12" whose stroke was not read, "2812": a day of the last week. In a row of its own, or the last word of one at the
 * `head` of the bill, away from the others: "Shop No 2812" is none. */
function shortDay(
  head: Row[],
  foot: Row[],
  today: string,
): { rows: Row[]; day: string; text: string } | null {
  const alone = ({ words }: Row) => {
    const [w, before] = [words.at(-1), words.at(-2)];
    if (!w || !before) return !!w;
    const front = words.slice(0, -1).map((o) => o.text).join(' '); // prettier-ignore
    if (/\bda?te?d?\W*$/i.test(front)) return true;
    return w.piece !== before.piece && w.x0 - before.x1 > w.piece.h && !NUMBER_OF.test(front);
  };
  const found = [...head, ...foot].flatMap((row, i) => {
    const text =
      row.words.length === 1 || (i < head.length && alone(row)) ? row.words.at(-1)!.text : '';
    // "2712/-" and "₹2712" are money.
    const m = /^[^\w₹(]*(\d\d)(\d\d)[^\w/=-]*$/.exec(text);
    const day = m && dayOf(`${m[1]}/${m[2]}`, today);
    return day && Date.parse(today) - Date.parse(day) < 7 * 864e5 ? [{ row, day, text }] : [];
  });
  const [one] = found;
  return one && found.every((f) => f.day === one.day)
    ? { rows: found.map((f) => f.row), day: one.day, text: one.text }
    : null;
}
/** "Cash 21/12": a payment. "Cash Memo": the bill. */
const CASH = /\bcash\b(?!\s*(?:memo|bill))/i;

export function billNoIn(rows: Row[]): string | null {
  for (const r of rows) {
    const m =
      /\b(?:invoice|inv|bill|memo|challan)\s*\.?\s*(?:no|number|#)\s*[.:]*\s*[:#-]?\s*([A-Z0-9][A-Z0-9/-]{0,24})/i.exec(
        r.text,
      );
    if (m && /\d/.test(m[1]!) && !/^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(m[1]!)) return m[1]!;
  }
  // Tally writes it below its heading: the word that starts right under "Invoice No.".
  for (const [i, r] of rows.entries()) {
    const k = r.words.findIndex(
      (w, k) => /^(?:invoice|inv|bill)$/i.test(w.text) && /^no\b/i.test(r.words[k + 1]?.text ?? ''),
    );
    const w = r.words[k];
    if (!w || /way$/i.test(r.words[k - 1]?.text ?? '')) continue;
    const { h, cy } = w.piece;
    const under = rows
      .slice(i + 1, i + 3)
      .flatMap((n) => n.words)
      .find((n) => Math.abs(n.x0 - w.x0) < h && n.piece.cy > cy && n.piece.cy < cy + h * 2.2);
    // Not a phone number, nor a PIN code, a GST number, the "1" of the first line or its "12 pkt".
    if (
      under &&
      under.piece.text.trim() === under.text &&
      !/^(?:\d{6}|\d\d[A-Z]{5}\d{4}[A-Z\d]{4})$/i.test(under.text) &&
      /^(?=.*\d)[A-Z\d][A-Z\d/-]{1,24}$/i.test(under.text) &&
      !/^\d{9,}$/.test(under.text) &&
      !DAY_ONLY.test(under.text)
    )
      return under.text;
  }
  return null;
}
/** "23-Dec-26", "28/12/26". */
const DAY_ONLY = /^\d{1,2}[-/][a-z\d]{1,9}[-/]\d{2,4}$/i;

const GSTIN = /\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]/g;
/** Who the bill is from. The shop itself is on it too, as the buyer. */
export function supplierIn(head: Row[], about: About): { id?: string; name?: string } {
  if (about.supplierId) return { id: about.supplierId };
  if (about.supplierName) return { name: about.supplierName };
  const all = head.map((r) => r.text.toUpperCase().replace(/\s/g, '')).join(' ');
  const numbers = new Set(all.match(GSTIN) ?? []);
  const byNumber = about.parties.filter((p) => p.gstin && numbers.has(p.gstin.toUpperCase()));
  if (byNumber.length === 1) return { id: byNumber[0]!.id };
  const own = plain(about.shopName).replaceAll(' ', '');
  const scores = about.parties
    .map((p) => {
      const name = plain(p.name).replaceAll(' ', '');
      if (name.length < 4 || (own && alike(name, own) > 0.75)) return { p, fit: 0 };
      let fit = 0;
      for (const r of head) {
        const words = plain(r.text).split(' ');
        for (let a = 0; a < words.length; a++)
          for (let b = a + 1; b <= Math.min(words.length, a + 6); b++) {
            const said = words.slice(a, b).join('');
            if (Math.abs(said.length - name.length) <= 3) fit = Math.max(fit, alike(said, name));
          }
      }
      return { p, fit };
    })
    .sort((a, b) => b.fit - a.fit);
  const [first, second] = scores;
  if (first && first.fit >= 0.84 && first.fit - (second?.fit ?? 0) >= 0.08)
    return { id: first.p.id };
  return {};
}

const TRADE =
  /\b(?:trad(?:er|ing)|enterpris|agenc|stores?|bhandar|company|co|mart|distribut|sales|industr|foods?|bro(?:ther)?s|sons|marketing|udyog|suppl(?:y|ier)|wholesale|pvt|ltd|llp|products?|mills?|kirana|centre|center|services\b)/i;
/** A name in big, clear print at the top of a printed bill is the seller's, unless it is ours. */
function printedName(head: Row[], about: About): string | undefined {
  const own = plain(about.shopName).replaceAll(' ', '');
  const list = head
    .slice(0, 14)
    .flatMap((r) => [...new Set(r.words.map((w) => w.piece))])
    .filter((p) => {
      const t = plain(p.text);
      return (
        p.sure >= 0.93 &&
        t.replace(/[^a-z]/g, '').length >= 5 &&
        !/\d{3}/.test(t) &&
        // "Shree Ganeshaya Namah", "Quality is our motto" stand above the seller.
        !/\b(?:nama[hk]\w*|prasann\w*|motto|satisfaction|thank\w*|visit)\b|^(?:ja[iy] mata di|sh?ubh? labh)$/.test(
          t,
        ) &&
        !/^(m s|to|buyer|bill to|consignee)\b/.test(t) &&
        !/\b(invoice|tax|original|duplicate|copy|cash|credit|memo|gst\w*|phone|mob\w*|buyer|dated?|no|email|orissa|odisha|state|road|dist|delivery|note|order|despatch\w*|terms|ref\w*|sales|man)\b/.test(
          t,
        ) &&
        !(own && alike(t.replaceAll(' ', ''), own) > 0.6)
      );
    })
    .sort((a, b) => b.h - a.h)
    // So may "Quality and service". "Om Traders" is a seller, and so is what is written the biggest by far: "Om Dairy".
    .filter(
      (p, i, all) =>
        (!i && p.h >= 1.3 * (all[1]?.h ?? 0)) ||
        TRADE.test(p.text) ||
        !/\b(?:ja[iy]|om|bismillah|allah|quality|servi\w+|welcome|trust\w*|our|labh)\b/.test(
          plain(p.text),
        ),
    );
  // Tally: the seller stands first, above the "Consignee" and the "Buyer".
  const to = head.findIndex((r) =>
    /^\W*(?:consignee|buyer|bill(?:ed)? to|ship(?:ped)? to)\b/i.test(r.text),
  );
  const over = new Set(head.slice(0, Math.max(0, to)).flatMap((r) => r.words.map((w) => w.piece)));
  // `list` is sorted by height: of those as big as the biggest, the uppermost.
  const above = list.filter((p) => over.has(p));
  const big = above.filter((p) => p.h >= above[0]!.h * 0.9).sort((a, b) => a.cy - b.cy);
  // Two about equally big: the one that says it is a business, else the upper one only if it is a bit bigger.
  const seller =
    big.length < 2
      ? big[0]
      : (big.find((p) => TRADE.test(p.text)) ??
        (big[0]!.h >= Math.max(...big.slice(1).map((p) => p.h)) ? big[0] : undefined));
  if (seller && seller.h >= list[0]!.h * 0.75)
    return seller.text.trim().replace(/\s*\(\d\d-\d\d\)$/, '');
  const [first, second] = list;
  return first && (!second || first.h >= second.h * 1.15) ? first.text.trim() : undefined;
}

const SAME: Record<string, string> = {
  kgs: 'kg', kilo: 'kg', kilos: 'kg', gms: 'g', gm: 'g', ltrs: 'l', ltr: 'l', pcs: 'pc', nos: 'pc', no: 'pc', pkts: 'pkt', packet: 'pkt',
  packets: 'pkt', pack: 'pkt', packs: 'pkt', pk: 'pkt', pks: 'pkt', pck: 'pkt', pcks: 'pkt', dn: 'dozen', dz: 'dozen', dzn: 'dozen', doz: 'dozen', dozens: 'dozen', ctns: 'ctn',
  carton: 'ctn', cartons: 'ctn', cases: 'case', bx: 'box', boxes: 'box', bags: 'bag', bundles: 'bundle', bdl: 'bundle',
  jars: 'jar', sets: 'set', tins: 'tin', btls: 'bottle', btl: 'bottle', bottles: 'bottle', strips: 'strip', piece: 'pc',
  pieces: 'pc', pes: 'pc', ps: 'pc',
}; // prettier-ignore
const unitKey = (t: string) => {
  const u = t.toLowerCase().replace(/[^a-z]/g, '');
  return SAME[u] ?? u;
};
/** "lkg", "lisg": 1kg, the way it is mostly misread. */
const tidy = (t: string) =>
  t.replace(/(^|\s)[lI|](?:k|is|ls|lc)[gq](?=\s|$)/g, (_m, a: string) => `${a}1kg`);
const levelOf = (item: KnownItem, unit: string) =>
  unit ? (item.units.find((u) => unitKey(u.name) === unitKey(unit))?.level ?? null) : null;

const figuresOf = (t: string) => [...t.matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
/** "Badi 2 kg (raajma)": the writing on a line, and the word behind its amount. */
const BESIDE = /^(.*?)\s*\(([^()]*[a-z]{3}[^()]*)\)$/i;
/** The writing without its last figure, which is the quantity and changes from bill to bill. "400g" is a size: it stays. */
const without = (t: string, loose = false) => {
  // "CHINI 50KG 10-0 pkt 55.50/Kg"
  const name = t.replace(PRICED, '').replace(COUNTED, '');
  const bare = name === t ? withoutTwo(t, false, loose) : name;
  return bare !== t ? bare.trim() : withoutCount(t);
};
/** The same for writing that is remembered. What it is called tells whether a figure in it is of the name. */
const remembered = (t: string, item: KnownItem | undefined): string => {
  const names = item ? [item.name, ...(item.also ?? [])] : [];
  // "Shampoo Jum Rs 10 100-17" of "Shampoo Jumbo Rs 10", "No1 dhup 10" of "No 1 Agarbatti 10": as far as the last figure of
  // the name. "Good Day 10" is all of that item's name, and no ten of "Good Day".
  for (const m of t.matchAll(/(?<=[a-z].*)(?<![\d.])\d+(?:\.\d+)?(?![\d.])/gi)) {
    const own = names.find((n) => figuresOf(n).at(-1) === Number(m[0]));
    if (own) return t.slice(0, m.index) + own.slice(own.lastIndexOf(m[0]));
    if (!names.some((n) => figuresOf(n).includes(Number(m[0])))) break;
  }
  // "Sugar 5 kg x 42" of what is sold by the kilo.
  const loose =
    !!item && sizeIn(item.name) === null && item.units.some((u) => SIZE_UNIT.test(u.name));
  return without(t, loose);
};
const PRICED = /\s+\d{1,4}\s?-?\s?\d{0,3}\s*[a-z]{2,8}\.?\s+[\d.,]+\s?\/\s?[a-z]{1,8}\b.*$/i;
/** "P1 10 × 1210", the way a line by hand is written down here once its count and rate are proven. "P1>10X1210", the way
 * it was before. */
const COUNTED =
  /(?:\s+\d{1,3}(?: [a-z/]{1,8})? × \d[\d.]*|[>+]\d{1,3}\s?(?:c\/?[s5])?\s?[x×*@]\s?\d{2,6}\W*)$/i;
/** "Badi bowl 4 pcs x 85", "4 85": a count and a rate behind the name. Without a mark or a unit between them only where
 * the two give the amount: "Dettol 75 soap 10" and "500 g 12" are a name and a count. */
const TWO =
  /[^a-z\d)]+\d[\d,.]*\s?([a-z/]{0,8}?)\.?\s?((?:(?<![a-z])x|[×*@])?)\s?\d[\d,.]*(?:\/?-)?\s?([a-z]{0,8})\W*$/i;
const withoutTwo = (t: string, proven = false, loose = false) =>
  t.replace(TWO, (all: string, unit: string, mark: string, last: string) => {
    // "Badi bowl 12 pcs 5 ctn": five of that name.
    if (!proven && !mark && isUnit(unit) && isUnit(last)) return all;
    // "Besan 1 kg x 10": ten of a size, unless the two give the amount.
    if (SMALL.test(unit) || (SIZE_UNIT.test(unit) && !proven && !loose)) return all;
    const told = mark ? unit.length < 4 || isUnit(unit) : isUnit(unit) && !SIZE_UNIT.test(unit);
    return told || (proven && !unit) ? '' : all;
  });
/** The x of "Mix 5 kg" belongs to the name, that of "Mix x 5" does not. */
const withoutCount = (t: string) =>
  t
    .replace(
      /\s*(?:(?<![a-z])x|[×*=-])?\s*(?<![\d.])\d+(?:\.\d+)?(?![\d.]|\s*(?:gms?|g|ml)\b)\s*[a-z/]{0,4}\.?\s*-?$/i,
      '',
    )
    .trim() || t;

/** The figures of a line that may be a count or a rate. */
const plainFigures = (g: Goods) =>
  // "Cup Rs" and "47 48 pcs": the first of them is money.
  numbersIn(g.middle, MONEY.test(g.name)).filter(
    // Behind an item's own name "3 kg" is what was bought; behind a size it is one more figure of that.
    // The free ones of "24 +2" are no count.
    (n, i) => (n.after !== '+' || !i) && (!SIZE_UNIT.test(n.unit) || !/\d/.test(g.name)),
  );
/** The one that is the count: "15 pcs" of "15 pcs 12", never the money of "12/-". */
const countOn = (all: ReturnType<typeof numbersIn>) => {
  const nums = all.filter((n) => !n.rate);
  return (
    nums.findLast((n) => isUnit(n.unit) && !SIZE_UNIT.test(n.unit)) ??
    nums.findLast((n) => !SIZE_UNIT.test(n.unit)) ??
    nums.findLast((n) => !SMALL.test(n.unit))
  );
};
const off = (a: number, b: number) => Math.abs(a / b - 1);
const gives = (paise: number, amount: number) =>
  Math.abs(paise - amount) <= Math.max(50, amount * 0.002);
const isWeighed = (item?: KnownItem | null) => !!item?.units.some((u) => SIZE_UNIT.test(u.name));
const PIECES = /^(?:pcs?|ps?|pes|pieces?|nos?)\.?$/i;
/** "12/-", "99.00", and the "97.75 pcs" that nobody can buy: what one costs. Of what is `weighed` 12.25 may be the count. */
const isRate = (n: ReturnType<typeof numbersIn>[number], weighed = false) =>
  !!n.rate ||
  (isUnit(n.unit)
    ? PIECES.test(n.unit) && !Number.isInteger(n.value)
    : !weighed && /\.\d\d$/.test(n.digits));
/** Two of them that give the amount, or did before the "- 5%" behind them. */
function factorsOf(g: Goods) {
  const nums = plainFigures(g);
  const cut = /(?<![\d.])(\d{1,2}(?:\.\d+)?)\s?%/.exec(g.middle.map((w) => w.text).join(' '))?.[1];
  const whole = g.amount && cut ? g.amount / (1 - Number(cut) / 100) : null;
  // The last two that do: "5 kg 20 pkt x 5" for 100 is no 5 x 20.
  for (let j = nums.length - 1; j > 0; j--)
    for (let i = j - 1; i >= 0; i--)
      for (const amount of [g.amount, whole])
        if (amount && gives(nums[i]!.value * nums[j]!.value * 100, amount))
          return [nums[i]!, nums[j]!] as const;
  // "24 pcs 10-25" for 246: ten rupees and 25 paise.
  for (let j = nums.length - 1; j > 0; j--) {
    const [r, p] = [nums[j - 1]!, nums[j]!];
    const rate = { ...r, value: r.value + p.value / 100, unit: '', rate: true as const };
    if (/^\d\d$/.test(p.digits) && Number.isInteger(r.value) && !isUnit(r.unit) && g.amount)
      for (const q of nums.slice(0, j - 1))
        if (Math.abs(q.value * rate.value * 100 - g.amount) <= 50) return [q, rate] as const;
  }
  return null;
}
/** "250 gm" of what is sold by the kilo is a quarter of one. */
function inKilos(g: Goods, loose: Set<string | null>): Goods {
  if (g.checked || !loose.has(keyOf(g.name))) return g;
  const middle = [...g.middle];
  const text = middle.map((w) => w.text).join(' ');
  const [all, figure, unit] = /^\W*(\d{2,3})\s?(g|gms?|ml)\b\W*/i.exec(text) ?? [];
  if (!all) return g;
  const behind = /[a-z]/i.test(middle[0]!.text) ? 1 : 2;
  const kilos = { ...middle[0]!, text: `${Number(figure) / 1000}` };
  const of = { ...middle[behind - 1]!, text: /^m/i.test(unit!) ? 'ltr' : 'kg' };
  return { ...g, middle: [kilos, of, ...middle.slice(behind)] };
}
/** "-do-" and the like: the name above once more, with another size. */
const DITTO = /^\W*(?:d[o0]|ditto|same)\W*$|^[-\s]*["“”'`,]+[-\s"“”'`,]*$/i;

const OWN_SIZE = /^\W*(\d+(?:\.\d+)?)\s?(?!pcs?$)(\/-|[a-z]{0,3})\W*$/i;
/** A ditto line with the name above it. '" 60w 24 pcs' under "Bulb 100w" is 24 of the "Bulb 60w". */
function same(g: Goods, above: string, names: Set<string | null>): Goods {
  const family = above.replace(/[^a-z\d)]+(?:rs\W*)?\d+(?:\.\d+)?\s?(?:[a-z]{1,3}|\/-)?\W*$/i, '');
  const called = (name: string, size: Word[]) =>
    names.has(keyOf([name, ...size.map((w) => w.text)].join(' ')));
  for (const size of [g.middle.slice(0, 2), g.middle.slice(0, 1)]) {
    const [, figure] = OWN_SIZE.exec(size.map((w) => w.text).join(' ')) ?? [];
    if (!figure) continue;
    // With a count behind it, or the "5" of '" 5' would be the next size.
    const more = !!g.said || g.middle.slice(size.length).some((w) => /\d/.test(w.text));
    if (!more || !called(family, size)) continue;
    const [first, then] = factorsOf(g) ?? [];
    if (first?.value !== Number(figure)) return { ...g, name: family };
    // '" 5 - 48 pcs' for 240 is 48 at 5, or 48 of the "Soap 5".
    if (isUnit(then!.unit)) return { ...g, name: above, doubt: true };
  }
  // "60w" and "10/-" that are of no name here are still no price of the one above.
  const [, first, mark] = OWN_SIZE.exec(g.middle[0]?.text ?? '') ?? [];
  const other =
    first &&
    mark &&
    !isUnit(mark) &&
    !figuresOf(above).includes(Number(first)) &&
    !called(above, g.middle.slice(0, 1)) &&
    factorsOf(g)?.[1].value !== Number(first);
  return { ...g, name: above, ...(other ? { doubt: true } : {}) };
}
/** The shop has it in that size, and nothing else that it is more like: "Zeni dal 5 kg" is no "Zeni atta 5kg". */
function comesIn(name: string, size: number | null, names: string[]): boolean {
  const best = Math.max(0, ...names.filter((n) => sizeIn(n) === size).map((n) => nameFit(name, n)));
  return best > 0.6 && !names.some((n) => nameFit(name, withoutSize(n)) > best + 0.02);
}
/** "Zeni ata 5 kg 4": where the shop has a "Zeni atta 5kg" the 5 kg is the size, and the 4 counts them. */
function sized(g: Goods, names: string[]): Goods {
  const { more, qty, unit } = g.said ?? {};
  if (!more || more.unit || more.free || !SIZE_UNIT.test(unit!)) return g;
  return comesIn(g.name, sizeIn(`${qty}${unit}`), names)
    ? {
        ...g,
        name: `${g.name} ${qty} ${unit}`,
        named: true,
        said: { qty: more.qty, unit: '' },
        written: `${more.qty}`,
      }
    : g;
}
/** "24 pcs Soap 45" is "Soap 24 pcs 45", unless it is what an item is called: "5 Star 20". */
function turned({ front, ...g }: Goods, names: string[]): Goods {
  if (!front || g.checked || g.said) return g;
  const name = g.name.split(' ').slice(front.length).join(' ');
  const close = (t: string) => plain(t).replaceAll(' ', '');
  const [count] = numbersIn(front);
  const begin = `${count!.digits}${count!.unit}${close(name).slice(0, 3)}`.toLowerCase();
  if (names.some((n) => close(n).startsWith(begin))) return g;
  // "12 pkt Dal 5/- 45": the 5/- is a part of the name, the 45 is what one costs.
  const pays = (w: Word) =>
    !!g.amount && numbersIn([w]).some((n) => gives(count!.value * n.value * 100, g.amount!));
  const all = keyOf([name, ...g.middle.map((w) => w.text)].join(' '));
  // "5 kg Atta" may be the "Atta 5kg".
  const size = SIZE_UNIT.test(count!.unit) ? sizeIn(`${count!.digits}${count!.unit}`) : null;
  const sized = size !== null && comesIn(name, size, names);
  const called = names.some((n) => keyOf(n) === all);
  const is = g.middle.some(pays) || (count!.unit ? !sized : !g.middle.length || called);
  if (!is) return g;
  // "6 pkt Badi 294", the 6 hard to read: that 294 divides by it says so as well.
  const { value: qty, unit, sure } = count!;
  if (
    unit &&
    sure < 0.75 &&
    !/\d/.test(name) &&
    !g.middle.length &&
    g.amount &&
    g.amount % (qty * 50) === 0
  )
    return { ...g, name, said: { qty, unit }, written: `${qty} ${unit}` };
  return { ...g, front, name, middle: [...front, ...g.middle] };
}
/** "Good Day 5 x 20" is 20 of "Good Day 5", or 5 of "Good Day" at 20: every name of an item that the line begins with. */
function waysOf(g: Goods, names: Set<string | null>): Goods[] {
  const out = new Map<string, Goods>();
  const put = (way: Goods) => {
    const key = keyOf(way.name);
    // "Badi mix 100g 1 kg": the kilo adds nothing to the name.
    if (key && names.has(key) && !out.has(key)) out.set(key, way);
  };
  put({ ...g, named: true });
  // "Badi mix 10-36": the count hangs on the figure of the name.
  const words = g.middle.flatMap((w) => {
    const [, a, b] = /^(\d+(?:\/-)?)([-=–x×*]\s?\d.*)$/i.exec(w.text) ?? [];
    return a
      ? [
          { ...w, text: a },
          { ...w, text: b! },
        ]
      : [w];
  });
  if (g.said) {
    const { more, qty, unit } = g.said;
    // "Agarbatti 12 pcs" may be the name of an item and no count.
    const name = `${g.name} ${qty} ${unit}`;
    const { said, ...rest } = g;
    const after = more && { said: { qty: more.qty, unit: more.unit } };
    if (said && !more?.free) put({ ...rest, name, named: true, ...after });
    // "Mug 20 dz 6": six dozen of the "Mug 20".
    if (more && !more.free && !more.unit)
      put({ ...rest, name: `${g.name} ${qty}`, named: true, said: { qty: more.qty, unit } });
  }
  // The count that stood in front of the name is no part of it: "10 pkt Oil 3" is no "Oil 10".
  const front = words.filter((w) => g.front?.includes(w));
  const rest = words.filter((w) => !front.includes(w));
  for (let n = 1; n <= rest.length; n++) {
    // "500 ml - 12": the ml goes with the 500.
    put({
      ...g,
      name: [g.name, ...rest.slice(0, n).map((w) => w.text)].join(' '),
      named: true,
      middle: [...front, ...rest.slice(n)],
    });
  }
  return [...out.values()];
}
/** The figures of a line that are neither its count nor what one costs. */
function spare(figures: number[], count: Count, amount: number | null, last: number | null) {
  const left = [...figures];
  const take = (is: (n: number, i: number) => boolean) => {
    const i = left.findIndex(is);
    if (i >= 0) left.splice(i, 1);
    return i;
  };
  for (const n of count.of ?? [count.qty]) take((x) => x === n);
  const each = count.rate ?? (amount && count.how !== 'none' ? amount / count.qty : null);
  const like = (n: number) =>
    (each !== null && off(n * 100, each) <= 0.002) || (last !== null && off(n * 100, last) <= 0.04);
  // "10-25" and "52-00": the paise stand apart.
  const paise = (n: number, i: number) => each !== null && n * 100 + left[i + 1]! === each;
  const at = take(paise);
  if (at >= 0) left.splice(at, 1);
  else take(like);
  return left;
}

/** Without units: but the L of "Baniyan L 12" is a size, and that of "Soap l" may be a one. */
const wordsOf = (t: string) =>
  [...t.toLowerCase().matchAll(/[a-z]+/g)].flatMap(({ 0: w, index }) => {
    const unit = isUnit(w) && (w.length > 1 || /[\d/]\W{0,2}$/.test(t.slice(0, index)));
    return unit || /^(?:x|rs|re|per)$/.test(w) ? [] : [w];
  });
/** A word, or the S of "S/-", is no part of the name. */
function strange(text: string, name: string): boolean {
  const [on, own] = [wordsOf(text), wordsOf(name)];
  const joined = own.join('');
  return on.some(
    (w) =>
      !own.some((o) => alike(w, o) >= 0.7) &&
      !(w.length > 2 && joined.includes(w)) &&
      on.join('') !== joined,
  );
}
/** A figure stands on the line that is not of the item's name, not the count and not the price: whatever it is, it was
 * not understood. */
function unexplained(
  text: string,
  names: string[],
  count: Count,
  amount: number | null,
  last: number | null,
): boolean {
  const all = figuresOf(text);
  const [measure, size] = [measureIn(text), sizeIn(text)];
  return names.every((name) => {
    if (strange(text, name)) return true;
    const own = measureIn(name);
    if (measure && own && measure !== own) return true;
    // "500 ml" is what "1/2 ltr" says.
    const same = size !== null && size === sizeIn(name);
    const left = same ? figuresOf(withoutSize(text)) : [...all];
    for (const n of figuresOf(same ? withoutSize(name) : name))
      if (left.includes(n)) left.splice(left.indexOf(n), 1);
    return spare(left, count, amount, last).length > 0;
  });
}
/** How well a way to take the line explains it: 0 not at all, 1 as far as its figures go, 2 its price too, 3 to the point. */
function explains({ g, match, count }: Omit<Line, 'text'>, line: Goods): number {
  if (!match) return 0;
  const nums = numbersIn(g.middle);
  const two = factorsOf(g);
  const { last } = match;
  // Without a figure behind the name the usual price alone gave the count.
  const cost = !nums.length && count.how === 'worked' ? 0.2 : match.cost;
  // A figure that is neither count nor rate is of a name that is not this one: "Besan 1 kg x 10" is no loose Besan.
  const figures = [...(g.said ? [g.said.qty] : []), ...nums.map((n) => n.value)];
  if (spare(figures, count, g.amount, last).length || nums.some((n) => SMALL.test(n.unit)))
    return nums.some((n) => SIZE_UNIT.test(n.unit)) ? 0 : 0.5;
  // A count that stands on the paper comes before one that was worked out.
  const most = count.how === 'none' || !match.sure ? 1 : count.how === 'worked' ? 1.5 : 3;
  const fits = Math.min(most, cost >= 0.2 ? 3 : cost >= 0.1 ? 2 : cost >= 0 ? 1 : 0.9);
  // "Badi 20 pcs x 17" for 340: the 20 is the count, unless the price says otherwise.
  const pair = !two && fits < 2 ? factorsOf(line) : null;
  // "Badi 10 - 3 pcs": the 3 is.
  if (!pair || (isUnit(pair[1].unit) && !isUnit(pair[0].unit))) return fits;
  return 0;
}
/** Every count the last figure of a line can mean. An × or a unit is easily read as a digit beside it; the figure
 * before it is the size, never the count. */
function countsIn(g: Goods, weighed = false): { whole: number[]; parts: number[] } {
  if (g.said) return { whole: [g.said.qty], parts: g.said.saw ? [g.said.saw] : [] };
  // "4 x 85": one of the two is the count, the first unless the other has a unit. What the item cost says which.
  const two = factorsOf(g);
  if (two) {
    const [a, b] = two.map((n) => isRate(n, weighed));
    const second = a === b ? isUnit(two[1].unit) && !isUnit(two[0].unit) : a;
    const [q, r] = second ? [two[1], two[0]] : two;
    // "24 210 pcs" may be 24 at 210 a piece.
    const doubt = !isUnit(q.unit) || (second && !a);
    return { whole: [q.value], parts: doubt && r.value <= 500 ? [r.value] : [] };
  }
  const part = plainFigures(g).at(-1);
  if (part && !Number.isInteger(part.value)) return { whole: [part.value], parts: [] };
  // "2 kg" behind the very name of what is sold by the kilo.
  if (g.named && part && SIZE_UNIT.test(part.unit) && plainFigures(g).length === 1)
    return { whole: [part.value], parts: [] };
  // "24 pcs 10": the count is the figure that has a unit, but "12 pcs - 5" may be five of a name. "54/-" is money.
  const counted = plainFigures(g).filter((n) => isUnit(n.unit) && !SIZE_UNIT.test(n.unit));
  const one = counted.length === 1 && Number.isInteger(counted[0]!.value) ? counted[0]! : null;
  const text =
    one && !/[-=]/.test(plainFigures(g).at(-1)!.after)
      ? one.digits
      : [g.named ? '' : g.name, ...g.middle.map((w) => w.text)]
          .join(' ')
          .replace(/\d[\d.,]*\s?\/-/g, ' ');
  const out = new Set<number>();
  const all = [...text.matchAll(/\d+/g)];
  if (sizeIn(text) !== null && all.length < 2) return { whole: [], parts: [] };
  for (const m of all.slice(-1))
    for (let a = 0; a < m[0].length; a++)
      for (let b = a + 1; b <= Math.min(m[0].length, a + 3); b++) {
        const n = Number(m[0].slice(a, b));
        if (n > 0 && m[0][a] !== '0') out.add(n);
      }
  const last = all.at(-1)?.[0] ?? '';
  const whole = one?.value ?? (last.length <= 3 && Number(last) > 0 ? Number(last) : null);
  return {
    whole: whole === null ? [] : [whole],
    parts: [...out].filter((n) => n !== whole),
  };
}

type Line = { g: Goods; text: string; match: Match | null; count: Count; item: KnownItem | null };
type Count = {
  qty: number;
  rate: number | null;
  /** 'sure': the arithmetic proves it. 'check': read, nothing proves it. 'worked': amount ÷ usual cost. */
  how: 'sure' | 'check' | 'worked' | 'none';
  /** That of the count, where it is not the one on the paper. */
  unit?: string;
  /** The figures it was made of: 5 and 10 for "5 x 10 x 90". */
  of?: number[];
  unitDoubt?: boolean;
};
const SIZE_UNIT = /^(kgs?|kilos?|gms?|g|ml|ltrs?|l)$/i;
const SMALL = /^(gms?|g|ml)$/i;
/** What one costs when both counts of "2 dz 4 pc" are bought, in the item's unit `level`. */
function eachTogether(
  { qty, unit, more }: NonNullable<Goods['said']>,
  item: KnownItem,
  level: 1 | 2 | 3,
  amount: number,
): number | null {
  const big = levelOf(item, unit);
  const small = more!.unit ? levelOf(item, more!.unit) : null;
  const [a, b] = [big && unitsIn(item, big, level), small && unitsIn(item, small, level)];
  if (!a || !b) return null;
  const twice = Math.abs(more!.qty * b - qty * a) < 1e-6;
  return amount / (qty * a + (twice ? 0 : more!.qty * b));
}
/** "2 dz 4 pc" is 28 pieces where the item has both units, and "5 dz 1" is 61 where the price says so. */
function together(g: Goods, item: KnownItem | null, last: number | null, level: number | null) {
  const { qty, unit, more } = g.said!;
  const big = item && levelOf(item, unit);
  if (!big || more!.free) return null;
  const small = more!.unit ? levelOf(item, more!.unit) : big < 3 ? ((big + 1) as 2 | 3) : null;
  const per = small && unitsIn(item, big, small);
  // "6 dz 72 pcs" says the same twice.
  if (per && more!.unit && more!.qty === qty * per)
    return { qty, rate: null, how: 'check' as const, unit };
  if (!per || per <= more!.qty) return null;
  const all = qty * per + more!.qty;
  const own = level && unitsIn(item, level as 1 | 2 | 3, small);
  const away = (n: number) => (last && own ? off(g.amount! / n, last / own) : 1);
  return more!.unit || (away(all) <= 0.04 && away(all) < away(qty * per))
    ? { qty: all, rate: null, how: 'check' as const, unit: item.units[small - 1]!.name }
    : null;
}
/** One figure of the number is another one, or was not read: 90 for 10, 4 for 3, 2 for 12. */
const oneOff = (a: string, b: string): boolean =>
  a.length === b.length
    ? [...a].filter((c, i) => c !== b[i]).length === 1
    : a.length < b.length
      ? oneOff(b, a)
      : [...a].some((_, i) => a.slice(0, i) + a.slice(i + 1) === b);
/** The quantity of a handwritten line. `last` is what one unit of this item cost before. */
function countOf(
  g: Goods,
  last: number | null,
  item: KnownItem | null = null,
  level: number | null = null,
): Count {
  const amount = g.amount ?? 0;
  if (g.checked) return { qty: g.qty!, rate: Math.round(g.rate! * 100), how: 'sure' };
  if (g.said?.more && amount > 0) {
    const both = together(g, item, last, level);
    if (both) return both;
    // Two counts, and nothing says what they come to.
    if (g.said.more.unit) return { qty: 1, rate: null, how: 'none' };
    return { qty: g.said.qty, rate: null, how: 'check' };
  }
  const nums = plainFigures(g);
  const fits = (paise: number) => gives(paise, amount);
  if (amount > 0) {
    for (let i = 0; i + 2 < nums.length; i++) {
      const [a, b, c] = [nums[i]!, nums[i + 1]!, nums[i + 2]!];
      // The 1 of "1 kg 10 x 90" is no box.
      if (a.value === 1 || b.value === 1) continue;
      if (fits(a.value * b.value * c.value * 100) && a.value * b.value <= 5000)
        return {
          qty: a.value * b.value,
          of: [a.value, b.value],
          rate: Math.round(c.value * 100),
          how: 'sure',
          unitDoubt: true,
        };
    }
    const weighed = isWeighed(item);
    const two = factorsOf(g);
    if (two) {
      const [a, b] = two;
      const { whole } = countsIn(g, weighed);
      // "20 x 202" is 20 pieces, unless 20 is what it cost before. "20 pkt x 202" is 20 pkt.
      const away = (n: number) => (last === null ? 1 : off(n * 100, last));
      const costs = (n: number) => away(n) <= 0.12;
      const named = isUnit(a.unit) || isUnit(b.unit);
      // Pieces are counted whole, kilos are not: "9.50 x 10" is ten, "2.5 x 200" is two and a half kilos.
      const part = !Number.isInteger(a.value) && Number.isInteger(b.value) && !weighed;
      const [first, then] = [isRate(a, weighed), isRate(b, weighed)];
      // "2.5 x 480" of a peti that cost 480.
      const halves = !!level && !!item?.units[level - 1]?.holds;
      // "99 x 100" of what cost 99, or 100 of them: both may be what one costs.
      const both = first === then && !named && costs(a.value) && costs(b.value);
      const odd = isUnit(b.unit) && !isUnit(a.unit);
      const swap =
        first !== then
          ? first
          : !named && part && !halves
            ? true
            : !named && costs(a.value) && b.value <= 500
              ? !costs(b.value) || away(a.value) < away(b.value) - 0.005
              : // "24 210 pcs" of what cost 210: the unit goes with the rate.
                whole[0] === b.value &&
                !(odd && away(b.value) <= 0.02 && away(b.value) <= away(a.value));
      // "24 Soap 45": who counts first, counts in front. "5 Soap 24" of what costs 5 is a price first.
      const ahead = !!g.front && !(!named && away(a.value) <= 0.04 && away(b.value) > 0.5);
      const [q, r] = swap && !ahead ? [b, a] : [a, b];
      return {
        qty: q.value,
        rate: Math.round(r.value * 100),
        how:
          (both && (swap || away(r.value) > 0.005)) || (odd && !swap && costs(a.value))
            ? 'check'
            : q.unit || (last !== null && costs(r.value))
              ? 'sure'
              : 'check',
      };
    }
    // "4 bag Soap 262/-" for 786: the rate gives three of them, so the 4 may be a misread 3. What it cost before says so,
    // or the owner does.
    const seen = g.said?.qty ?? countOn(nums)?.value ?? 0;
    const each = nums.find(
      (n) =>
        !n.unit &&
        n.value !== seen &&
        oneOff(String(amount / n.value / 100), String(seen)) &&
        // "Agarbatti 12 pcs - 5" for 600 of what costs 120: the 5 counts them. "Soap 10/- 5" for 40 of what costs 8 too.
        !(last !== null && [n.value, seen].some((q) => off(amount / q, last) <= 0.12)),
    );
    if (each)
      return last !== null && off(each.value * 100, last) <= 0.12
        ? { qty: amount / each.value / 100, rate: Math.round(each.value * 100), how: 'check' }
        : { qty: 1, rate: null, how: 'none' };
    if (g.said && last === null) return { qty: g.said.qty, rate: null, how: 'check' };
    // "Badi mix 500 g" is the size, not 500 of them. "Sugar 5 kg" may be what was bought.
    const lastOne = countOn(nums);
    // "60 pcs", or a 12 read without a doubt: the paper counts for more than what it cost the last time.
    const plainly =
      lastOne &&
      Number.isInteger(lastOne.value) &&
      lastOne.value >= 1 &&
      lastOne.value <= 500 &&
      (lastOne.unit
        ? lastOne.sure >= 0.75 &&
          isUnit(lastOne.unit) &&
          // "50 kg 28 kg": the second one is the quantity.
          (!SIZE_UNIT.test(lastOne.unit) || nums.length > 1)
        : lastOne.sure >= 0.9)
        ? lastOne.value
        : null;
    const clear =
      lastOne && lastOne.sure >= 0.75 && /[x×X*]/.test(lastOne.after) ? lastOne.value : null;
    if (last !== null) {
      const { whole, parts } = countsIn(g);
      // "2.5 kg", "1.5 dz", and "2 kg" of what is sold by the kilo: at about the usual price it is that.
      const part = nums.at(-1);
      const weight =
        part && SIZE_UNIT.test(part.unit) && item && levelOf(item, part.unit) === level;
      if (
        part &&
        (weight || !Number.isInteger(part.value)) &&
        off(amount / part.value, last) <= 0.12
      )
        return {
          qty: part.value,
          rate: null,
          how: isUnit(part.unit) ? 'sure' : 'check',
        };
      const best = (list: number[]) =>
        list
          .map((q) => ({ q, off: Math.abs(amount / q / last - 1) }))
          .sort((a, b) => a.off - b.off)[0];
      const all = best(whole);
      const near = all && all.off <= 0.04 ? all : best(parts);
      const q = Math.round(amount / last);
      // "10 pkt Dal" is no single one, whatever it cost: only one figure for another is a slip of the reading.
      const front = !g.front || !lastOne || `${near?.q}`.length >= lastOne.digits.length;
      if (near && near.off <= 0.04 && front && (clear === null || clear === near.q))
        return {
          qty: near.q,
          rate: null,
          how:
            near === all &&
            near.q === q &&
            near.off <= 0.02 &&
            // 43 at ₹17.86 where it was ₹18, 100 at ₹92.06 where it was ₹92: one figure may be another.
            (Math.abs(amount / q - last) < 1 || amount % (q * 50) === 0)
              ? 'sure'
              : 'check',
        };
      // At another price than before it is still what the paper says.
      if (g.said) return { qty: g.said.qty, rate: null, how: 'check' };
      // The paper says ×2 and the usual cost says 1: the price changed or a digit is wrong. Only the owner knows.
      if (clear !== null && q !== clear && Math.abs(amount / clear / last - 1) > 0.25)
        return { qty: 1, rate: null, how: 'none' };
      if (plainly !== null && Math.abs(amount / plainly / last - 1) <= 0.25)
        return { qty: plainly, rate: null, how: 'check' };
      if (clear === null && q >= 1 && q <= 500 && Math.abs(amount / q / last - 1) <= 0.01) {
        // The usual price does not stand against a count on the paper that gives a price too.
        const other = lastOne && lastOne.value !== q ? lastOne.value : 1;
        return other > 1 && amount % (other * 50) === 0
          ? { qty: 1, rate: null, how: 'none' }
          : { qty: q, rate: null, how: 'worked' };
      }
    }
  }
  // "Badi mix 500 g" is the size, not 500 of them. "Sugar 5 kg" may be what was bought.
  const lastOne = countOn(nums);
  // "Kitab lal - 36": all the rest is the very name of an item. "Kitab lal 250" may be a size.
  const alone = (n: (typeof nums)[number]) =>
    !!g.named &&
    n.sure >= 0.85 &&
    nums.filter((o) => !o.rate).length === 1 &&
    // "Jhadu 65" for 65 is one of them and its price.
    n.value * 100 !== amount &&
    (/[-=]/.test(n.after) || n.value % 50 !== 0) &&
    (last === null || off(amount / n.value, last) <= 0.5);
  const sizeBefore =
    sizeIn(g.name) !== null || (nums.length > 1 && SIZE_UNIT.test(nums.at(-2)!.unit));
  if (
    lastOne &&
    Number.isInteger(lastOne.value) &&
    lastOne.value >= 1 &&
    lastOne.value <= 500 &&
    lastOne.sure >= 0.75 &&
    // "200 g 29": the figure after the size counts them.
    (/[x×X*]/.test(lastOne.after) ||
      isUnit(lastOne.unit) ||
      (!lastOne.unit && lastOne.sure >= 0.9 && sizeBefore) ||
      alone(lastOne))
  )
    return { qty: lastOne.value, rate: null, how: 'check' };
  return { qty: 1, rate: null, how: 'none' };
}

/** The quantity in a printed table. `last` is what one unit of this item cost before, with the tax. */
function countInTable(g: Goods, rate: number | null, last: number | null): Count {
  const free = g.free ?? 0;
  const { qty, amount } = g;
  const near = (a: number, b: number) => Math.abs(a / b - 1) <= 0.04;
  if (qty !== null && g.checked) return { qty: qty + free, rate: free ? null : rate, how: 'sure' };
  // Quantity, rate and amount do not go together: one was misread. What it cost before says which.
  const q = g.worked ?? 0;
  const far = (n: number) => Math.abs(amount! / n / last! - 1);
  if (qty !== null && amount && last && near(amount / (qty + free), last) && (q < 1 || q === qty))
    return {
      qty: qty + free,
      rate: null,
      // 39 at about the usual price is no proof where 40 gives it (or the price moved by more than 2%), or where the rate on the bill gives another amount.
      how:
        rate === null &&
        Math.round(amount / last) === qty + free &&
        Math.abs(amount / (qty + free) / last - 1) <= 0.02
          ? 'sure'
          : 'check',
    };
  // The rate gives one quantity, the paper and the usual cost another: that is for the owner.
  if (
    qty !== null &&
    amount &&
    last &&
    near(amount / (qty + free), last) &&
    far(qty + free) < far(q)
  )
    return { qty: qty + free, rate: null, how: 'check' };
  if (q >= 1 && (qty === null || (last && near(amount! / q, last))))
    return { qty: q + free, rate: free ? null : rate, how: 'worked' };
  if (qty !== null && (rate === null || amount === null))
    return { qty: qty + free, rate: free ? null : rate, how: 'check' };
  return { qty: 1, rate: null, how: 'none' };
}

/** "20-0 pkt at 55.80/Kg" for one item: in packs where it is bought in packs of that unit, else in kg. A new item gets
 * both units. What is loose beside the packs is only whole in kg. */
function countPacks(
  g: Goods,
  p: Pack,
  item: KnownItem | null,
): Count & { level: 1 | 2 | 3 | null; unit: string; holds: boolean } {
  const amount = g.amount ?? 0;
  const { all } = p;
  const kg = item?.units.find((u) => weightUnit(u.name) === p.of);
  const big = item?.units[0];
  const packs =
    kg?.level === 2 &&
    !weightUnit(big!.name) &&
    likeItsPack(unitKey(big!.name) === unitKey(p.unit), big!.holds, p.holds);
  // Another size than its bags have: a new size, or a count that was misread.
  const other = packs && !!big!.holds && Math.abs(big!.holds - p.holds) > p.holds * 0.02;
  const how = p.loose || other || otherSize(g) || !madeSo(p.holds, p.of) ? 'check' : 'sure';
  const loose = item ? !!kg && (!packs || p.loose > 0) : p.loose > 0;
  if (loose)
    return {
      qty: all,
      rate: Math.round(g.rate! * 100),
      how,
      level: kg?.level ?? 2,
      unit: p.of,
      holds: false,
    };
  const qty = Number((p.count + p.loose / p.holds).toFixed(6));
  const rate = amount / qty;
  return {
    qty,
    rate: Number.isInteger(rate) ? rate : null,
    how,
    level: packs || !item ? 1 : null,
    unit: p.unit,
    holds: packs || !item,
  };
}
/** "Atta 5kg", and a pack of it weighs 25 kg. */
const otherSize = (g: Goods): boolean => {
  const size = sizeIn(g.name);
  if (!g.pack || size === null) return false;
  const holds = g.pack.holds * (/^(?:kg|l)$/.test(g.pack.of) ? 1000 : 1);
  return Math.abs(holds - size) > size * 0.005;
};
const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** The unit of the quantity. "50 kg 2 bag", "50 kg x2": that of the 2, never that of the size. */
function unitOf(g: Goods, count: Count): string {
  if (count.unit) return count.unit;
  if (g.unit) return g.unit;
  if (g.said) return count.qty === g.said.qty ? g.said.unit : '';
  const nums = numbersIn(g.middle).filter((n) => isUnit(n.unit) || !n.unit);
  const counted =
    count.how === 'none' || count.unitDoubt
      ? nums.findLast((n) => n.unit)
      : nums.findLast((n) => n.value === count.qty);
  return counted?.unit ?? '';
}

/** By hand names start anywhere: only what stands on both sides of the lines and not between them is of another paper. */
function withoutBeside(sheet: Sheet): Sheet {
  const lines = sheet.goods.filter((g) => g.amount !== null).map((g) => g.row);
  const beside = sheet.goods.filter((g) => g.amount === null && besideBill(g.row, lines, true));
  if (!beside.length) return sheet;
  return {
    ...sheet,
    goods: sheet.goods.filter((g) => !beside.includes(g)),
    missed: [...sheet.missed, ...beside.map((g) => g.row)],
  };
}

/** The bill without the rows of the sum under its goods: up to there it comes to what the goods do. */
function withoutSum(sheet: Sheet, { words }: Taken): Sheet {
  const other = (r: Row) => !r.words.some((w) => words.has(w));
  return {
    ...sheet,
    goods: sheet.goods.filter((g) => g.amount !== null || other(g.row)),
    foot: sheet.foot.filter(other),
    extras: sheet.extras.filter(other),
    missed: sheet.missed.filter(other),
    total: sheet.goods.reduce((n, g) => n + (g.amount ?? 0), 0),
    adds: true,
  };
}

/** What one of a line costs, where that is a whole number of paise: as the paper says it, or from its amount. */
const eachOf = (l: DraftLine): number | null => {
  if (l.flags.includes('qty_unclear') || !l.printed_line_total_paise) return null;
  const each = l.unit_price_paise || l.printed_line_total_paise / l.qty;
  return Number.isInteger(each) && Math.round(l.qty * each) === l.printed_line_total_paise
    ? each
    : null;
};
/** Which lines the figures taken off are the price of, and how many of each: only where it can be no other line, and some
 * of it did come. */
function missing(
  lines: DraftLine[],
  off: number[],
  said: boolean,
): [line: number, count: number][] | null {
  // Of a line whose count was not read nobody knows what one of it costs: it may be that one.
  if (lines.some((l) => l.flags.includes('qty_unclear'))) return null;
  const found = off.map((paise) =>
    lines.flatMap((l, i): [number, number][] => {
      const each = eachOf(l);
      const n = each ? paise / each : 0;
      return n > 0 && Number.isInteger(l.qty) && Number.isInteger(n) && n <= l.qty ? [[i, n]] : [];
    }),
  );
  // Without a word for it ₹64 may be four of ₹16 or a discount: only a dearer thing is hardly ever hit by chance.
  const sure = ([i, n]: [number, number]) =>
    n < lines[i]!.qty && (said || eachOf(lines[i]!)! >= 5000);
  const one = found.flatMap((f) => (f.length === 1 && sure(f[0]!) ? f : []));
  return one.length === off.length && new Set(one.map(([i]) => i)).size === off.length ? one : null;
}

/** Puts what was read together as a draft bill. Anything not certain is flagged; nothing is ever posted from here. */
export function readBill(pages: Page[], about: About, known: Known): BillDraft | null {
  let rows = pages.flatMap((p, i) => rowsOf(p, i)).map(withoutNoughts);
  const allNames = known.items.flatMap((k) => [k.name, ...(k.also ?? [])]);
  const byId = new Map(known.items.map((k) => [k.id, k]));
  let list = vouchers(rows);
  // Goods given back would come into stock and onto what is owed: no draft at all, Claude or the owner looks at it.
  if (list?.back) return null;
  let table = list ?? printed(rows);
  // With headings it is a bill like any other, though a reference stands below it.
  const headed = list && printed(rows);
  if (headed && headed.goods.length > list!.goods.length) [list, table] = [null, headed];
  const quick = list
    ? rows
    : quickCounts(rows, allNames, (name, qty, paise) =>
        known.bought.some((b) => {
          if (Math.abs(qty * b.paise - paise) > paise * 0.03) return false;
          const k = byId.get(b.itemId);
          return !!k && [k.name, ...(k.also ?? [])].some((n) => nameFit(name, n) >= 0.5);
        }),
      );
  // A cash memo with printed headings, filled in by hand: the writing keeps to no column, what it adds up to counts.
  const priced = table?.goods.filter((g) => g.amount !== null) ?? [];
  if (table && !list && !table.adds && priced.every((g) => g.sure < 0.93)) {
    const byHand = handwritten(quick, about.today, allNames);
    if (byHand.adds && byHand.goods.length >= Math.max(2, priced.length)) table = null;
  }
  const place = (r: Row) => `${r.page} ${r.top}`;
  const quickly = new Set(quick.filter((r) => !rows.includes(r)).map(place));
  if (!table) rows = quick;
  const whole: Sheet = table ?? withoutBeside(handwritten(rows, about.today, allNames));
  // What was hard to read there was taken for a count and a unit: the owner compares it.
  for (const g of whole.goods) if (!table && quickly.has(place(g.row))) g.doubt = true;
  if (!whole.goods.length) return null;
  const goodsSum = whole.goods.reduce((n, g) => n + (g.amount ?? 0), 0);
  // A ledger print has no such sum under it. Where the bill gives another total than the two of it, that comes first.
  const sumUnder =
    list || !goodsSum
      ? null
      : takenOff(
          rows,
          whole.goods.filter((g) => g.amount !== null).map((g) => g.row),
          goodsSum,
        );
  const taken =
    sumUnder &&
    (whole.total === null ||
      [goodsSum, sumUnder.left].some((n) => Math.abs(whole.total! - n) <= NEAR))
      ? sumUnder
      : null;
  const sheet = taken ? withoutSum(whole, taken) : whole;
  const from = supplierIn(sheet.head, about);
  if (!from.id && !from.name && table && !list) from.name = printedName(sheet.head, about);
  const party = from.id ?? null;
  /** About the bill, and about single lines: those come last, a long bill can have many. */
  const notes: string[] = [];
  const ofLines: string[] = [];
  const said = (about.note ?? '')
    .split(/[,;\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const learnt: Known = {
    ...known,
    written: known.written.flatMap((w) => {
      const item = byId.get(w.itemId);
      const name = remembered(w.text, item);
      if (!table) {
        const before = BESIDE.exec(w.text)?.[1];
        const short = before ? remembered(before, item) : '';
        // "Tel 3 kg (sarson)" learnt for the mustard oil: "Tel" may be another item.
        const main = short && !allNames.some((n) => keyOf(n) === keyOf(short)) ? before! : w.text;
        // "2 Kg Choti rjm - 640": Claude writes a line down as it stands. That of "1 kg Besan 10" is the size of a "Besan 1 kg".
        const [, , unit, plainly] = /^\W*(\d{1,3}(?:\.\d+)?)\s?([a-z]+)\.?\s+(.*?)(?:\s*[-=~–]+\s*[\d,.]+\W*)?$/i.exec(main) ?? []; // prettier-ignore
        const names = [name, remembered(main, item), ...(unit && isUnit(unit) && !new RegExp(`(?<![a-z])${unit}(?![a-z])`, 'i').test(item?.name ?? '') ? [remembered(plainly!, item)] : [])]; // prettier-ignore
        return [...new Set(names)].map((text) => ({ ...w, text }));
      }
      // A printed name stands there as it did the last time, "24X10" and all. The unit behind it was put there by us.
      const bare = w.text.replace(/\s+([a-z]{1,8})\.?$/i, (all, u: string) =>
        isUnit(u) ? '' : all,
      );
      return [...new Set([w.text, bare, name])].map((text, cut) => ({ ...w, text, cut }));
    }),
  };

  /** "Choti rjm 2 kg (raajma)": the word that stood behind the amount, the owner's own whoever the bill was from. It is
   * looked for behind an amount only, and beside a name that is hard to read: "ramu wala" may stand behind any goods. */
  const besides: Known = {
    ...learnt,
    written: [
      ...learnt.written,
      ...known.written.flatMap((w) => {
        const own = BESIDE.exec(w.text)?.[2];
        return own ? [{ ...w, partyId: party, text: own }] : [];
      }),
    ],
  };

  const exactNames = new Set<string | null>(
    [
      ...known.items.flatMap((k) => [k.name, ...(k.also ?? [])]),
      ...learnt.written.map((w) => w.text),
    ].map(keyOf),
  );
  exactNames.delete(null);
  const loose = new Set(
    known.items
      .filter((k) => sizeIn(k.name) === null && k.units.some((u) => /^(?:k|l)/i.test(u.name)))
      .flatMap((k) => [k.name, ...(k.also ?? [])].map(keyOf)),
  );

  /** All that an item was ever called here. */
  const namesOf = (item: KnownItem) => [
    item.name,
    ...(item.also ?? []),
    ...learnt.written.filter((w) => w.itemId === item.id).map((w) => w.text),
  ];

  let brand = '';
  /** The name of the line above, unless one stands between that was not taken for goods. */
  let above = '';
  const between = (a: Row | undefined, b: Row) =>
    a?.page !== b.page ||
    rows.some((r) => r.page === b.page && r.top > a.top && r.top < b.top && /[a-z]{2}/i.test(r.text) && !sheet.goods.some((g) => g.row.top === r.top)); // prettier-ignore
  // "P1", "T14", "G2": a bill of short codes. A "55" among them is one more, its letter misread, and no size of the line above.
  const code = (g: Goods) => /^\W*[a-z]\d{1,2}\W*$/i.test(g.name);
  const codes = sheet.goods.filter(code).length > 1;
  const lines = sheet.goods.map((read, i): Line => {
    const again = !table && !!above && DITTO.test(read.name) && !between(sheet.goods[i - 1]?.row, read.row); // prettier-ignore
    const own = again ? same(read, above, exactNames) : turned({ ...read, name: tidy(read.name) }, allNames); // prettier-ignore
    const g = table ? read : sized(inKilos(own, loose), allNames);
    if (!again) above = g.name;
    const letters =
      /^[^a-z]*([a-z][a-z.&'-]+)/i.exec(g.name)?.[1] ??
      // "1 K Hing": a stray letter behind the count. "L Blue" is another size of the name above.
      (/^\W*\d/.test(read.row.text)
        ? g.name.split(' ').find((t) => /^[a-z]{3}/i.test(t) && !isUnit(t))
        : undefined) ??
      '';
    const only =
      (!letters && !((g.checked || g.said) && /[a-z]/i.test(g.name))) ||
      (sizeIn(g.name) !== null && !plain(g.name.replace(/\d+\s*[a-z]+/gi, '')).length);
    let text = [g.name, ...g.middle.map((w) => w.text), g.written ?? ''].join(' ').trim();
    // A line with nothing but a size goes on with the name above it.
    // An amount and nothing else: what it is for is asked, it is not the item above once more.
    if (!table && !text) text = g.row.text;
    else if (!table && only && brand && !(codes && /^\W*\d{1,2}\W*$/.test(g.name)))
      text = `${brand} ${text}`;
    else if (letters) brand = letters;
    // The owner's names, in the order of the bill, when there is one for every line.
    const told = said.length === sheet.goods.length ? said[i]! : null;
    // "Badi mix 5kg", "Badi mix 10 - 3 pcs": the figure is a part of the name where an item is called so.
    const plainly = g.named
      ? g.name
      : !table && !g.checked && !g.said && factorsOf(g)
        ? withoutTwo(text, true)
        : without(text);
    // The item in the word behind the amount.
    const by =
      !table && !told && g.beside
        ? as(g, g.beside.text, g.beside.sure, g.sure < 0.85 ? besides : learnt)
        : null;
    const another = (id: string) => !!by?.match?.sure && by.match.itemId !== id;
    const [first, ...others] = told || table || g.checked ? [] : waysOf(g, exactNames);
    if (first) {
      const all = [first, ...others].map((way) => {
        const l = as(way, way.name);
        return { ...l, fits: explains(l, g) };
      });
      const best = Math.max(...all.map((w) => w.fits));
      const top = all.filter((w) => w.fits === best);
      // The longest name of those that do.
      const l = top.at(-1)!;
      if (best > 0 && l.match) {
        const { itemId } = l.match;
        const also = all.some((w, i) => {
          const longer = i > all.indexOf(l) && w.fits > 0;
          return w.match?.itemId === itemId
            ? longer && !w.match.sure
            : longer || (w !== l && w.fits >= 1);
        });
        // "Soap 5 x 100 pkt" for 500: a hundred of the "Soap 5", or of the Soap at 5.
        const [, plainer = '', each] = /^(.*[a-z].*?)\W+(\d+(?:\.\d+)?)\W*$/i.exec(g.name) ?? [];
        const priced =
          !!each &&
          !!g.said &&
          exactNames.has(keyOf(plainer)) &&
          gives(Number(each) * g.said.qty * 100, g.amount ?? 0);
        return {
          ...l,
          text,
          match: {
            ...l.match,
            // "Besan 2 kg" at the price of two loose kilos and at that of the packet: nobody can say which.
            sure: l.match.sure && (top.length < 2 || best < 3),
            // Another name explains it too, though not as well: to be compared.
            certain: l.match.certain && !also && !priced && !another(itemId),
          },
        };
      }
    }
    // "Anmol1021": the figures after a name belong to the size and the quantity.
    const name = told ?? (table ? g.name : plainly.replace(/([a-z]{3})(\d)/gi, '$1 $2'));
    const l = as(g, name, told ? 1 : g.sure);
    // What stands behind the amount says it where the line itself does not. Where the two disagree, or only that word
    // knows it, the owner compares.
    if (!by?.match || (l.match?.sure && by.match.itemId === l.match.itemId)) return { ...l, text };
    const best =
      !l.match?.sure && (by.match.sure || by.match.score > (l.match?.score ?? 0)) ? by : l;
    const certain = best === l && !by.match.sure && l.match!.certain;
    return { ...best, match: best.match && { ...best.match, certain }, text };
  });

  /** The item, and how many of it, when the line is taken this way. */
  function as(g: Goods, name: string, sure = g.sure, among = learnt): Omit<Line, 'text'> {
    const { pack } = g;
    const rate =
      pack && g.amount
        ? g.amount / (pack.count + pack.loose / pack.holds)
        : g.rate !== null
          ? Math.round(g.rate * 100)
          : null;
    const paper =
      g.unit ||
      g.said?.unit ||
      // "2 dz x 1020": of a count and a rate it is the count that has it.
      (table ? null : factorsOf(g)?.find((n) => isUnit(n.unit))?.unit) ||
      (numbersIn(g.middle).findLast((n) => !SIZE_UNIT.test(n.unit))?.unit ?? '');
    const seen = (weighed: boolean) => ({
      // With the tax, like the costs it is compared with.
      rate: rate !== null && !pack && g.net && g.amount ? rate * (g.amount / g.net) : rate,
      rateIn: (item: KnownItem, level: 1 | 2 | 3) =>
        pack && weightUnit(item.units.find((u) => u.level === level)?.name ?? '') === pack.of
          ? (g.rate! * 100 * g.amount!) / (g.net ?? g.amount!)
          : g.said?.more && g.amount
            ? eachTogether(g.said, item, level, g.amount)
            : null,
      amount: g.amount,
      counts: table || g.checked ? (g.qty ? [g.qty] : []) : countsIn(g, weighed).whole,
      parts: table || g.checked ? [] : countsIn(g, weighed).parts,
      sure,
      unit: (item: KnownItem) => levelOf(item, paper),
    });
    const [pieces, kilos] = [seen(false), seen(true)];
    let match = whichItem(among, name, party, pieces);
    // "12.25 x 200" of what is sold by the kilo.
    if (`${kilos.counts}` !== `${pieces.counts}` && isWeighed(byId.get(match?.itemId ?? '')))
      match = whichItem(among, name, party, kilos);
    const item = byId.get(match?.itemId ?? '') ?? null;
    const last = match?.sure ? match.last : null;
    const count = pack
      ? countPacks(g, pack, match?.sure ? item : null)
      : table
        ? countInTable(g, rate, last)
        : countOf(g, last, match?.sure ? item : null, match?.level ?? null);
    return { g, match, count, item };
  }
  // The same item twice on one bill is nearly always a wrong match: only the better one stands.
  for (const l of lines) {
    if (!l.match?.sure) continue;
    const twin = lines.find((o) => o !== l && o.match?.sure && o.match.itemId === l.match!.itemId);
    if (twin && twin.match!.score >= l.match.score) l.match = { ...l.match, sure: false };
  }

  const out = lines.map(({ g, text, match, count: first, item }, i): DraftLine => {
    // Again: which item it is may have changed.
    const packed = g.pack ? countPacks(g, g.pack, match?.sure ? item : null) : null;
    const count = packed ?? first;
    const page = pages[g.row.page]!;
    const flags: string[] = [];
    const unit = packed?.unit ?? unitOf(g, count);
    /** What one pack holds, for an item that has its own units already. */
    const holds = packed?.holds ? { holds: g.pack!.holds, holds_unit: capital(g.pack!.of) } : null;
    const at = (v: number, whole: number) =>
      Math.round(Math.min(100, Math.max(0, (v / whole) * 100)) * 100) / 100;
    const pad = (g.row.right - g.row.left) * 0.02;
    const line: DraftLine = {
      unit_level: 1,
      qty: count.how === 'none' ? 1 : count.qty,
      unit_price_paise: 0,
      ...(g.amount !== null ? { printed_line_total_paise: g.amount } : {}),
      source_text: cap(
        `${text}${unit && !text.toLowerCase().includes(unit.toLowerCase()) ? ` ${unit}` : ''}${g.beside && !table ? ` (${g.beside.text.replace(/[()]/g, '')})` : ''}`,
        200,
      ),
      confidence: Math.round(100 * Math.min(g.sure || 0.5, match?.score ?? 0.5)),
      flags,
      strip: {
        page: g.row.page + 1,
        top: at(g.row.top, page.h),
        bottom: at(g.row.bottom, page.h),
        left: at(g.row.left - pad, page.w),
        right: at(g.row.right + pad, page.w),
        turn: page.turns,
      },
    };
    // The rate goes along only when it gives the amount to the paisa; otherwise the amount counts and the rate follows.
    if (count.rate !== null && g.amount !== null && Math.round(count.qty * count.rate) === g.amount)
      line.unit_price_paise = count.rate;
    else if (g.amount === null && count.rate !== null) line.unit_price_paise = count.rate;
    if (count.how === 'none') flags.push('qty_unclear');
    if (count.how === 'worked') flags.push('qty_from_amount');
    const name = item?.name ?? `Line ${i + 1}`;
    if (item && match!.sure) {
      line.item_id = item.id;
      const written = packed?.level ?? levelOf(item, unit);
      if (holds) line.proposed_item = holds;
      const each = g.amount !== null && count.how !== 'none' ? g.amount / line.qty : null;
      const usual = each !== null && match!.last ? Math.abs(each / match!.last - 1) : null;
      // Its price is that of another unit: one of the two was misread.
      const clash =
        written !== null &&
        match!.level !== null &&
        match!.level !== written &&
        usual !== null &&
        usual <= 0.12;
      // A unit the item does not have ("2 DOZ" of what is sold by the piece): only the usual cost can say it is the same.
      const level =
        (clash ? match!.level : written) ??
        (unit && !(usual !== null && usual <= 0.12)
          ? null
          : (match!.level ?? (item.units.length === 1 ? 1 : null)));
      if (level) line.unit_level = level;
      if (!level || clash || (count.unitDoubt && item.units.length > 1 && match!.level === null))
        flags.push('unit_unclear');
      if (
        usual !== null &&
        usual > 0.25 &&
        (written === null || (match!.level ?? written) === written)
      )
        ofLines.push(
          `${name}: ${rs(Math.round(each!))} each here, ${rs(match!.last!)} the last time`,
        );
      // Not word for word what is known, or at another price: filled in, with the paper beside it to compare.
      if (
        count.how === 'check' ||
        !match!.certain ||
        unexplained(text, namesOf(item), count, g.amount, match!.last)
      )
        flags.push('check');
    } else if (
      table &&
      g.sure >= 0.9 &&
      (match?.score ?? 0) < 0.62 &&
      // A dot or a number is no name for a new item.
      /[a-z]{3}/i.test(g.name)
    ) {
      line.proposed_item_name = cap(g.name, 120);
      if (packed) {
        const { unit: pkt, of, holds: conv1 } = g.pack!;
        line.unit_level = packed.level!;
        line.proposed_item = { unit1: capital(unitKey(pkt)), unit2: capital(of), conv1 };
      } else if (unit) line.proposed_item = { unit1: capital(unitKey(unit)) };
      // "Baci" for "Badi" was read at 0.96: a new name is there to stay, so its piece of the photo stands beside it.
      if (count.how === 'check' || g.sure < 0.97) flags.push('check');
    } else {
      flags.push('name_unclear');
      if (item && match!.score >= 0.5) line.item_id = item.id;
      if (holds) line.proposed_item = holds;
      else if (unit || count.unitDoubt) flags.push('unit_unclear');
      // Not sure enough to be a new item's name, but enough to search with.
      const said = table ? g.name : g.name.replace(/[^a-z]+$/i, '');
      if (g.sure >= (table ? 0.6 : 0.85) && /^[a-z][a-z.]{2}/i.test(said))
        line.proposed_item_name = cap(said, 120);
      if (count.how === 'check') flags.push('check');
    }
    if ((g.doubt || g.saw || g.word) && !flags.includes('check')) flags.push('check');
    const called = (item && match!.sure ? name : cap(g.name, 40)) || 'A line';
    if (g.saw)
      ofLines.push(
        `${called}: looks like ${rs(g.saw)}, ${rs(g.amount ?? 0)} fits the total. Compare it with the paper`,
      );
    if (g.word)
      ofLines.push(
        `${called}: looks like "${cap(g.word, 20)}", taken as ${rs(g.amount ?? 0)}. Compare it with the paper`,
      );
    if (g.said?.saw && count.qty !== g.said.saw)
      ofLines.push(
        `${called}: looks like ${g.said.saw} ${g.said.unit}, ${count.qty} goes into ${rs(g.amount ?? 0)}. Compare it with the paper`,
      );
    // "10+1", "10 dz +1", "5 dz 1": goods that came free, or a mark of the pen.
    const behind = g.said?.more && !g.said.more.unit && !count.unit ? g.said.more.qty : null;
    const plus = table ? null : /\d\s?[a-z]{0,8}\.?\s?\+\s?(\d{1,2})(?![\d.])/i.exec(text)?.[1];
    if (behind !== null || (plus && !/\+/.test(item?.name ?? ''))) {
      if (!flags.includes('check')) flags.push('check');
      ofLines.push(
        `${called}: ${plus ? `+${plus}` : behind} stands behind the count and is not entered. Add it if it came too`,
      );
    }
    if (g.left) ofLines.push(`${called}: ${bare(g.left)} beside ${rs(g.amount ?? 0)} is left out`);
    if (table && count.how === 'none' && g.qty !== null && g.rate !== null)
      ofLines.push(
        `${item && match!.sure ? name : cap(g.name, 40)}: ${g.qty} × ₹${g.rate} is not ${rs(g.net ?? g.amount ?? 0)}, check the quantity`,
      );
    if (otherSize(g)) {
      const p = g.pack!;
      ofLines.push(
        `${cap(g.name, 40)}: ${p.count} ${p.unit} is ${p.all} ${p.of}, ${p.holds} ${p.of} each`,
      );
    }
    if (g.free)
      ofLines.push(
        `${item && match!.sure ? name : cap(g.name, 40)}: ${g.qty} and ${g.free} free, entered as ${line.qty} for ${rs(g.amount ?? 0)}`,
      );
    return line;
  });

  const read =
    dateIn(sheet.day ?? sheet.head, about.today) ??
    dateIn(whole.foot, about.today) ??
    // Only at the head of a further page.
    dateIn(
      rows.filter((r) => /\bda?te?d?\b/i.test(r.text)),
      about.today,
    ) ??
    // "28/12", or with its strokes read as ones.
    (table
      ? null
      : strokes(
          rows.filter((r) => !sheet.goods.some((g) => g.row === r)),
          about.today,
        ));
  const lone =
    read || table
      ? null
      : shortDay(
          sheet.head.filter((r) => !sheet.missed.includes(r)),
          sheet.foot,
          about.today,
        );
  const day = read ?? lone?.day;
  const sum = goodsSum;
  let total = sheet.total;
  if (taken) {
    const { off, left, says } = taken;
    const gone = off.reduce((n, p) => n + p, 0);
    const all = rs(gone);
    const at = `under the items${taken.text && ` ("${cap(taken.text, 30)}")`}`;
    // Only a word that says so, or none at all beside a figure that is no whole per cent, is of goods that did not come.
    const cent = (Math.round((gone * 200) / sum) * sum) / 200;
    const lacks =
      says === 'back' || ((says === null || says === 'less') && Math.abs(gone - cent) > 50) // prettier-ignore
        ? sheet.taxed
          ? null
          : missing(out, off, says === 'back')
        : null;
    // Nothing but a round figure, or a good part of the bill, may be money that was paid: the bill stays what it was.
    const paid =
      says === 'paid' ||
      ((says === null || says === 'word') && off.some((p) => p % 1e4 === 0)) ||
      (!lacks && says !== 'discount' && gone > sum * 0.2);
    if (paid) {
      if (says !== 'paid' && whole.total !== null) total = whole.total;
      notes.push(
        `${all} is taken off ${at} and ${rs(left)} is left: ${
          taken.mixed
            ? `of ${off.map(rs).join(' and ')} enter what was paid as a payment, and the rest as goods that did not come or a discount`
            : says === 'paid'
              ? 'enter it as a payment'
              : 'enter it if it was paid, or if goods did not come'
        }`,
      );
    } else {
      total = left;
      const came = (lacks ?? []).map(([i, n]) => {
        const l = out[i]!;
        // With the amount alone the price of what came would stand nowhere.
        l.unit_price_paise = eachOf(l)!;
        l.received_qty = l.qty - n;
        if (!l.flags.includes('check')) l.flags.push('check');
        const name = known.items.find((k) => k.id === l.item_id)?.name ?? cap(l.source_text, 40);
        return `${name}: ${l.qty} billed, ${l.received_qty} came`;
      });
      notes.push(
        `${all} is taken off ${at}: ${rs(sum)} becomes ${rs(left)}. ${
          came.length
            ? `${came.join('. ')}. Compare it with the paper`
            : 'Enter it as a discount, or as goods that did not come'
        }`,
      );
    }
  }
  if (!from.id && !from.name) notes.unshift('Supplier not read, pick who the bill is from');
  if (sheet.others)
    notes.unshift(
      `The photo shows more than one bill. Only ${sheet.no ? `no. ${sheet.no}` : 'one'} is entered, scan the others one by one${sheet.others.some(Boolean) ? `: ${sheet.others.filter(Boolean).join(', ')}` : ''}`,
    );
  if (!day) notes.push("Date not read, today's date is filled in");
  else if (lone) notes.push(`"${cap(lone.text, 12)}" is taken as the date`);
  if (sheet.total === null) notes.push(`Total not read, the lines add up to ${rs(sum)}`);
  else if (!sheet.adds)
    notes.push(
      `The lines add up to ${rs(sum)} but the bill says ${rs(sheet.total)}, check every amount`,
    );
  // A rupee more or less is rounding only where there are paise to round.
  else if (
    !table &&
    Math.abs(sum - sheet.total) === 100 &&
    // "Round off 1" says so itself.
    ![...sheet.extras, ...sheet.foot].some((r) =>
      /(?:round|off|less|disc).*[^\d.,]1(?:\.00)?\W*$/i.test(r.text),
    ) &&
    sheet.goods.every((g) => (g.amount ?? 0) % 100 === 0)
  )
    notes.push(
      `The lines add up to ${rs(sum)} but the bill says ${rs(sheet.total)}: one of the figures may be a rupee off`,
    );

  for (const [looked, taken] of sheet.saw ?? [])
    notes.push(
      `The total was read as ${rs(looked)}, ${rs(taken)} fits the rest of the bill: compare it with the paper`,
    );
  if (sheet.left) notes.push(`${bare(sheet.left)} beside the total is left out`);
  if (sheet.taxed)
    notes.push(
      sheet.taxed === 'each'
        ? 'The GST beside each line is added to it'
        : `GST ${sheet.taxed}% is added to every line`,
    );
  // By hand a line is sometimes added below the total.
  const added = table ? [] : sheet.foot.filter((r) => maybeGoods(r) && !sheet.extras.includes(r));
  const missed = [...new Set([...sheet.missed, ...added])];
  if (missed.length)
    notes.push(`May be items too: ${cap(missed.map((r) => r.text).join('; '), 200)}`);
  // A printed bill has the shop's terms and bank there too, and its tax once more when the lines hold it.
  const under = (
    table
      ? sheet.extras
      : [...new Set([...sheet.extras, ...sheet.foot])].filter((r) => !missed.includes(r))
  )
    .filter(
      (r) => !table || !(sheet.taxed || sheet.total === null) || !/gst|tax|round/i.test(r.text),
    )
    .filter((r) => (extraOf(r) ? /\d/ : /\d{2}/).test(r.text));
  // The total is what the lines add up to, and yet there is a discount or freight below them.
  const apart =
    sheet.adds && !sheet.taxed ? under.filter((r) => itemsIn([r]).some((i) => !later(i))) : [];
  // "3011L" under the total is the 30/12 of the head once more. "2710" and "3012/-" may be what is left to pay.
  const [, , month = 'xx', date = 'xx'] = /^(\d+)-(\d\d)-(\d\d)$/.exec(day ?? '') ?? [];
  const [one, two] = [...month].map((d) => `[${d}lzi|]`);
  const again = new RegExp(`^\\s*${date}[1l|/-]${one}?${two}\\s*$`, 'i');
  const isDay = (r: Row) =>
    !!lone?.rows.includes(r) || (sheet.adds && again.test(r.text) && /[^\d\s.,]/.test(r.text));
  const also = under.filter((r) => !apart.includes(r) && !isDay(r));
  const texts = (list: Row[]) => cap(list.map((r) => r.text).join('; '), 200);
  if (apart.length) notes.push(`Not in the total, check it: ${texts(apart)}`);
  if (also.length) notes.push(`Also written under the items: ${texts(also)}`);
  const last =
    sheet.total === null
      ? null
      : lastFigure(
          sheet.foot.filter((r) => !isDay(r)),
          sheet.total,
          itemsIn([...sheet.extras, ...sheet.foot]),
          [
            sheet.goods.reduce((n, g) => n + (g.net ?? g.amount ?? 0), 0),
            sheet.total - (sheet.before ?? 0),
          ],
        );
  if (last) notes.push(`The last figure on the bill is "${last.text}", check the total`);
  // Up to 1,000 letters fit: what is said of the bill always does, then as many of the lines as there is room for.
  const fit = ofLines.findIndex(
    (_, i) => [...notes, ...ofLines.slice(0, i + 1)].join('. ').length > 960,
  );
  const rest = fit < 0 ? 0 : ofLines.length - fit;
  notes.push(...ofLines.slice(0, ofLines.length - rest));
  if (rest) notes.push(`${rest} more ${rest === 1 ? 'line' : 'lines'} to check`);
  const no = sheet.no ?? (sheet.others ? null : billNoIn(rows));
  // By hand, and most lines are of no use: neither known goods, nor proven by count times rate, nor even a name that was
  // read clearly. Then Claude looks at it, though every amount may be right. Where not even the sum agrees, a name that
  // looks clear says nothing.
  const vague =
    lines.length > 2 &&
    !sheet.adds &&
    (sheet.total === null || Math.abs(sheet.total - sum) > sheet.total / 4);
  const useful = lines.filter(
    ({ g, match, count }) =>
      match?.sure ||
      g.checked ||
      // The count and the rate on the paper give the amount.
      (count.how !== 'worked' &&
        count.rate !== null &&
        Math.round(count.qty * count.rate) === g.amount) ||
      // "K1", "T14": some write in short codes.
      (!vague &&
        ((match?.score ?? 0) >= 0.8 || (g.sure >= 0.85 && /[a-z]{3}|[a-z]\d/i.test(g.name)))),
  ).length;
  const poor = !table && useful * 2 < lines.length;
  return {
    ...(from.id
      ? { supplier_id: from.id }
      : from.name
        ? { proposed_supplier_name: cap(from.name, 120) }
        : {}),
    ...(no ? { bill_no: no } : {}),
    ...(day ? { bill_date: day } : {}),
    ...(total !== null ? { printed_total_paise: total } : {}),
    ai_note: cap(notes.join('. '), 1000),
    lines: out,
    ...(poor ? { poor } : {}),
  };
}
