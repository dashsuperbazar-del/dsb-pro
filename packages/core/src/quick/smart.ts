// Smart entry bar (Quick Bill), ported from the Calculator app 0.0.111 (same owner, MIT; handoff 5 Dec 2026).
// "kurkure 12 5dz", "do kilo cheeni", "rice 20rs", "sugar 2kg -5%", "sugar 2kg, gud 1kg", "undo".
// Item names are matched FIRST (longest match wins), so numbers inside a name ("Kurkure 12", "10 Marie", "44/-") stay
// part of the name. When two items fit equally it offers choices: it NEVER guesses.
// This module only READS the text. Money rules are DSB's and live in the caller (apps/admin lib/quickSale.ts):
// "₹X of" rounds the quantity DOWN, typed rates are refused in Quick Bill, prices come from the server.
import { parseRupeesToPaise } from '../fixedPoint';

export type SmartItem = {
  id: string;
  name: string;
  uses?: number;
  /** canonical unit it is sold in */ unit: string;
  /** 0096: the owner's saved spoken names for this item ("cheeni"), matched only as a whole phrase */
  aliases?: readonly string[];
  /** 0110: several items of one price billed as one ("Soap 10"): the number in its name is a price */
  is_group?: boolean;
};
export type SmartDisc = { kind: 'pct'; value: string } | { kind: 'amt'; paise: number };
export type SmartEntry<T extends SmartItem> = {
  item: T;
  /** decimal string; absent with amountPaise (worked out from the price) */
  qty?: string;
  unit?: string;
  amountPaise?: number;
  /** the item was found by this saved name (shown on the line note) */
  savedName?: string;
  /** a typed LINE TOTAL said with a quantity ("cheeni 4 kg 500 total 265", "4 kg 500 265 ka") */
  totalPaise?: number;
  /** a typed rate ("@58", "58/kg") in paise per rateUnit (or per the item's unit) */
  ratePaise?: number;
  rateUnit?: string;
  disc?: SmartDisc;
};
export type SmartResult<T extends SmartItem> =
  | { kind: 'empty' }
  | { kind: 'undo' }
  | { kind: 'lines'; lines: SmartEntry<T>[] }
  | {
      kind: 'choose';
      why: string;
      /** learn: picking this option may save the unknown word as the item's name (0096, owner/manager) */
      options: Array<{ label: string; text: string; learn?: { name: string; itemId: string } }>;
    }
  | { kind: 'unknown'; name: string; suggestions: T[] }
  | { kind: 'error'; message: string };
/** owner rule 18 Dec 2026: "59 kilo/per kg/@59" = rate, "total 59"/"59 ka" after a quantity = line total, a bare
 * "59" after a quantity = ask. Typed prices are owner/manager only; the caller (quickSale) enforces that. */

export const SMART_UNITS: Record<string, string> = {
  kg: 'kg',
  kgs: 'kg',
  kilo: 'kg',
  kilos: 'kg',
  kilogram: 'kg',
  kilograms: 'kg',
  kilu: 'kg',
  g: 'g',
  gm: 'g',
  gms: 'g',
  gram: 'g',
  grams: 'g',
  gr: 'g',
  l: 'l',
  lt: 'l',
  ltr: 'l',
  ltrs: 'l',
  litre: 'l',
  litres: 'l',
  liter: 'l',
  liters: 'l',
  ml: 'ml',
  mls: 'ml',
  pc: 'pc',
  pcs: 'pc',
  piece: 'pc',
  pieces: 'pc',
  nos: 'pc',
  no: 'pc',
  nag: 'pc',
  pkt: 'pkt',
  pkts: 'pkt',
  packet: 'pkt',
  packets: 'pkt',
  pack: 'pkt',
  packs: 'pkt',
  pk: 'pkt',
  dz: 'dz',
  doz: 'dz',
  dozen: 'dz',
  dozens: 'dz',
  darjan: 'dz',
  darzan: 'dz',
  dajan: 'dz',
  box: 'box',
  boxes: 'box',
  bag: 'bag',
  bags: 'bag',
  bori: 'bag',
  case: 'case',
  cases: 'case',
  ctn: 'ctn',
  carton: 'ctn',
  cartons: 'ctn',
  peti: 'ctn',
  petiyan: 'ctn',
  bdl: 'bdl',
  bundle: 'bdl',
  bundles: 'bdl',
  tray: 'tray',
  trays: 'tray',
  strip: 'strip',
  strips: 'strip',
  roll: 'roll',
  rolls: 'roll',
  m: 'm',
  metre: 'm',
  meter: 'm',
  mtr: 'm',
  qtl: 'qtl',
  quintal: 'qtl',
  quintals: 'qtl',
};
const NUM_WORDS: Record<string, number> = {
  ek: 1,
  do: 2,
  teen: 3,
  tin: 3,
  char: 4,
  chaar: 4,
  paanch: 5,
  panch: 5,
  chhe: 6,
  che: 6,
  chah: 6,
  saat: 7,
  sat: 7,
  aath: 8,
  ath: 8,
  nau: 9,
  das: 10,
  gyarah: 11,
  barah: 12,
  terah: 13,
  chaudah: 14,
  pandrah: 15,
  solah: 16,
  satrah: 17,
  atharah: 18,
  unnis: 19,
  bees: 20,
  pachees: 25,
  pachchis: 25,
  tees: 30,
  chalis: 40,
  pachas: 50,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
};
const FIXED: Record<string, number> = {
  aadha: 0.5,
  adha: 0.5,
  aadhaa: 0.5,
  half: 0.5,
  paav: 0.25,
  pav: 0.25,
  pao: 0.25,
  quarter: 0.25,
  dedh: 1.5,
  dhai: 2.5,
  dhaai: 2.5,
  adhai: 2.5,
};
const MONEY = new Set(['rs', 'rs.', 'rupee', 'rupees', 'inr', '₹', 'rupay', 'rupaye']);
const SEPARATORS = new Set([',', ';', '+', '&', 'and', 'aur']);
/** Shop words for the same thing (cheeni = sugar). Extend from real shop use. */
export const SMART_ALIASES: string[][] = [
  ['sugar', 'cheeni', 'chini', 'shakkar'],
  ['rice', 'chawal', 'chaval'],
  ['salt', 'namak'],
  ['jaggery', 'gud', 'gur'],
  ['egg', 'anda', 'ande'],
  ['tea', 'chai', 'chaay'],
  ['milk', 'doodh', 'dudh'],
  ['flour', 'atta', 'aata'],
  ['oil', 'tel'],
  ['dal', 'daal'],
  ['semolina', 'suji', 'sooji', 'rava'],
  ['soap', 'sabun'],
  ['mustard', 'sarson'],
];
/** Hindi-script words the phone's Hindi mic writes, read as their Roman shop words (Dec 2026 owner test:
 * "cheeni 4 kg 500" came back as "चीनी 4 क 500"). A lone "क" right after a number is kg. */
const HINDI: Record<string, string> = {
  किलो: 'kilo',
  किलोग्राम: 'kilogram',
  केजी: 'kg',
  ग्राम: 'gram',
  लीटर: 'litre',
  लिटर: 'litre',
  मिली: 'ml',
  एमएल: 'ml',
  पीस: 'piece',
  पैकेट: 'packet',
  पाकेट: 'packet',
  दर्जन: 'darjan',
  डिब्बा: 'box',
  बोरी: 'bori',
  कार्टन: 'carton',
  पेटी: 'peti',
  एक: 'ek',
  दो: 'do',
  तीन: 'teen',
  चार: 'chaar',
  पांच: 'paanch',
  पाँच: 'paanch',
  छह: 'chhe',
  छः: 'chhe',
  छे: 'chhe',
  सात: 'saat',
  आठ: 'aath',
  नौ: 'nau',
  दस: 'das',
  बीस: 'bees',
  सौ: 'sau',
  हजार: 'hazar',
  हज़ार: 'hazar',
  आधा: 'aadha',
  पाव: 'paav',
  सवा: 'sawa',
  पौने: 'paune',
  डेढ़: 'dedh',
  डेढ: 'dedh',
  ढाई: 'dhai',
  साढ़े: 'saade',
  साढे: 'saade',
  रुपये: 'rupaye',
  रुपए: 'rupaye',
  रुपया: 'rupaye',
  रूपये: 'rupaye',
  का: 'ka',
  के: 'ke',
  की: 'ki',
  और: 'aur',
  चीनी: 'cheeni',
  कुल: 'kul',
  टोटल: 'total',
  प्रति: 'prati',
  शक्कर: 'shakkar',
  चावल: 'chawal',
  नमक: 'namak',
  गुड़: 'gud',
  गुड: 'gud',
  अंडा: 'anda',
  अंडे: 'ande',
  चाय: 'chai',
  दूध: 'doodh',
  आटा: 'atta',
  तेल: 'tel',
  दाल: 'dal',
  घी: 'ghee',
  मैदा: 'maida',
  सूजी: 'suji',
  बेसन: 'besan',
  मैगी: 'maggi',
  कुरकुरे: 'kurkure',
  बिस्कुट: 'biscuit',
  साबुन: 'sabun',
  सरसों: 'sarson',
};
const SAADE = new Set(['saade', 'sade', 'sadhe', 'saadhe']);
const TOTAL = new Set(['total', 'kul', '=']);
const PER = new Set(['per', 'prati', 'pr']);
const LOOSE = new Set(['kg', 'g', 'l', 'ml']);
/** "59 ka" = rupees' worth (owner rule, Dec 2026). */
const WORTH = new Set(['ka', 'ke']);
const GRAM_OF: Record<string, string> = { kg: 'g', l: 'ml' };

type Tok = { raw: string; t: string; num?: number };

function tokenize(text: string): Tok[] {
  const s = text
    .toLowerCase()
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/½/g, ' 0.5 ')
    .replace(/¼/g, ' 0.25 ')
    .replace(/¾/g, ' 0.75 ')
    .replace(
      /(\d+)\s*\/\s*(\d+)(?!\d)/g,
      (_m, a: string, b: string) => (Number(b) > 0 ? ` ${Number(a) / Number(b)} ` : ' ÷0 '), // a/0: unreadable, the entry is refused
    );
  const out: Tok[] = [];
  for (const m of s.matchAll(
    /\d*\.\d+|\d+(?:\.\d+)?|₹|@|%|=|\/-|\/|-|,|;|\+|&|rs\.|[\p{L}\p{M}]+/gu,
  )) {
    const raw = m[0];
    if (/^\.?\d/.test(raw)) out.push({ raw, t: raw, num: Number(raw) });
    else if (raw === 'क' && out[out.length - 1]?.num !== undefined) out.push({ raw, t: 'kg' });
    else out.push({ raw, t: HINDI[raw] ?? raw });
  }
  return out;
}

/** "eggs" -> "egg"; short words and "ss" endings stay. */
export function singular(w: string): string {
  return w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w;
}
/** Typo skeleton: letters only, repeats collapsed, vowels after the first letter dropped ("sugr" ~ "sugar"). */
export function skeleton(w: string): string {
  const s = w
    .toLowerCase()
    .replace(/[^a-z]/g, '')
    .replace(/(.)\1+/g, '$1');
  return s.slice(0, 1) + s.slice(1).replace(/[aeiou]/g, '');
}

/** money: which of toks is a price in the name ("Biscuits ₹5"); the sign itself is not kept. */
type Indexed<T> = {
  item: T;
  toks: string[];
  alpha: number;
  money: ReadonlySet<number>;
  saved?: string;
};
type Index<T> = { idx: Indexed<T>[]; byTok: Map<string, Indexed<T>[]> };
const indexCache = new WeakMap<readonly SmartItem[], Index<SmartItem>>();

function indexFor<T extends SmartItem>(items: readonly T[]): Index<T> {
  const c = indexCache.get(items);
  if (c) return c as unknown as Index<T>;
  const toksOf = (name: string) => {
    const toks: string[] = [];
    const money = new Set<number>();
    tokenize(name).forEach((t, i, all) => {
      if (MONEY.has(t.t) && all[i + 1]?.num !== undefined) money.add(toks.length);
      else if (!['/-', '/', '-', ',', ';', '+', '&', '@', '%', '₹', '='].includes(t.t))
        toks.push(t.num !== undefined ? String(t.num) : singular(t.t));
    });
    return { toks, money, alpha: toks.filter((x) => !/^\d/.test(x)).length };
  };
  const idx: Indexed<T>[] = [];
  for (const item of items) {
    idx.push({ item, ...toksOf(item.name) });
    for (const a of item.aliases ?? []) {
      const at = toksOf(a);
      if (at.alpha > 0) idx.push({ item, ...at, saved: a });
    }
  }
  const byTok = new Map<string, Indexed<T>[]>();
  for (const it of idx)
    for (const tk of new Set(it.toks)) byTok.set(tk, [...(byTok.get(tk) ?? []), it]);
  const fresh = { idx, byTok };
  indexCache.set(items, fresh as unknown as Index<SmartItem>);
  return fresh;
}

const aliasCache = new Map<string, Set<string>>();
function variants(w: string): Set<string> {
  const c = aliasCache.get(w);
  if (c) return c;
  const set = new Set([w, singular(w)]);
  for (const g of SMART_ALIASES)
    if (g.includes(w) || g.includes(singular(w))) for (const x of g) set.add(singular(x));
  aliasCache.set(w, set);
  return set;
}

function same(input: Tok, nameTok: string): boolean {
  if (input.num !== undefined) return /^\d/.test(nameTok) && Number(nameTok) === input.num;
  if (/^\d/.test(nameTok)) return input.t === 'half' && Number(nameTok) === 0.5;
  const u = SMART_UNITS[input.t];
  if (u !== undefined && u === SMART_UNITS[nameTok]) return true; // "kilo" = "kg" in a name
  return variants(input.t).has(nameTok);
}

type Match<T> = { end: number; items: T[]; saved?: string };

/** The longest item name (or contiguous part of one) starting at token i. */
function matchAt<T extends SmartItem>(toks: Tok[], i: number, index: Index<T>): Match<T> | null {
  const first = toks[i];
  if (!first) return null;
  const keys =
    first.num !== undefined
      ? [String(first.num)]
      : first.t === 'half'
        ? ['0.5']
        : [...variants(first.t)];
  const cand = new Set<Indexed<T>>();
  for (const k of keys) for (const it of index.byTok.get(k) ?? []) cand.add(it);
  let best: Array<{ it: Indexed<T>; k: number; end: number }> = [];
  let bestK = 0;
  for (const it of cand) {
    for (let a = 0; a < it.toks.length; a++) {
      let k = 0;
      let end = i;
      while (a + k < it.toks.length) {
        // "biscuits ₹5" is the name "Biscuits ₹5", not five rupees' worth; the sign may be left out
        const at = k > 0 && it.money.has(a + k) && MONEY.has(toks[end]?.t ?? '') ? end + 1 : end;
        if (at >= toks.length || !same(toks[at]!, it.toks[a + k]!)) break;
        k++;
        end = at + 1;
      }
      if (k === 0) continue;
      const span = it.toks.slice(a, a + k);
      const alphaInSpan = span.filter((x) => !/^\d/.test(x)).length;
      if (alphaInSpan === 0) continue;
      const dropped = [...it.toks.slice(0, a), ...it.toks.slice(a + k)];
      const droppedAlpha = dropped.filter((x) => !/^\d/.test(x)).length;
      const partialWord = alphaInSpan === 1 && droppedAlpha > 0;
      const full = dropped.length === 0;
      if (it.saved !== undefined && !full) continue; // a saved name counts only when said whole
      // a saved name scores like a full name: a tie with a real item's name (made or renamed
      // later, or a plural/synonym form) shows a pick list, never a silent wrong item
      const score = k + (full ? 0.5 : 0) - (partialWord ? 0.25 : 0);
      if (score > bestK) {
        bestK = score;
        best = [{ it, k, end }];
      } else if (score === bestK) best.push({ it, k, end });
    }
  }
  if (best.length === 0) return null;
  const found = [...new Set(best.map((b) => b.it.item))];
  const saved =
    found.length === 1 ? best.find((b) => b.it.saved !== undefined)?.it.saved : undefined;
  return {
    end: Math.max(...best.map((b) => b.end)),
    items: found,
    ...(saved !== undefined ? { saved } : {}),
  };
}

type Qty = {
  num?: number;
  unit?: string;
  amount?: number;
  rate?: number;
  rateUnit?: string;
  disc?: { kind: 'pct' | 'amt'; value: number };
  total?: number;
  /** a bare number after a full quantity: rate or line total? (token index) */
  ask?: { n: number; at: number; end: number };
  any: boolean;
};

function readQty(toks: Tok[], p: number): { q: Qty; end: number } {
  const q: Qty = { any: false };
  let i = p;
  const at = (j: number) => toks[j];
  const numAt = (j: number): { v: number; end: number } | null => {
    const t = at(j);
    if (!t) return null;
    const times = (v: number, end: number) => {
      const m = at(end)?.t;
      return m === 'sau'
        ? { v: v * 100, end: end + 1 }
        : m === 'hazar' || m === 'hazaar'
          ? { v: v * 1000, end: end + 1 }
          : { v, end };
    };
    // a plain number with no multiplier, so "sawa sau" is 1.25 × 100, never 100 + 0.25
    // "sawa 100" = 125, "saade 300" = 350, "saade 4" = 4.5; "sawa 150" is unclear, so not a number
    const withFrac = (base: { v: number; end: number }, f: number) => {
      if (base.v < 100) return times(base.v + f, base.end);
      const place = base.v % 1000 === 0 ? 1000 : base.v % 100 === 0 ? 100 : 0;
      return place === 0 ? null : { v: base.v + f * place, end: base.end };
    };
    const plain = (k: number): { v: number; end: number } | null => {
      const x = at(k);
      if (x?.num !== undefined) return { v: x.num, end: k + 1 };
      if (x && NUM_WORDS[x.t] !== undefined) return { v: NUM_WORDS[x.t]!, end: k + 1 };
      return null;
    };
    if (t.num !== undefined) return times(t.num, j + 1);
    if (NUM_WORDS[t.t] !== undefined) return times(NUM_WORDS[t.t]!, j + 1);
    if (t.t === 'sau') return times(100, j + 1);
    if (SAADE.has(t.t)) {
      const base = plain(j + 1); // "saade chaar kilo" = 4.5; "saade" alone is not a number
      return base === null ? null : withFrac(base, 0.5);
    }
    if (FIXED[t.t] !== undefined) return { v: FIXED[t.t]!, end: j + 1 };
    if (t.t === 'sawa' || t.t === 'paune') {
      const base = plain(j + 1) ?? { v: 1, end: j + 1 }; // "sawa kilo" = 1.25, "paune sau" = 75
      return withFrac(base, t.t === 'sawa' ? 0.25 : -0.25);
    }
    return null;
  };
  /** "kilo" / "per kg" / "/kg" right after a price: the rate's unit */
  const perUnit = (j: number): { unit: string; end: number } | null => {
    const u = SMART_UNITS[at(j)?.t ?? ''];
    if (u !== undefined) return LOOSE.has(u) ? { unit: u, end: j + 1 } : null; // not "₹5 packet" (the ₹5 pack)
    const v = SMART_UNITS[at(j + 1)?.t ?? ''];
    if (v !== undefined && (PER.has(at(j)?.t ?? '') || at(j)?.t === '/'))
      return { unit: v, end: j + 2 };
    return null;
  };
  /** after "4 kg 500": a whole price phrase follows ("59" at the end, "59 rupaye kilo", "₹59 kilo", "total 265",
   * "@59"), so the 500 is grams. Not "50 rs 2 maggi" / "150 total 2 maggi": there the 50/150 is the price. */
  const closes = (j: number) => at(j) === undefined || SEPARATORS.has(at(j)!.t);
  // "...59" then nothing, or "/kg" / "per kg" then nothing (a bare "59 kg" may be the next item's quantity)
  const ends = (j: number) =>
    closes(j) ||
    ((at(j)?.t === '/' || PER.has(at(j)?.t ?? '')) &&
      SMART_UNITS[at(j + 1)?.t ?? ''] !== undefined &&
      closes(j + 2));
  const priceFollows = (j: number): boolean => {
    const a = at(j);
    if (!a) return false;
    if (a.num !== undefined) {
      const b = at(j + 1)?.t;
      return (
        b === undefined ||
        MONEY.has(b) ||
        PER.has(b) ||
        WORTH.has(b) ||
        (TOTAL.has(b) && numAt(j + 2) === null)
      );
    }
    // not "₹"/"rs": "100 ₹ 2" may be ₹100 said after the number
    if (a.t === '@' || TOTAL.has(a.t)) {
      const n = numAt(j + 1);
      return n !== null && ends(n.end);
    }
    return false;
  };
  const priced = () => q.amount !== undefined || q.total !== undefined || q.rate !== undefined;
  for (;;) {
    const t = at(i);
    if (!t) break;
    if (MONEY.has(t.t) || TOTAL.has(t.t)) {
      // "₹59", "rs 59 kilo", "total 59", "kul 59"
      const n = numAt(i + 1);
      if (n === null || priced()) break;
      const per = TOTAL.has(t.t) ? null : perUnit(n.end);
      if (per) {
        q.rate = n.v;
        q.rateUnit = per.unit;
        i = per.end;
      } else {
        if (q.num !== undefined || TOTAL.has(t.t))
          q.total = n.v; // rupees WITH a quantity = that line's total ("total N" always is)
        else q.amount = n.v; // rupees alone = that much worth
        i = n.end;
      }
      q.any = true;
      continue;
    }
    if (t.t === '@') {
      const n = numAt(i + 1);
      if (n === null) break;
      q.rate = n.v;
      i = n.end;
      if (at(i)?.t === '/' && SMART_UNITS[at(i + 1)?.t ?? ''] !== undefined) {
        q.rateUnit = SMART_UNITS[at(i + 1)!.t];
        i += 2;
      }
      q.any = true;
      continue;
    }
    if (t.t === '-' || t.t === 'less') {
      if (q.disc) break; // one discount per item (a second one is refused, never lost)
      const n = numAt(i + 1);
      if (n === null) break;
      i = n.end;
      if (at(i)?.t === '%') {
        q.disc = { kind: 'pct', value: n.v };
        i++;
      } else q.disc = { kind: 'amt', value: n.v };
      q.any = true;
      continue;
    }
    const n = numAt(i);
    if (n !== null) {
      const nx = at(n.end);
      const worth = !!nx && WORTH.has(nx.t) && SMART_UNITS[at(n.end + 1)?.t ?? ''] === undefined;
      // "59 rupaye kilo", "59 per kg", "59 ka kilo": a rate
      const per =
        nx && (MONEY.has(nx.t) || PER.has(nx.t)) // not "5 ka packet": that is the ₹5 pack
          ? PER.has(nx.t)
            ? perUnit(n.end)
            : perUnit(n.end + 1)
          : null;
      if (per && !priced()) {
        q.rate = n.v;
        q.rateUnit = per.unit;
        q.any = true;
        i = per.end;
        continue;
      }
      // "265 total" (not "3 total 157": there 3 is the quantity and "total 157" the price)
      const totalAfter = !!nx && TOTAL.has(nx.t) && numAt(n.end + 1) === null;
      if (nx && (MONEY.has(nx.t) || nx.t === '/-' || worth || totalAfter)) {
        if (priced()) break;
        if (q.num !== undefined) q.total = n.v;
        else if (TOTAL.has(nx.t))
          break; // "59 total" with no quantity: not a worth amount
        else q.amount = n.v;
        q.any = true;
        i = n.end + 1;
        continue;
      }
      if (nx?.t === '/' && SMART_UNITS[at(n.end + 1)?.t ?? ''] !== undefined) {
        q.rate = n.v;
        q.rateUnit = SMART_UNITS[at(n.end + 1)!.t];
        q.any = true;
        i = n.end + 2;
        continue;
      }
      if (
        q.num !== undefined &&
        q.unit !== undefined &&
        !priced() &&
        !q.ask &&
        nx === undefined // "sugar 2 kg 20, good day": the 20 stays good day's
      ) {
        // "cheeni 4 kg 500 59": ₹59 a kg, or ₹59 for the line? ask
        q.ask = { n: n.v, at: i, end: n.end };
        q.any = true;
        i = n.end;
        continue;
      }
      if (q.num !== undefined || q.amount !== undefined) break; // a second quantity belongs to the next item
      q.num = n.v;
      const frac = at(n.end); // "1 1/2 kg" = 1.5
      if (frac?.num !== undefined && frac.num > 0 && frac.num < 1 && Number.isInteger(n.v)) {
        q.num = n.v + frac.num;
        i = n.end + 1;
      } else i = n.end;
      q.any = true;
      const u = SMART_UNITS[at(i)?.t ?? ''];
      if (u !== undefined) {
        q.unit = u;
        i++;
        // "4 kg 500", "4kg500gm", "1 litre 250 ml": the small part joins the big one
        const small = GRAM_OF[u];
        const m = small ? numAt(i) : null;
        if (small && m && Number.isInteger(m.v) && m.v > 0 && m.v < 1000) {
          const after = at(m.end);
          const su = SMART_UNITS[after?.t ?? ''];
          if (su === small) {
            q.num += m.v / 1000;
            i = m.end + 1;
          } else if (
            m.v >= 50 &&
            m.v % 50 === 0 &&
            (after === undefined || SEPARATORS.has(after.t) || priceFollows(m.end))
          ) {
            // a bare "500" only at the end of an item: "2 kg 5 maggi" stays 5 maggi
            q.num += m.v / 1000;
            i = m.end;
          }
        }
      }
      continue;
    }
    const u = SMART_UNITS[t.t];
    if (u !== undefined && q.unit === undefined && q.num === undefined) {
      q.num = 1;
      q.unit = u;
      q.any = true;
      i++;
      continue;
    }
    break;
  }
  return { q, end: i };
}

/** pre: the quantity was said before the name ("200 g atta 1kg"), never joined to a pack size. */
type Seg<T> = {
  item: T | null;
  choices: T[];
  name: string;
  from: number;
  to: number;
  q: Qty;
  pre?: boolean;
  /** where that earlier quantity started */
  preFrom?: number;
  saved?: string;
};

const merge = (a: Qty, b: Qty): Qty => ({
  ...a,
  ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)),
  any: a.any || b.any,
});

/** A float from the reader as a decimal string with at most 6 places, or null when it is not exact enough. */
function decimal(v: number): string | null {
  if (!Number.isFinite(v)) return null;
  const r = Math.round(v * 1e6) / 1e6;
  if (Math.abs(r - v) > 1e-9) return null; // 1/3 kg: refuse rather than round silently
  return String(r);
}
function toPaise(v: number): number | null {
  try {
    // floor to whole paise: "44.995rs" never becomes more than typed
    return parseRupeesToPaise(String(Math.floor(Math.round(v * 1e6) / 1e4) / 100));
  } catch {
    return null;
  }
}

const joinRaw = (ts: Tok[]) => ts.map((x) => x.raw).join(' ');

export function parseSmartEntry<T extends SmartItem>(
  text: string,
  items: readonly T[],
): SmartResult<T> {
  if (text.trim().toLowerCase() === 'undo') return { kind: 'undo' };
  const toks = tokenize(text);
  if (toks.length === 0) return { kind: 'empty' };
  const index = indexFor(items);
  const idx = index.idx;
  const segs: Seg<T>[] = [];
  let pending: Qty | null = null;
  let pendingFrom = 0;
  let p = 0;
  while (p < toks.length) {
    const t = toks[p]!;
    if (SEPARATORS.has(t.t)) {
      p++;
      continue;
    }
    const m =
      t.num === undefined || (toks[p + 1] !== undefined && toks[p + 1]!.num === undefined)
        ? matchAt(toks, p, index)
        : null;
    const startsQty = readQty(toks, p);
    if (startsQty.end > p && (m === null || startsQty.end >= m.end)) {
      const cur = segs[segs.length - 1];
      const clash = (x: Qty | null | undefined) =>
        !!x &&
        ((x.disc && startsQty.q.disc) ||
          ((x.rate !== undefined || x.total !== undefined || x.ask !== undefined) &&
            (startsQty.q.rate !== undefined || startsQty.q.total !== undefined)));
      if (clash(pending) || (pending === null && clash(cur?.q)))
        return { kind: 'error', message: 'Two discounts (or two prices) for one item: keep one.' };
      if (pending === null && cur && !cur.q.any) cur.q = merge(cur.q, startsQty.q);
      else if (
        pending === null &&
        cur &&
        cur.q.any &&
        startsQty.q.num === undefined &&
        startsQty.q.amount === undefined
      )
        cur.q = merge(cur.q, startsQty.q); // @rate / -disc after a quantity
      else {
        if (
          pending !== null &&
          (pending.num !== undefined || pending.amount !== undefined) &&
          (startsQty.q.num !== undefined || startsQty.q.amount !== undefined)
        ) {
          return { kind: 'error', message: 'Two quantities for one item: keep one.' };
        }
        if (pending === null) pendingFrom = p;
        pending = pending === null ? startsQty.q : merge(pending, startsQty.q);
      }
      p = startsQty.end;
      continue;
    }
    if (pending && (pending.rate !== undefined || pending.total !== undefined || pending.ask)) {
      // "dal 1 kg 150 total 2 maggi": never move a price onto the next item
      return {
        kind: 'error',
        message: 'Say the price after the item, e.g. "cheeni 4 kg total 265".',
      };
    }
    if (m !== null) {
      // "44/-" inside a name: the "/-" after the name's number is part of the name, not rupees
      const end = toks[m.end]?.t === '/-' && toks[m.end - 1]?.num !== undefined ? m.end + 1 : m.end;
      segs.push({
        item: m.items.length === 1 ? m.items[0]! : null,
        choices: m.items,
        name: '',
        from: p,
        to: end,
        q: pending ?? { any: false },
        pre: pending !== null,
        preFrom: pending !== null ? pendingFrom : p,
        ...(m.saved !== undefined ? { saved: m.saved } : {}),
      });
      pending = null;
      p = end;
      continue;
    }
    const from = p;
    while (p < toks.length) {
      const w = toks[p]!;
      if (
        SEPARATORS.has(w.t) ||
        w.num !== undefined ||
        readQty(toks, p).end > p ||
        matchAt(toks, p, index) !== null ||
        !/^[\p{L}\p{M}]/u.test(w.t)
      )
        break;
      p++;
    }
    if (p === from) return { kind: 'error', message: `Could not read "${t.raw}".` };
    segs.push({
      item: null,
      choices: [],
      name: joinRaw(toks.slice(from, p)),
      from,
      to: p,
      q: pending ?? { any: false },
    });
    pending = null;
  }
  if (pending !== null) {
    const last = segs[segs.length - 1];
    if (!last)
      return { kind: 'error', message: 'Which item is that quantity for? Type the item name too.' };
    if (last.q.num !== undefined || last.q.amount !== undefined)
      return {
        kind: 'error',
        message: 'Two quantities (or a quantity and rupees) for one item: keep one.',
      };
    last.q = merge(last.q, pending);
  }
  if (segs.length === 0) return { kind: 'error', message: 'Type an item name.' };

  // "lays 10" with both "Lays" and "Lays 10": the 10 may be the name or the quantity, so ask
  for (const s of segs) {
    const it = idx.find((x) => x.item === s.item);
    const last = toks[s.to - 1];
    if (
      !it ||
      s.q.num !== undefined ||
      s.q.amount !== undefined ||
      last?.num === undefined ||
      s.to - s.from < 2
    )
      continue;
    const shorter = idx.find(
      (x) =>
        x !== it &&
        x.saved === undefined &&
        x.toks.length === s.to - s.from - 1 &&
        x.toks.every((tk, j) => same(toks[s.from + j]!, tk)),
    );
    if (shorter) {
      return {
        kind: 'choose',
        why: `"${joinRaw(toks.slice(s.from, s.to))}": the item, or ${last.num} of ${shorter.item.name}?`,
        options: [
          { label: `1 × ${it.item.name}`, text: `${it.item.name} 1` },
          { label: `${last.num} × ${shorter.item.name}`, text: `${last.num} ${shorter.item.name}` },
        ],
      };
    }
  }
  // "biscuits 5 pkt" of "Biscuits ₹5": the 5 was read as the name, which leaves one packet. Five were probably meant: ask.
  // Without a unit ("biscuits 5") only where the number is a price; "kurkure 12" stays one Kurkure 12.
  for (const s of segs) {
    const n = toks[s.to - 1]?.num;
    if (s.item === null || s.pre || n === undefined || n === 1 || s.to - s.from < 2) continue;
    if (MONEY.has(toks[s.to - 2]!.t)) continue; // "biscuits ₹5": the sign says it is the name
    const u = SMART_UNITS[toks[s.to]?.t ?? ''];
    const priced =
      s.item.is_group === true ||
      idx.some((x) => x.item === s.item && x.saved === undefined && x.money.has(x.toks.length - 1));
    const bare = s.q.num === undefined && s.q.amount === undefined;
    if (!(u !== undefined && !LOOSE.has(u)) && !(priced && bare)) continue;
    const name = s.item.name;
    const before = joinRaw(toks.slice(0, s.from));
    const after = joinRaw(toks.slice(s.to));
    const said = u !== undefined ? ` ${toks[s.to]!.raw}` : '';
    return {
      kind: 'choose',
      why: `"${joinRaw(toks.slice(s.from, s.to + (u !== undefined ? 1 : 0)))}": how many?`,
      options: [n, 1].map((x) => ({
        label: `${x}${said} × ${name}`,
        text: [before, `${name} ${x}`, after].filter((t) => t !== '').join(' '),
      })),
    };
  }
  // "atta 1kg": the packs named "... Atta 1kg", and the loose item when one is sold too (never a silent pick).
  // "mustard oil 1 litre 250 ml": a pack cannot be sold as 250 ml, so the loose item gets 1.25 l.
  for (const s of segs) {
    if (s.choices.length === 0 || s.q.amount !== undefined) continue;
    const span = toks.slice(s.from, s.to);
    const firstNum = span.findIndex((x) => x.num !== undefined);
    if (firstNum < 1) continue;
    const rest = span.slice(firstNum);
    if (!rest.every((x) => x.num !== undefined || SMART_UNITS[x.t] !== undefined)) continue;
    const head = span.slice(0, firstNum);
    const loose = idx.find(
      (x) =>
        x.saved === undefined &&
        !s.choices.includes(x.item) &&
        x.toks.length === head.length &&
        x.toks.every((tk, j) => same(head[j]!, tk)),
    );
    const sizeNum = rest[0]!.num!;
    const sizeUnit = rest.length === 2 ? SMART_UNITS[rest[1]!.t] : undefined;
    const before = joinRaw(toks.slice(0, s.from));
    const after = joinRaw(toks.slice(s.to));
    // the chosen line goes FIRST, earlier items after a comma: a quantity read after "rice" would join rice
    const opt = (label: string, text: string) => ({
      label,
      text: [`${text}${after ? ' ' + after : ''}`, before].filter((x) => x !== '').join(', '),
    });
    // owner rule (18 Dec 2026): when unsure, list every item named like it and let the owner pick
    const related = idx
      .filter((x) => x.saved === undefined && head.every((h) => x.toks.some((tk) => same(h, tk))))
      .sort((a, b) => (b.item.uses ?? 0) - (a.item.uses ?? 0))
      .map((x) => x.item);
    if (s.q.num !== undefined) {
      const small = sizeUnit && rest.length === 2 ? GRAM_OF[sizeUnit] : undefined;
      if (s.pre) {
        if (small && s.q.unit !== undefined && ['kg', 'g', 'l', 'ml'].includes(s.q.unit)) {
          const said = `${s.q.num} ${s.q.unit}`;
          // the pick list only when this is the whole entry: never rebuild other items around it
          if (
            segs.length !== 1 ||
            s.q.disc ||
            s.q.rate !== undefined ||
            s.to !== toks.length ||
            (s.preFrom ?? 0) !== 0
          )
            return {
              kind: 'error',
              message: `Say "${joinRaw(toks.slice(s.preFrom ?? s.from, s.to))}" on its own line to pick the item.`,
            };
          const pick = (text: string) => text;
          return {
            kind: 'choose',
            why: `"${joinRaw(toks.slice(s.preFrom ?? s.from, s.to))}": pick the item`,
            options: related
              .slice(0, 8)
              .map((c) =>
                GRAM_OF[c.unit] !== undefined || c.unit === 'g' || c.unit === 'ml'
                  ? { label: `${c.name} ${said}`, text: pick(`${c.name} ${said}`) }
                  : { label: c.name, text: pick(c.name) },
              ),
          };
        }
        continue;
      }
      if (!small) continue;
      if (!loose && s.q.unit === small) {
        // no loose item: "mustard oil 1 litre 250 ml" may be a 1 L bottle + a 250 ml bottle; list them
        let from = s.to;
        while (from < toks.length && SEPARATORS.has(toks[from]!.t)) from++;
        const said = readQty(toks, from);
        // the pick list only when this is the whole entry: never rebuild other items around it
        if (segs.length !== 1 || s.q.disc || s.q.rate !== undefined || said.end !== toks.length)
          return {
            kind: 'error',
            message: `Say "${joinRaw(toks.slice(s.from, said.end))}" on its own line to pick the bottle(s).`,
          };
        const pick = (label: string, text: string) => ({ label, text });
        const smallPacks = related.filter((x) => {
          const it = idx.find((y) => y.item === x)!;
          return (
            it.toks.some((tk) => Number(tk) === s.q.num) &&
            it.toks.some((tk) => SMART_UNITS[tk] === small)
          );
        });
        return {
          kind: 'choose',
          why: `"${joinRaw(toks.slice(s.from, said.end))}": pick the item(s)`,
          options: [
            ...s.choices.flatMap((p) =>
              smallPacks.map((q) => pick(`${p.name} + ${q.name}`, `${p.name}, ${q.name}`)),
            ),
            ...related.map((c) => pick(c.name, c.name)),
          ].slice(0, 8),
        };
      }
      if (loose && s.q.unit === small) {
        // "mustard oil 1 litre 250 ml": a pack is never sold as 250 ml
        s.item = loose.item;
        s.choices = [loose.item];
        s.q = { ...s.q, num: sizeNum + s.q.num / 1000, unit: sizeUnit };
      } else if (s.q.unit === undefined && s.q.num >= 50) {
        // "atta 1 kilo 500": 500 packs, or 1.5 kg loose? ask
        const n = s.q.num;
        const said = readQty(toks, s.to);
        const tail = joinRaw(toks.slice(said.end));
        const only = said.q.num === n && !said.q.disc && said.q.rate === undefined;
        if (!only)
          return {
            kind: 'error',
            message: `Say ${n} as packs or in ${sizeUnit}, on its own line.`,
          };
        const opt2 = (label: string, text: string) => ({
          label,
          text: [`${text}${tail ? ' ' + tail : ''}`, before].filter((x) => x !== '').join(', '),
        });
        const big = sizeNum + n / 1000;
        return {
          kind: 'choose',
          why: `"${joinRaw(toks.slice(s.from, said.end))}": ${n} packs, or ${big} ${sizeUnit}?`,
          options: [
            ...s.choices
              .slice(0, 8)
              .map((c) => opt2(`${n} × ${c.name}`, `${c.name} ${n} ${c.unit}`)),
            ...(loose
              ? [
                  opt2(
                    `${loose.item.name} (loose) ${big} ${sizeUnit}`,
                    `${big} ${sizeUnit} ${loose.item.name}`,
                  ),
                ]
              : []),
          ],
        };
      }
      continue;
    }
    if (!loose && s.choices.length === 1) continue;
    const size = `${sizeNum}${sizeUnit ? ' ' + sizeUnit : ''}`;
    return {
      kind: 'choose',
      why: `Which "${joinRaw(span)}"?`,
      options: [
        ...s.choices.slice(0, 8).map((c) => opt(c.name, c.name)),
        // quantity first, so reading the chosen text again finds the loose item, not the packs
        ...(loose ? [opt(`${loose.item.name} (loose) ${size}`, `${size} ${loose.item.name}`)] : []),
      ],
    };
  }
  // a later part that only names some of an item's words ("rice 2 bran oil"): ask
  for (let j = 1; j < segs.length; j++) {
    const s = segs[j]!;
    const it = idx.find((x) => x.item === s.item);
    if (!it || s.saved !== undefined) continue; // said by its saved name: whole by definition
    const typedAlpha = toks
      .slice(s.from, s.to)
      .filter((x) => x.num === undefined && x.t !== '/-' && !MONEY.has(x.t)).length;
    if (typedAlpha < it.alpha) {
      const before = joinRaw(toks.slice(0, s.from));
      const rest = joinRaw(toks.slice(s.to));
      return {
        kind: 'choose',
        why: `Is "${joinRaw(toks.slice(s.from, s.to))}" ${it.item.name}? Type the full name to add it.`,
        options: [
          { label: it.item.name, text: `${before}, ${it.item.name}${rest ? ' ' + rest : ''}` },
        ],
      };
    }
  }
  // choices before anything else: never guess between items
  for (const s of segs) {
    const it = idx.find((x) => x.item === s.item);
    const typed = toks
      .slice(s.from, s.to)
      .filter((x) => x.num === undefined && !MONEY.has(x.t)).length;
    const partial =
      s.saved === undefined &&
      s.item !== null &&
      s.choices.length === 1 &&
      !!it &&
      typed === 1 &&
      it.alpha > 1;
    if (s.choices.length > 1 || partial) {
      const before = joinRaw(toks.slice(0, s.from));
      const after = joinRaw(toks.slice(s.to));
      return {
        kind: 'choose',
        why: `Which "${joinRaw(toks.slice(s.from, s.to))}"?`,
        options: s.choices.slice(0, 8).map((c) => ({
          label: c.name,
          text: [before, c.name, after].filter((x) => x !== '').join(' '),
        })),
      };
    }
  }
  const unknown = segs.find((s) => s.item === null);
  if (unknown && segs.length > 1)
    return {
      kind: 'error',
      message: `"${unknown.name}" is not in your items: add it on its own line.`,
    };
  if (unknown) {
    const near = suggestSmartItems(unknown.name, items).slice(0, 4);
    if (near.length > 0 && unknown.name.length >= 3) {
      const after = joinRaw(toks.slice(unknown.to));
      return {
        kind: 'choose',
        why: `"${unknown.name}" is not in your items. Did you mean:`,
        options: near.map((c) => ({
          label: c.name,
          text: [c.name, after].filter((x) => x !== '').join(' '),
          learn: { name: unknown.name, itemId: c.id },
        })),
      };
    }
    return { kind: 'unknown', name: unknown.name, suggestions: near };
  }

  const lines: SmartEntry<T>[] = [];
  for (const s of segs) {
    const it = s.item!;
    const q = s.q;
    if (q.disc && q.num === undefined && q.amount === undefined)
      return { kind: 'error', message: `Type a quantity for ${it.name}.` };
    if ((q.total !== undefined || q.rate !== undefined) && q.num === undefined)
      return { kind: 'error', message: `${it.name}: say how much, then the price.` };
    const e: SmartEntry<T> = { item: it, ...(s.saved !== undefined ? { savedName: s.saved } : {}) };
    if (q.amount !== undefined) {
      const paise = toPaise(q.amount);
      if (paise === null || !(paise > 0))
        return { kind: 'error', message: 'Rupees must be more than 0.' };
      e.amountPaise = paise;
    } else {
      const num = q.num ?? 1;
      if (!(num > 0)) return { kind: 'error', message: 'Quantity must be more than 0.' };
      const qty = decimal(num);
      if (qty === null)
        return { kind: 'error', message: `${it.name}: type the quantity as a decimal, e.g. 0.25.` };
      // "sugar 250": 250 g or 250 kg? ask, never guess
      if (
        q.unit === undefined &&
        q.num !== undefined &&
        q.num >= 50 &&
        (it.unit === 'kg' || it.unit === 'l')
      ) {
        const small = it.unit === 'kg' ? 'g' : 'ml';
        const rest = (u: string) => `${joinRaw(toks.slice(0, s.to))} ${q.num}${u}`;
        return {
          kind: 'choose',
          why: `${q.num} ${small} or ${q.num} ${it.unit}?`,
          options: [
            { label: `${q.num} ${small}`, text: rest(small) },
            { label: `${q.num} ${it.unit}`, text: rest(it.unit) },
          ],
        };
      }
      e.qty = qty;
      if (q.unit !== undefined) e.unit = q.unit;
    }
    if (q.ask) {
      // "cheeni 4 kg 500 59": never guess between a rate and a line total
      const said = e.unit ?? it.unit;
      const u = said === 'g' ? 'kg' : said === 'ml' ? 'l' : said; // "500 g 30": ₹30 a kg, never ₹30 a gram
      const head = joinRaw(toks.slice(0, q.ask.at));
      const tail = joinRaw(toks.slice(q.ask.end));
      const opt = (label: string, said: string) => ({
        label,
        text: [head, said, tail].filter((x) => x !== '').join(' '),
      });
      return {
        kind: 'choose',
        why: `₹${q.ask.n}: per ${u}, or the total for ${it.name}?`,
        options: [
          opt(`₹${q.ask.n} per ${u}`, `@${q.ask.n}/${u}`),
          opt(`₹${q.ask.n} total`, `total ${q.ask.n}`),
        ],
      };
    }
    if (q.total !== undefined) {
      const tp = toPaise(q.total);
      if (tp === null || !(tp > 0))
        return { kind: 'error', message: 'Rupees must be more than 0.' };
      if (q.disc || q.rate !== undefined)
        return { kind: 'error', message: `${it.name}: a total with a rate or discount: keep one.` };
      e.totalPaise = tp;
    }
    if (q.rate !== undefined) {
      const rp = toPaise(q.rate);
      if (rp === null || !(rp > 0)) return { kind: 'error', message: 'Rate must be more than 0.' };
      e.ratePaise = rp;
      if (q.rateUnit !== undefined) e.rateUnit = q.rateUnit;
    }
    if (q.disc) {
      if (q.disc.kind === 'pct') {
        const v = decimal(q.disc.value);
        if (v === null || !(q.disc.value > 0) || q.disc.value >= 100)
          return { kind: 'error', message: 'Discount % must be between 0 and 100.' };
        e.disc = { kind: 'pct', value: v };
      } else {
        const dp = toPaise(q.disc.value);
        if (dp === null || !(dp > 0))
          return { kind: 'error', message: 'Discount must be more than 0.' };
        e.disc = { kind: 'amt', paise: dp };
      }
    }
    lines.push(e);
  }
  return { kind: 'lines', lines };
}

/** Up to 5 items for what is being typed: start of name, start of a word, an alias, a typo; most used first. */
export function suggestSmartItems<T extends SmartItem>(q: string, items: readonly T[]): T[] {
  const s = q.trim().toLowerCase();
  if (s === '') return [];
  const aliasWords = new Set<string>();
  if (s.length >= 2)
    for (const g of SMART_ALIASES)
      if (g.some((v) => v.startsWith(s))) for (const v of g) aliasWords.add(v);
  const sk = s.length >= 3 ? skeleton(s) : '';
  const scored: Array<{ it: T; score: number }> = [];
  for (const it of items) {
    const name = it.name.toLowerCase();
    const words = name.split(/[^\p{L}\p{N}]+/u).filter((w) => w !== '');
    let score = -1;
    if (name.startsWith(s)) score = 0;
    else if (words.some((w) => w.startsWith(s))) score = 1;
    else if (words.some((w) => aliasWords.has(w) || aliasWords.has(singular(w)))) score = 2;
    else if (sk.length >= 2 && words.some((w) => skeleton(w).startsWith(sk))) score = 3;
    if (score >= 0) scored.push({ it, score });
  }
  return scored
    .sort(
      (a, b) =>
        a.score - b.score ||
        (b.it.uses ?? 0) - (a.it.uses ?? 0) ||
        a.it.name.localeCompare(b.it.name),
    )
    .slice(0, 5)
    .map((x) => x.it);
}
