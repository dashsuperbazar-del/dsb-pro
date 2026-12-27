import { handwritten, isUnit, numbersIn, type Goods, type Sheet } from './handwritten';
import { alike, plain, sizeIn, whichItem, type Known, type KnownItem, type Match } from './names';
import { printed } from './printed';
import { rowsOf, type Row } from './rows';
import type { Page } from './see';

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
};

const rs = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const cap = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

const MONTHS = 'janfebmaraprmayjunjulaugsepoctnovdec';
const DAY = /(?<!\d)(\d{1,2})\s?[-/.]\s?(\d{1,2})\s?[-/.]\s?(\d{4}|\d{2})(?!\d)/g;
/** "20-Dec-26", "20th December 2026": printed bills write it so. */
const DAY_NAMED =
  /(?<!\d)(\d{1,2})(?:st|nd|rd|th)?[\s\-/.,]{0,2}(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s\-/.,']{0,2}(\d{4}|\d{2})(?!\d)/gi;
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
      const before = r.text.slice(Math.max(0, m.index - 14), m.index);
      if (/due|exp|mfg|dob/i.test(before)) continue;
      found.push({ day, near: /da?te?d?\b/i.test(before) });
    }
  const near = found.filter((f) => f.near);
  const days = new Set((near.length ? near : found).map((f) => f.day));
  return days.size === 1 ? [...days][0]! : null;
}

export function billNoIn(rows: Row[]): string | null {
  for (const r of rows) {
    const m =
      /\b(?:invoice|inv|bill|memo|challan)\s*\.?\s*(?:no|number|#)\s*[.:]*\s*[:#-]?\s*([A-Z0-9][A-Z0-9/-]{0,24})/i.exec(
        r.text,
      );
    if (m && /\d/.test(m[1]!) && !/^\d{1,2}[-/]\d{1,2}[-/]\d{2,4}$/.test(m[1]!)) return m[1]!;
  }
  return null;
}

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
        !/^(m s|to|buyer|bill to|consignee)\b/.test(t) &&
        !/\b(invoice|tax|original|duplicate|copy|cash|credit|memo|gst\w*|phone|mob\w*|buyer|date|no|email|orissa|odisha|state|road|dist|delivery|note|order|despatch\w*|terms|ref\w*|sales|man)\b/.test(
          t,
        ) &&
        !(own && alike(t.replaceAll(' ', ''), own) > 0.6)
      );
    })
    .sort((a, b) => b.h - a.h);
  const [first, second] = list;
  return first && (!second || first.h >= second.h * 1.15) ? first.text.trim() : undefined;
}

const SAME: Record<string, string> = {
  kgs: 'kg', gms: 'g', gm: 'g', ltrs: 'l', ltr: 'l', pcs: 'pc', nos: 'pc', no: 'pc', pkts: 'pkt', packet: 'pkt',
  packets: 'pkt', pack: 'pkt', packs: 'pkt', dz: 'dozen', dzn: 'dozen', doz: 'dozen', dozens: 'dozen', ctns: 'ctn',
  carton: 'ctn', cartons: 'ctn', cases: 'case', bx: 'box', boxes: 'box', bags: 'bag', bundles: 'bundle', bdl: 'bundle',
  jars: 'jar', sets: 'set', tins: 'tin', btls: 'bottle', btl: 'bottle', bottles: 'bottle', strips: 'strip', piece: 'pc',
  pieces: 'pc',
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

/** The writing without its last figure, which is the quantity and changes from bill to bill. "400g" is a size: it stays. */
const without = (t: string) =>
  t
    .replace(/\s*[x×*=-]?\s*(?<!\d)\d+(?!\d|\s*(?:gms?|g|ml)\b)\s*[a-z]{0,4}\.?\s*-?$/i, '')
    .trim() || t;

/** Every count the last figure of a line can mean. An × or a unit is easily read as a digit beside it; the figure
 * before it is the size, never the count. */
function countsIn(g: Goods): number[] {
  const text = [g.name, ...g.middle.map((w) => w.text)].join(' ');
  const out = new Set<number>();
  const all = [...text.matchAll(/\d+/g)];
  if (sizeIn(text) !== null && all.length < 2) return [];
  for (const m of all.slice(-1))
    for (let a = 0; a < m[0].length; a++)
      for (let b = a + 1; b <= Math.min(m[0].length, a + 3); b++) {
        const n = Number(m[0].slice(a, b));
        if (n > 0 && m[0][a] !== '0') out.add(n);
      }
  return [...out];
}

type Count = {
  qty: number;
  rate: number | null;
  /** 'sure': the arithmetic proves it. 'check': read, nothing proves it. 'worked': amount ÷ usual cost. */
  how: 'sure' | 'check' | 'worked' | 'none';
  unitDoubt?: boolean;
};
/** The quantity of a handwritten line. `last` is what one unit of this item cost before. */
function countOf(g: Goods, last: number | null): Count {
  const amount = g.amount ?? 0;
  const nums = numbersIn(g.middle).filter(
    (n) => !/^(kgs?|gms?|g|ml|ltrs?|l)$/i.test(n.unit) || !/\d/.test(g.name),
  );
  const fits = (paise: number) => Math.abs(paise - amount) <= Math.max(50, amount * 0.002);
  if (amount > 0) {
    for (let i = 0; i + 2 < nums.length; i++) {
      const [a, b, c] = [nums[i]!, nums[i + 1]!, nums[i + 2]!];
      if (fits(a.value * b.value * c.value * 100) && a.value * b.value <= 5000)
        return {
          qty: a.value * b.value,
          rate: Math.round(c.value * 100),
          how: 'sure',
          unitDoubt: true,
        };
    }
    for (let i = 0; i < nums.length; i++)
      for (let j = i + 1; j < nums.length; j++) {
        const a = nums[i]!;
        const b = nums[j]!;
        if (!fits(a.value * b.value * 100)) continue;
        const swap =
          last !== null
            ? Math.abs(a.value * 100 - last) < Math.abs(b.value * 100 - last)
            : (!!b.unit && isUnit(b.unit)) ||
              (!Number.isInteger(a.value) && Number.isInteger(b.value));
        const [q, r] = swap ? [b, a] : [a, b];
        return {
          qty: q.value,
          rate: Math.round(r.value * 100),
          how: last !== null || q.unit ? 'sure' : 'check',
        };
      }
    const lastOne = nums.at(-1);
    const clear =
      lastOne && lastOne.sure >= 0.75 && /[x×X*]/.test(lastOne.after) ? lastOne.value : null;
    if (last !== null) {
      const near = countsIn(g)
        .map((q) => ({ q, off: Math.abs(amount / q / last - 1) }))
        .sort((a, b) => a.off - b.off)[0];
      const q = Math.round(amount / last);
      if (near && near.off <= 0.04 && (clear === null || clear === near.q))
        return { qty: near.q, rate: null, how: 'sure' };
      // The paper says ×2 and the usual cost says 1: the price changed or a digit is wrong. Only the owner knows.
      if (clear !== null && q !== clear && Math.abs(amount / clear / last - 1) > 0.25)
        return { qty: 1, rate: null, how: 'none' };
      if (clear === null && q >= 1 && q <= 500 && Math.abs(amount / q / last - 1) <= 0.01)
        return { qty: q, rate: null, how: 'worked' };
    }
  }
  const lastOne = nums.at(-1);
  if (
    lastOne &&
    Number.isInteger(lastOne.value) &&
    lastOne.value >= 1 &&
    lastOne.value <= 500 &&
    lastOne.sure >= 0.75 &&
    (/[x×X*]/.test(lastOne.after) || isUnit(lastOne.unit))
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
  if (qty !== null && amount && last && near(amount / (qty + free), last))
    return { qty: qty + free, rate: null, how: 'sure' };
  const net = g.net ?? amount;
  const q = rate && net ? Math.round(net / rate) : 0;
  if (
    q >= 1 &&
    Math.abs(q * rate! - net!) <= Math.max(50, net! * 0.002) &&
    (qty === null || (last && near(amount! / q, last)))
  )
    return { qty: q + free, rate: free ? null : rate, how: 'worked' };
  if (qty !== null && (rate === null || amount === null))
    return { qty: qty + free, rate: free ? null : rate, how: 'check' };
  return { qty: 1, rate: null, how: 'none' };
}

/** Puts what was read together as a draft bill. Anything not certain is flagged; nothing is ever posted from here. */
export function readBill(pages: Page[], about: About, known: Known): BillDraft | null {
  const rows = pages.flatMap((p, i) => rowsOf(p, i));
  const table = printed(rows);
  const sheet: Sheet = table ?? handwritten(rows);
  if (!sheet.goods.length) return null;
  const from = supplierIn(sheet.head, about);
  if (!from.id && !from.name && table) from.name = printedName(sheet.head, about);
  const party = from.id ?? null;
  const notes: string[] = [];
  const said = (about.note ?? '')
    .split(/[,;\n]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const learnt: Known = {
    ...known,
    written: known.written.map((w) => ({ ...w, text: without(w.text) })),
  };

  type Line = { g: Goods; text: string; match: Match | null; count: Count; item: KnownItem | null };
  let brand = '';
  const lines = sheet.goods.map((read, i): Line => {
    const g = table ? read : { ...read, name: tidy(read.name) };
    const letters = /^[^a-z]*([a-z][a-z.&'-]+)/i.exec(g.name)?.[1] ?? '';
    const only =
      !letters || (sizeIn(g.name) !== null && !plain(g.name.replace(/\d+\s*[a-z]+/gi, '')).length);
    let text = [g.name, ...g.middle.map((w) => w.text)].join(' ').trim();
    // A line with nothing but a size goes on with the name above it.
    if (!table && only && brand) text = `${brand} ${text}`;
    else if (letters) brand = letters;
    // The owner's names, in the order of the bill, when there is one for every line.
    const told = said.length === sheet.goods.length ? said[i]! : null;
    const rate = g.rate !== null ? Math.round(g.rate * 100) : null;
    const seen = {
      // With the tax, like the costs it is compared with.
      rate: rate !== null && g.net && g.amount ? rate * (g.amount / g.net) : rate,
      amount: g.amount,
      counts: table ? (g.qty ? [g.qty] : []) : countsIn(g),
      sure: g.sure,
    };
    // "Anmol1021": the figures after a name belong to the size and the quantity.
    const name = told ?? (table ? g.name : without(text).replace(/([a-z]{3})(\d)/gi, '$1 $2'));
    const match = whichItem(learnt, name, party, told ? { ...seen, sure: 1 } : seen);
    const item = known.items.find((k) => k.id === match?.itemId) ?? null;
    const last = match?.sure ? match.last : null;
    const count = table ? countInTable(g, rate, last) : countOf(g, last);
    return { g, text, match, count, item };
  });
  // The same item twice on one bill is nearly always a wrong match: only the better one stands.
  for (const l of lines) {
    if (!l.match?.sure) continue;
    const twin = lines.find((o) => o !== l && o.match?.sure && o.match.itemId === l.match!.itemId);
    if (twin && twin.match!.score >= l.match.score) l.match = { ...l.match, sure: false };
  }

  const out = lines.map(({ g, text, match, count, item }, i): DraftLine => {
    const page = pages[g.row.page]!;
    const flags: string[] = [];
    const unit = g.unit || g.middle.map((w) => w.text.replace(/^[\d.x×]+/i, '')).find(isUnit) || '';
    const at = (v: number, whole: number) =>
      Math.round(Math.min(100, Math.max(0, (v / whole) * 100)) * 100) / 100;
    const pad = (g.row.right - g.row.left) * 0.02;
    const line: DraftLine = {
      unit_level: 1,
      qty: count.how === 'none' ? 1 : count.qty,
      unit_price_paise: 0,
      ...(g.amount !== null ? { printed_line_total_paise: g.amount } : {}),
      source_text: cap(
        `${text}${unit && !text.toLowerCase().includes(unit.toLowerCase()) ? ` ${unit}` : ''}`,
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
      const written = levelOf(item, unit);
      const each = g.amount !== null && count.how !== 'none' ? g.amount / line.qty : null;
      const usual = each !== null && match!.last ? Math.abs(each / match!.last - 1) : null;
      // A unit the item does not have ("2 DOZ" of what is sold by the piece): only the usual cost can say it is the same.
      const level =
        written ??
        (unit && !(usual !== null && usual <= 0.12)
          ? null
          : (match!.level ?? (item.units.length === 1 ? 1 : null)));
      if (level) line.unit_level = level;
      if (!level || (count.unitDoubt && item.units.length > 1 && match!.level === null))
        flags.push('unit_unclear');
      if (
        usual !== null &&
        usual > 0.25 &&
        (written === null || (match!.level ?? written) === written)
      )
        notes.push(
          `${name}: ${rs(Math.round(each!))} each here, ${rs(match!.last!)} the last time`,
        );
      // Read from handwriting and matched from memory: filled in, with the paper beside it to compare.
      if (count.how === 'check' || (!table && !match!.certain)) flags.push('check');
    } else if (table && g.sure >= 0.9 && (match?.score ?? 0) < 0.62) {
      line.proposed_item_name = cap(g.name, 120);
      if (unit) line.proposed_item = { unit1: unitKey(unit) };
      if (count.how === 'check') flags.push('check');
    } else {
      flags.push('name_unclear');
      if (item && match!.score >= 0.5) line.item_id = item.id;
      if (unit || count.unitDoubt) flags.push('unit_unclear');
    }
    if (table && count.how === 'none' && g.qty !== null && g.rate !== null)
      notes.push(
        `${item && match!.sure ? name : cap(g.name, 40)}: ${g.qty} × ₹${g.rate} is not ${rs(g.net ?? g.amount ?? 0)}, check the quantity`,
      );
    if (g.free)
      notes.push(
        `${item && match!.sure ? name : cap(g.name, 40)}: ${g.qty} and ${g.free} free, entered as ${line.qty} for ${rs(g.amount ?? 0)}`,
      );
    return line;
  });

  const day = dateIn(sheet.head, about.today) ?? dateIn(sheet.foot, about.today);
  const sum = sheet.goods.reduce((n, g) => n + (g.amount ?? 0), 0);
  if (!from.id && !from.name) notes.unshift('Supplier not read, pick who the bill is from');
  if (!day) notes.push("Date not read, today's date is filled in");
  if (sheet.total === null) notes.push(`Total not read, the lines add up to ${rs(sum)}`);
  else if (!sheet.adds)
    notes.push(
      `The lines add up to ${rs(sum)} but the bill says ${rs(sheet.total)}, check every amount`,
    );
  if (sheet.taxed) notes.push(`GST ${sheet.taxed}% is added to every line`);
  if (sheet.missed.length)
    notes.push(`May be items too: ${cap(sheet.missed.map((r) => r.text).join('; '), 200)}`);
  // A printed bill has the shop's terms and bank there too, and its tax once more when the lines hold it.
  const under = (table ? sheet.extras : [...new Set([...sheet.extras, ...sheet.foot])])
    .filter(
      (r) => !table || (!sheet.adds && sheet.total !== null) || !/gst|tax|round/i.test(r.text),
    )
    .map((r) => r.text)
    .filter((t) => /\d{2}/.test(t));
  if (under.length) notes.push(`Also written under the items: ${cap(under.join('; '), 200)}`);
  const no = billNoIn([...sheet.head, ...sheet.foot]);
  return {
    ...(from.id
      ? { supplier_id: from.id }
      : from.name
        ? { proposed_supplier_name: cap(from.name, 120) }
        : {}),
    ...(no ? { bill_no: no } : {}),
    ...(day ? { bill_date: day } : {}),
    ...(sheet.total !== null ? { printed_total_paise: sheet.total } : {}),
    ai_note: cap(notes.join('. '), 1000),
    lines: out,
  };
}
