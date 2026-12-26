// Quick Bill (4 Dec 2026): pure helpers. Quick Bill only BUILDS a cart (a held cart tagged 'quick'); the POS
// checkout posts it. Prices come from `pickPrice` (the POS function) and totals from the POS arithmetic.
import {
  billRoundOff,
  canonicalQuantity,
  normalizeUnitWord,
  qtyForAmount,
  quantityTimesPaise,
  SMART_UNITS,
  type QuickParse,
  type SmartEntry,
} from '@dsb-pro/core';
import type { HeldCartLine } from '@dsb-pro/sync';
import { pickPrice } from './posPicker';

export type QbItem = {
  id: string;
  name: string;
  unit1: string;
  unit2: string | null;
  unit3: string | null;
  conv1?: number | null;
  conv2?: number | null;
  tax_rate_bp?: number | null;
};
export type QbPrice = {
  kind: string;
  unit_level: number;
  shop_id: string | null;
  price_paise: number;
  /** The price of another carton size than the item's own (0109). */
  pack?: number;
};
export type Level = 1 | 2 | 3;
export type Kind = 'retail' | 'wholesale';

export const QUICK_SLOTS = [1, 2, 3] as const;
export type Slot = (typeof QUICK_SLOTS)[number];
export const slotLabel = (slot: Slot) => `Quick ${slot}`;

const levels = (item: QbItem): Array<{ level: Level; name: string }> =>
  (
    [
      [1, item.unit1],
      [2, item.unit2],
      [3, item.unit3],
    ] as Array<[Level, string | null]>
  )
    .filter((x): x is [Level, string] => !!x[1])
    .map(([level, name]) => ({ level, name }));

// Exact conversions between typed and stored units (only same family; never a rounded quantity).
const FACTOR: Record<string, { family: string; base: bigint }> = {
  kg: { family: 'mass', base: 1000n },
  g: { family: 'mass', base: 1n },
  l: { family: 'vol', base: 1000n },
  ml: { family: 'vol', base: 1n },
  dz: { family: 'count', base: 12n },
  pc: { family: 'count', base: 1n },
};
/** qty in `from` units expressed in `to` units, exactly (≤ 6 decimals), else null. */
export function convertQty(qty: string, from: string, to: string): string | null {
  const a = FACTOR[from];
  const b = FACTOR[to];
  if (!a || !b || a.family !== b.family) return null;
  let micros: bigint;
  try {
    const c = canonicalQuantity(qty);
    const [w = '0', f = ''] = c.split('.');
    micros = BigInt(w) * 1_000_000n + BigInt(f.padEnd(6, '0') || '0');
  } catch {
    return null;
  }
  const num = micros * a.base;
  if (num % b.base !== 0n) return null;
  const v = num / b.base;
  const whole = v / 1_000_000n;
  const frac = (v % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/** One word for a unit however it is typed or stored: "Carton", "ctn" and "peti" are the same. */
const unitKey = (word: string): string => {
  const w = word.trim().toLowerCase();
  return SMART_UNITS[w] ?? normalizeUnitWord(w) ?? w;
};
/** Unit level + quantity for a typed unit word on this item; null when the item has no such unit. */
export function levelForWord(
  item: QbItem,
  word: string | null,
  qty: string,
): { level: Level; qty: string } | null {
  const ls = levels(item);
  if (!word) return null;
  const want = unitKey(word);
  for (const l of ls) if (unitKey(l.name) === want) return { level: l.level, qty };
  // A shop says case for a carton and carton for a case; only when the item has no unit of the word itself.
  if (want === 'ctn' || want === 'case')
    for (const l of ls)
      if (unitKey(l.name) === (want === 'ctn' ? 'case' : 'ctn')) return { level: l.level, qty };
  for (const l of ls) {
    const c = convertQty(qty, want, unitKey(l.name));
    if (c && Number(c) > 0) return { level: l.level, qty: c };
  }
  return null;
}

export type QbResolved =
  { ok: true; line: HeldCartLine; note?: string } | { ok: false; reason: string; item?: QbItem };

/** `pack`: the carton size billed for the big unit, when it is not the item's own (0109). */
type SizeCtx = { shopId: string; kind: Kind; pack?: number };
const listPrice = (prices: readonly QbPrice[], ctx: SizeCtx, level: Level) =>
  pickPrice(prices, ctx.shopId, ctx.kind, level, level === 1 ? ctx.pack : undefined);
const noPrice = (item: QbItem, ctx: SizeCtx, level: Level) =>
  `${item.name}${level === 1 && ctx.pack ? ` (${item.unit1} of ${ctx.pack})` : ''} has no ${ctx.kind} price.`;
/**
 * Turns a parsed quick entry into a cart line. Catalog items only (typed prices are a separate, owner/manager
 * action). `defaultLevel` is the plain-add unit (POS: largest unit).
 */
export function resolveQuick(
  parsed: QuickParse<QbItem>,
  prices: readonly QbPrice[],
  ctx: SizeCtx & {
    defaultLevel: (item: QbItem) => Level;
    /** the caller sets a typed price: a list price is not required */
    typed?: boolean;
  },
): QbResolved {
  const item = parsed.item;
  if (!item) return { ok: false, reason: `"${parsed.name}" is not in your item list.` };
  const size = (level: Level) => (level === 1 && ctx.pack ? { pack: ctx.pack } : {});
  if (parsed.kind === 'amount') {
    const level = ctx.defaultLevel(item);
    const price = listPrice(prices, ctx, level);
    if (!price) return { ok: false, reason: noPrice(item, ctx, level), item };
    const unit = levels(item).find((l) => l.level === level)?.name ?? item.unit1;
    const r = qtyForAmount(parsed.amountPaise, price.price_paise, unit);
    if (!r)
      return {
        ok: false,
        reason: `₹${(parsed.amountPaise / 100).toFixed(2)} is less than one ${unit} of ${item.name}.`,
        item,
      };
    return {
      ok: true,
      line: {
        itemId: item.id,
        unitLevel: level,
        qty: r.qty,
        priceKind: ctx.kind,
        discountPaise: 0,
        ...size(level),
      },
      note: `≈ ₹${(parsed.amountPaise / 100).toFixed(2)} → ${r.qty} ${unit} = ₹${(r.linePaise / 100).toFixed(2)}`,
    };
  }
  let qty: string;
  try {
    qty = canonicalQuantity(parsed.qty);
  } catch {
    return { ok: false, reason: 'Quantity is not a number.', item };
  }
  if (!(Number(qty) > 0)) return { ok: false, reason: 'Quantity must be above zero.', item };
  let level = ctx.defaultLevel(item);
  if (parsed.unitWord) {
    const m = levelForWord(item, parsed.unitWord, qty);
    if (!m) return { ok: false, reason: `${item.name} is not sold in ${parsed.unitWord}.`, item };
    level = m.level;
    qty = m.qty;
  }
  if (!ctx.typed && !listPrice(prices, ctx, level))
    return { ok: false, reason: noPrice(item, ctx, level), item };
  return {
    ok: true,
    line: {
      itemId: item.id,
      unitLevel: level,
      qty,
      priceKind: ctx.kind,
      discountPaise: 0,
      ...size(level),
    },
  };
}

/**
 * Smart entry bar (Q13): one parsed entry -> a cart line, with DSB's money rules. "₹X of" rounds the quantity DOWN
 * (resolveQuick/qtyForAmount); a discount becomes the line discount (a % is taken off the line, rounded down to paise).
 * Price rule (18 Dec 2026, owner/manager only = `allowTyped`): "59 rupaye kilo" / "@59" is a typed unit price; "total
 * 265" makes the line come to exactly ₹265 (unit price rounded UP to paise, the few paise over taken off as the line
 * discount). The POS posts it as price_source 'manual' with the list price; the server audits it and flags below cost.
 */
const MAX_QTY = 100_000;
const MAX_AMOUNT_PAISE = 1_000_000_00; // ₹10,00,000 per line
const COUNTED = new Set(['pc', 'pkt', 'box', 'bag', 'case', 'ctn', 'bdl', 'tray', 'strip', 'roll']);
export function resolveSmart(
  e: SmartEntry<QbItem & { unit: string }>,
  prices: readonly QbPrice[],
  ctx: SizeCtx & {
    defaultLevel: (item: QbItem) => Level;
    /** owner/manager: spoken/typed prices allowed */
    allowTyped?: boolean;
  },
): QbResolved {
  const item = e.item;
  const typed = e.ratePaise !== undefined || e.totalPaise !== undefined;
  if (typed) {
    if (!ctx.allowTyped)
      return {
        ok: false,
        reason: `${item.name}: only the owner or a manager can type a price.`,
        item,
      };
    if (e.amountPaise !== undefined)
      return { ok: false, reason: `${item.name}: rupees and a price together: keep one.`, item };
    if (e.disc)
      return { ok: false, reason: `${item.name}: a typed price and a discount: keep one.`, item };
  }
  const parsed: QuickParse<QbItem> =
    e.amountPaise !== undefined
      ? { kind: 'amount', name: item.name, amountPaise: e.amountPaise, item }
      : { kind: 'qty', name: item.name, qty: e.qty ?? '1', unitWord: e.unit ?? null, item };
  if (e.amountPaise !== undefined && e.amountPaise > MAX_AMOUNT_PAISE)
    return { ok: false, reason: `${item.name}: that amount is too large for one line.`, item };
  if (e.qty !== undefined && Number(e.qty) > MAX_QTY)
    return { ok: false, reason: `${item.name}: that quantity is too large for one line.`, item };
  const r0 = resolveQuick(parsed, prices, { ...ctx, typed });
  if (!r0.ok) return r0;
  // counted units are whole pieces ("egg 0.5" / "lux soap 1 1/2" refused)
  const lvlName = levels(item).find((l) => l.level === r0.line.unitLevel)?.name ?? item.unit1;
  const cu = unitKey(lvlName);
  if (COUNTED.has(cu) && !/^\d+$/.test(String(r0.line.qty)))
    return {
      ok: false,
      reason: `${item.name} is sold in whole ${lvlName}: type a whole number.`,
      item,
    };
  if (typed) return typedLine(e, r0.line, lvlName, prices, ctx);
  const r = r0;
  if (!e.disc) return r;
  if (e.amountPaise !== undefined)
    return { ok: false, reason: `${item.name}: rupees and a discount together: keep one.`, item };
  const price = listPrice(prices, ctx, r.line.unitLevel);
  if (!price) return { ok: false, reason: noPrice(item, ctx, r.line.unitLevel), item };
  let gross: number;
  try {
    gross = quantityTimesPaise(String(r.line.qty), price.price_paise);
  } catch {
    return { ok: false, reason: `${item.name}: that line is too large.`, item };
  }
  let disc: number;
  if (e.disc.kind === 'amt') disc = e.disc.paise;
  else {
    const pct = BigInt(Math.round(Number(canonicalQuantity(e.disc.value)) * 1e6));
    disc = Number((BigInt(gross) * pct) / 100_000_000n);
  }
  if (!(disc > 0) || disc >= gross)
    return {
      ok: false,
      reason: `${item.name}: the discount must be less than the line amount.`,
      item,
    };
  return { ...r, line: { ...r.line, discountPaise: disc } };
}

const rupees = (p: number) => `₹${(p / 100).toFixed(2)}`;
/** Exact micro-units of a canonical decimal quantity ("4.5" → 4_500_000n). */
function qtyMicro(qty: string): bigint {
  const [w = '0', f = ''] = qty.split('.');
  return BigInt(w) * 1_000_000n + BigInt((f + '000000').slice(0, 6));
}
function typedLine(
  e: SmartEntry<QbItem & { unit: string }>,
  line: HeldCartLine,
  lvlName: string,
  prices: readonly QbPrice[],
  ctx: SizeCtx,
): QbResolved {
  const item = e.item;
  const qty = String(line.qty);
  let price: number;
  let disc = 0;
  let note: string;
  if (e.ratePaise !== undefined) {
    // "@59/kg" on a kg line only: never a per-gram rate silently read as per kg
    const said = e.rateUnit ?? e.unit;
    // a bare "@12" on an item sold in several units could be per piece or per box: say which
    if (said === undefined ? item.unit2 != null : unitKey(said) !== unitKey(lvlName))
      return {
        ok: false,
        reason: `${item.name}: say the price per ${lvlName}, e.g. @${(e.ratePaise / 100).toString()}/${lvlName}.`,
        item,
      };
    price = e.ratePaise;
    note = `typed ${rupees(price)}/${lvlName}`;
  } else {
    const total = e.totalPaise!;
    const micro = qtyMicro(qty);
    if (micro <= 0n) return { ok: false, reason: 'Quantity must be above zero.', item };
    price = Number((BigInt(total) * 1_000_000n + micro - 1n) / micro); // rounded UP: qty × price ≥ total
    note = `total ${rupees(total)} = ${rupees(price)}/${lvlName}`;
  }
  let gross: number;
  try {
    gross = quantityTimesPaise(qty, price);
  } catch {
    return { ok: false, reason: `${item.name}: that line is too large.`, item };
  }
  if (e.totalPaise !== undefined) disc = gross - e.totalPaise;
  if (!Number.isSafeInteger(price) || price <= 0 || disc < 0 || gross - disc > MAX_AMOUNT_PAISE)
    return { ok: false, reason: `${item.name}: that amount is too large for one line.`, item };
  const list = listPrice(prices, ctx, line.unitLevel)?.price_paise ?? null;
  note += list === null ? ' (no list price)' : ` (list ${rupees(list)})`;
  return {
    ok: true,
    line: {
      ...line,
      typedPricePaise: price,
      discountPaise: disc,
      ...(e.totalPaise !== undefined ? { typedTotal: true } : {}),
    },
    note,
  };
}

/** Line amount exactly as the POS shows it (qty × price − discount); free-text and typed lines use their typed price. */
export function lineAmountPaise(line: HeldCartLine, unitPricePaise: number | null): number | null {
  const price = line.freeText
    ? line.freeText.unitPricePaise
    : (line.typedPricePaise ?? unitPricePaise);
  if (price == null) return null;
  try {
    return quantityTimesPaise(line.qty, price) - line.discountPaise;
  } catch {
    return null;
  }
}

/** Bill total as the POS previews it for a GST-included bill: sum of lines, then the shop round-off. */
export function quickTotal(amounts: ReadonlyArray<number | null>): {
  subtotalPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  complete: boolean;
} {
  const known = amounts.filter((a): a is number => a !== null);
  const subtotalPaise = known.reduce((s, a) => s + a, 0);
  const roundOffPaise = subtotalPaise > 0 ? billRoundOff(subtotalPaise) : 0;
  return {
    subtotalPaise,
    roundOffPaise,
    totalPaise: Math.max(0, subtotalPaise) + roundOffPaise,
    complete: known.length === amounts.length,
  };
}

/** Re-pricing a bill to another kind: catalog lines follow; lines with no price of that kind keep theirs. */
export function switchKind(
  lines: readonly HeldCartLine[],
  kind: Kind,
  has: (line: HeldCartLine, kind: Kind) => boolean,
): { lines: HeldCartLine[]; kept: number } {
  let kept = 0;
  const next = lines.map((l) => {
    if (l.freeText || l.priceKind === kind) return l;
    if (l.typedPricePaise !== undefined) return { ...l, priceKind: kind }; // its typed price stays
    if (!has(l, kind)) {
      kept += 1;
      return l;
    }
    return { ...l, priceKind: kind };
  });
  return { lines: next, kept };
}

/** "×" key: multiplies the last line's quantity exactly. */
export function multiplyQty(qty: string, by: string): string | null {
  try {
    const a = canonicalQuantity(qty);
    const b = canonicalQuantity(by);
    const [aw = '0', af = ''] = a.split('.');
    const [bw = '0', bf = ''] = b.split('.');
    const prod = BigInt(aw + af.padEnd(6, '0')) * BigInt(bw + bf.padEnd(6, '0'));
    if (prod % 1_000_000n !== 0n) return null; // more than 6 decimals: refuse rather than round
    const v = prod / 1_000_000n;
    const whole = v / 1_000_000n;
    const frac = (v % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '');
    const out = frac ? `${whole}.${frac}` : `${whole}`;
    return Number(out) > 0 ? canonicalQuantity(out) : null;
  } catch {
    return null;
  }
}

/** Calculator → Quick Bill hand-off ("To bill"): a typed amount waiting on this device for 10 minutes. */
export const QB_INCOMING_KEY = 'dsb-pro:qb:incoming';
export function readIncoming(shopId: string, now = Date.now()): number | null {
  try {
    const raw = localStorage.getItem(QB_INCOMING_KEY);
    localStorage.removeItem(QB_INCOMING_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as { pricePaise?: unknown; at?: unknown; shopId?: unknown };
    if (v.shopId !== shopId) return null;
    if (
      typeof v.pricePaise !== 'number' ||
      !Number.isSafeInteger(v.pricePaise) ||
      v.pricePaise <= 0
    )
      return null;
    if (typeof v.at !== 'number' || now - v.at > 10 * 60_000 || v.at - now > 60_000) return null;
    return v.pricePaise;
  } catch {
    return null;
  }
}
