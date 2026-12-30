import { errorSays } from './friendlyError';
import type { Item, ItemPrice } from '@dsb-pro/adapters';
import {
  lineUnitName,
  sentPack,
  unitChoices,
  type BillCardDraft,
  type CardSale,
} from './billCards';
import { paiseToDecimal, rupees } from './money';

// Old DSB "Sale prices (optional — updates item)" box on each purchase bill card, and the item master's
// unit conversion shown read-only under the PURCHASED IN chips. Nothing here touches the purchase request:
// sale prices are a separate plan, written through set_item_price only after the bill has posted.
// Money is integer paise only; a wholesale price that does not divide into whole paise per unit is refused.

export type SaleKind = 'retail' | 'wholesale';
export type { CardSale };
/** An item's prices, and those of its other carton sizes, each marked with its size (0109). */
export type SizedPrice = Pick<ItemPrice, 'kind' | 'unit_level' | 'shop_id' | 'price_paise'> & {
  pack?: number;
};
export type PriceLoad =
  { state: 'loading' } | { state: 'failed' } | { state: 'ok'; prices: SizedPrice[] };
export type PriceWrite = {
  itemId: string;
  itemName: string;
  kind: SaleKind;
  unitLevel: 1 | 2 | 3;
  unitName: string;
  pricePaise: number;
  /** The carton size the price is for, when it is not the item's own. */
  pack?: number;
  /** The price this replaces, as the bill saw it (null = none). Absent in plans of older versions. */
  oldPaise?: number | null;
};
export type PlannedPriceWrite = PriceWrite & { clientId: string };

const fmt = (n: number) => String(n);

/** "1 ctn = 12 pcs" (and "1 pkt = 10 pcs" for a third unit), from the item master. */
export function conversionLines(item: Item): string[] {
  const out: string[] = [];
  if (item.unit2 && item.conv1) out.push(`1 ${item.unit1} = ${fmt(item.conv1)} ${item.unit2}`);
  if (item.unit2 && item.unit3 && item.conv2)
    out.push(`1 ${item.unit2} = ${fmt(item.conv2)} ${item.unit3}`);
  return out;
}

/** The price POS would use: this shop's price, else the all-shops price. */
export function currentPricePaise(
  prices: readonly SizedPrice[],
  shopId: string,
  kind: SaleKind,
  level: 1 | 2 | 3,
  pack?: number,
): number | null {
  const m = prices.filter(
    (p) => p.kind === kind && p.unit_level === level && p.pack === (level === 1 ? pack : undefined),
  );
  const chosen = m.find((p) => p.shop_id === shopId) ?? m.find((p) => p.shop_id === null);
  return chosen ? Number(chosen.price_paise) : null;
}

const levelsSmallFirst = (item: Item) =>
  unitChoices(item)
    .map((u) => u.level)
    .reverse();

/** Opens on the smallest unit that already has a retail price, else the smallest unit. */
export function defaultSaleLevel(
  item: Item,
  load: PriceLoad | undefined,
  shopId: string,
): 1 | 2 | 3 {
  const levels = levelsSmallFirst(item);
  if (load?.state === 'ok') {
    const hit = levels.find((l) => currentPricePaise(load.prices, shopId, 'retail', l) !== null);
    if (hit) return hit;
  }
  return levels[0]!;
}

/** On a line of cartons of 144, "per CTN" is the price of a carton of 144: that size has a price of its own. */
export const salePack = (card: BillCardDraft): number | undefined =>
  card.item ? sentPack(card.item, card.unitLevel, card.pack).pack : undefined;
function current(
  load: PriceLoad | undefined,
  shopId: string,
  kind: SaleKind,
  level: 1 | 2 | 3,
  pack: number | undefined,
) {
  return load?.state === 'ok' ? currentPricePaise(load.prices, shopId, kind, level, pack) : null;
}

/** What the box shows: typed values, else the current retail for the chosen unit. The current wholesale
 * is only returned as a hint (wsNowPaise): it is never a field value, so a typed wholesale qty can never
 * divide it. */
export function saleFields(card: BillCardDraft, load: PriceLoad | undefined, shopId: string) {
  const item = card.item;
  const level = card.sale?.level ?? (item ? defaultSaleLevel(item, load, shopId) : 1);
  const pack = salePack(card);
  const r = current(load, shopId, 'retail', level, pack);
  return {
    level,
    retail: card.sale?.retail ?? (r === null ? '' : paiseToDecimal(r)),
    wsQty: card.sale?.wsQty ?? '',
    wsPrice: card.sale?.wsPrice ?? '',
    wsNowPaise: current(load, shopId, 'wholesale', level, pack),
  };
}

/** True when the box holds anything typed (counts as unsaved entry). */
export function hasTypedSale(card: BillCardDraft): boolean {
  const s = card.sale;
  return (
    !!s &&
    (s.retail !== undefined ||
      s.wsQty !== undefined ||
      s.wsPrice !== undefined ||
      Object.values(s.more ?? {}).some((m) => !!m?.retail?.trim() || !!m?.wsPrice?.trim()))
  );
}

const RUPEES = /^\d{1,11}(\.\d{0,2})?$/;
function rupeesToPaise(text: string): number | null {
  const t = text.trim();
  if (!RUPEES.test(t)) return null;
  const [whole, frac = ''] = t.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

/** The prices one card would write (changed and non-blank only), or the first problem. */
type SaleResult = {
  writes: PriceWrite[];
  problem?: string;
  /** Typed wholesale for more than 1 unit, per unit. */
  wsPerUnitPaise?: number;
};

/** How many of the smallest unit one unit at `level` holds (conv2 counts only with a third unit). */
export function smallPer(item: Item, level: 1 | 2 | 3): number {
  const c1 = item.conv1 ?? 1;
  const c2 = item.unit3 ? (item.conv2 ?? 1) : 1;
  return level === 1 ? c1 * c2 : level === 2 ? c2 : 1;
}

/** Auto price for a BIGGER unit from a per-unit price at `from` (exact: a whole multiple). */
export function autoBigPrice(
  item: Item,
  paise: number,
  from: 1 | 2 | 3,
  to: 1 | 2 | 3,
): number | null {
  if (to >= from) return null;
  const ratio = smallPer(item, to) / smallPer(item, from);
  return Number.isInteger(ratio) && ratio >= 1 ? paise * ratio : null;
}

/** The prices one card would write (changed and non-blank only), or the first problem: the main unit, then
 * any price typed for the item's other units (the box pre-fills bigger units from the main price; see UI). */
export function cardSaleResult(
  card: BillCardDraft,
  load: PriceLoad | undefined,
  shopId: string,
): SaleResult {
  const main = mainSaleResult(card, load, shopId);
  const item = card.item;
  if (main.problem || !item || !hasTypedSale(card)) return main;
  const level = saleFields(card, load, shopId).level;
  const writes = [...main.writes];
  const pack = salePack(card);
  for (const u of unitChoices(item)) {
    if (u.level === level) continue;
    const unit = lineUnitName(item, u.level, pack);
    const base = {
      itemId: item.id,
      itemName: item.name,
      unitLevel: u.level,
      unitName: unit,
      ...(u.level === 1 && pack !== undefined ? { pack } : {}),
    };
    for (const kind of ['retail', 'wholesale'] as const) {
      const typed = (
        kind === 'retail' ? card.sale?.more?.[u.level]?.retail : card.sale?.more?.[u.level]?.wsPrice
      )?.trim();
      const old = current(load, shopId, kind, u.level, pack);
      const row = card.sale?.more?.[u.level];
      // An auto-filled box only stands while that unit still has no price: never replace a real one.
      if (old !== null && (kind === 'retail' ? row?.autoRetail : row?.autoWs)) continue;
      if (typed) {
        const p = rupeesToPaise(typed);
        if (p === null || p === 0)
          return {
            writes: [],
            problem: `Enter the ${kind} price per ${unit} in rupees (more than ₹0), or leave it blank.`,
          };
        if (p !== old) writes.push({ ...base, kind, pricePaise: p, oldPaise: old });
        continue;
      }
    }
  }
  return { ...main, writes };
}

function mainSaleResult(
  card: BillCardDraft,
  load: PriceLoad | undefined,
  shopId: string,
): SaleResult {
  const item = card.item;
  if (!item || !hasTypedSale(card)) return { writes: [] };
  const f = saleFields(card, load, shopId);
  const level = f.level;
  if (!unitChoices(item).some((u) => u.level === level))
    return { writes: [], problem: 'Choose the unit the sale prices are for.' };
  const pack = salePack(card);
  const unit = lineUnitName(item, level, pack);
  const base = {
    itemId: item.id,
    itemName: item.name,
    unitLevel: level,
    unitName: unit,
    ...(level === 1 && pack !== undefined ? { pack } : {}),
  };
  const writes: PriceWrite[] = [];
  if (card.sale!.retail !== undefined && f.retail.trim()) {
    const p = rupeesToPaise(f.retail);
    if (p === null)
      return {
        writes: [],
        problem: 'Enter the retail price in rupees (at most 2 decimals), or leave it blank.',
      };
    if (p === 0)
      return { writes: [], problem: 'Enter a retail price more than ₹0, or leave it blank.' };
    const old = current(load, shopId, 'retail', level, pack);
    if (p !== old) writes.push({ ...base, kind: 'retail', pricePaise: p, oldPaise: old });
  }
  const qtyText = f.wsQty.trim();
  const priceText = f.wsPrice.trim();
  if (qtyText && !/^[1-9]\d{0,5}$/.test(qtyText))
    return { writes: [], problem: `Wholesale qty must be a whole number of ${unit}, 1 or more.` };
  if (qtyText && !priceText)
    return {
      writes: [],
      problem: `Enter the wholesale price for ${qtyText} ${unit}, or clear the wholesale qty.`,
    };
  if (priceText) {
    const qty = Number(qtyText || '1');
    const p = rupeesToPaise(priceText);
    if (p === null)
      return {
        writes: [],
        problem: 'Enter the wholesale price in rupees (at most 2 decimals), or leave it blank.',
      };
    if (p === 0)
      return { writes: [], problem: 'Enter a wholesale price more than ₹0, or leave it blank.' };
    if (p % qty !== 0)
      return {
        writes: [],
        problem: `${rupees(p)} for ${qty} ${unit} is not a whole number of paise per ${unit}. Enter the wholesale price for 1 ${unit} instead (wholesale qty 1).`,
      };
    const per = p / qty;
    const old = current(load, shopId, 'wholesale', level, pack);
    if (per !== old) writes.push({ ...base, kind: 'wholesale', pricePaise: per, oldPaise: old });
    return { writes, ...(qty > 1 ? { wsPerUnitPaise: per } : {}) };
  }
  return { writes };
}

/** Same bill + item + kind + unit + price → same id, so a retry never writes a price twice. The price is
 * part of the id because set_item_price returns the earlier row for a known id whatever its price: a
 * corrected price under the same bill id must be a new write, never deduped into the old value. */
export function priceClientId(
  billClientId: string,
  itemId: string,
  kind: SaleKind,
  level: 1 | 2 | 3,
  pricePaise: number,
  pack?: number,
) {
  return `bill-price:${billClientId}:${itemId}:${kind}:${level}:${pricePaise}${pack === undefined ? '' : `:${pack}`}`;
}

/** Every sale price this bill would write, in card order, or the cards that need a look first. */
export function salePricePlan(
  cards: BillCardDraft[],
  loads: Record<string, PriceLoad>,
  shopId: string,
  billClientId: string,
): { writes: PlannedPriceWrite[]; problems: { index: number; message: string }[] } {
  const writes: PlannedPriceWrite[] = [];
  const problems: { index: number; message: string }[] = [];
  const seen = new Map<string, { index: number; pricePaise: number }>();
  cards.forEach((c, index) => {
    const r = cardSaleResult(c, c.item ? loads[c.item.id] : undefined, shopId);
    if (r.problem) return void problems.push({ index, message: r.problem });
    for (const w of r.writes) {
      const key = `${w.itemId}:${w.kind}:${w.unitLevel}:${w.pack ?? ''}`;
      const before = seen.get(key);
      if (before) {
        if (before.pricePaise !== w.pricePaise)
          problems.push({
            index,
            message: `Item ${before.index + 1} sets a different ${w.kind} price for ${w.itemName} per ${w.unitName}.`,
          });
        continue;
      }
      seen.set(key, { index, pricePaise: w.pricePaise });
      writes.push({
        ...w,
        clientId: priceClientId(billClientId, w.itemId, w.kind, w.unitLevel, w.pricePaise, w.pack),
      });
    }
  });
  return { writes, problems };
}

// Stored before the bill is sent, so prices still get written (or offered) after a reload. One key per
// user, shop, bill and window: a second window that is refused removes only its own plan. Never under the
// pending purchase prefix: that one is read as an unconfirmed bill.
const PREFIX = 'dsb-bill-sale-prices';
export const PLAN_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export type StoredPlan = {
  key: string;
  bill: string;
  savedAt: number;
  writes: PlannedPriceWrite[];
};
const userShopPrefix = (user: string, shop: string) => `${PREFIX}:${user}:${shop}:`;
export const planKey = (user: string, shop: string, bill: string, windowId: string) =>
  `${userShopPrefix(user, shop)}${bill}:${windowId}`;

function validWrite(w: unknown): w is PlannedPriceWrite {
  const x = w as PlannedPriceWrite;
  return (
    !!x &&
    typeof x.clientId === 'string' &&
    typeof x.itemId === 'string' &&
    typeof x.itemName === 'string' &&
    (x.kind === 'retail' || x.kind === 'wholesale') &&
    [1, 2, 3].includes(x.unitLevel) &&
    typeof x.unitName === 'string' &&
    Number.isSafeInteger(x.pricePaise) &&
    x.pricePaise > 0 &&
    (x.pack === undefined || (x.unitLevel === 1 && x.pack > 0)) &&
    (x.oldPaise === undefined || x.oldPaise === null || Number.isSafeInteger(x.oldPaise))
  );
}
function parse(key: string, raw: string | null): StoredPlan | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { bill?: unknown; savedAt?: unknown; writes?: unknown };
    if (
      typeof v.bill !== 'string' ||
      !Number.isSafeInteger(v.savedAt) ||
      !Array.isArray(v.writes) ||
      !v.writes.length ||
      !v.writes.every(validWrite)
    )
      return null;
    return { key, bill: v.bill, savedAt: v.savedAt as number, writes: v.writes };
  } catch {
    return null;
  }
}

/** Throws when the device cannot store it (the bill is then not sent). */
export function savePricePlan(key: string, plan: Omit<StoredPlan, 'key'>) {
  localStorage.setItem(
    key,
    JSON.stringify({ bill: plan.bill, savedAt: plan.savedAt, writes: plan.writes }),
  );
}
export function removePricePlan(key: string) {
  try {
    localStorage.removeItem(key);
  } catch {
    /* nothing more to do */
  }
}
/** Keeps what is still to write (same bill and age); removes the plan when nothing is left. */
export function updatePricePlan(key: string, writes: PlannedPriceWrite[]) {
  try {
    const plan = loadPricePlan(key);
    if (!plan || !writes.length) return removePricePlan(key);
    savePricePlan(key, { ...plan, writes });
  } catch {
    /* the in-page list still holds them */
  }
}
export function loadPricePlan(key: string): StoredPlan | null {
  try {
    return parse(key, localStorage.getItem(key));
  } catch {
    return null;
  }
}
/** This user's plans in this shop, oldest first. */
export function listPricePlans(user: string, shop: string): StoredPlan[] {
  const out: StoredPlan[] = [];
  try {
    const head = userShopPrefix(user, shop);
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(head)) continue;
      const plan = parse(key, localStorage.getItem(key));
      if (plan) out.push(plan);
    }
  } catch {
    /* storage unreadable: nothing to offer */
  }
  return out.sort((a, b) => a.savedAt - b.savedAt);
}

/** Before a late Retry: the question to ask when the price now is not the one the bill saw (someone
 * changed it since), else null. A plan without `oldPaise` (older version) asks whenever the price now
 * differs from the one to write. */
export function priceChangedQuestion(w: PlannedPriceWrite, nowPaise: number | null): string | null {
  if (nowPaise === w.pricePaise) return null;
  if (w.oldPaise !== undefined && nowPaise === w.oldPaise) return null;
  const now = nowPaise === null ? 'no price' : rupees(nowPaise);
  return `${w.itemName} ${w.kind} per ${w.unitName} was changed after this bill. Now ${now}. Replace with ${rupees(w.pricePaise)}?`;
}

/** set_item_price refusals that the same request can never pass (item removed, role, bad price). */
export function isPermanentPriceError(message: string): boolean {
  return /item not in tenant|not permitted|invalid price|DSB_INVALID_PACK/i.test(message);
}

export function ageText(savedAt: number, now: number): string {
  const min = Math.floor((now - savedAt) / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}

/** All of them in one request (0111); returns the ones that were not saved with their reason. */
export async function writePriceList(
  writes: PlannedPriceWrite[],
  send: (writes: PlannedPriceWrite[]) => Promise<Map<string, string | null>>,
): Promise<{ write: PlannedPriceWrite; message: string }[]> {
  if (!writes.length) return [];
  try {
    const answer = await send(writes);
    return writes.flatMap((write) => {
      const message = answer.get(write.clientId);
      return message === null
        ? []
        : [{ write, message: message ?? 'The server did not confirm it.' }];
    });
  } catch (e) {
    // No answer: some or all may be saved. The same ids are sent again, so nothing is saved twice.
    const message = errorSays(e);
    return writes.map((write) => ({ write, message }));
  }
}

/** U5: when the buy cost changed, the sale price that keeps the old margin ratio, rounded to 50 paise.
 * null when nothing changed or a figure is missing. Display only: written only when the owner taps it. */
export function costChangeSuggestion(
  oldCostPaise: number | null,
  newCostPaise: number | null,
  salePaise: number | null,
): { deltaPaise: number; suggestPaise: number } | null {
  if (!oldCostPaise || !newCostPaise || !salePaise || oldCostPaise === newCostPaise) return null;
  if (oldCostPaise <= 0 || newCostPaise <= 0 || salePaise <= 0) return null;
  const raw = (salePaise * newCostPaise) / oldCostPaise;
  const suggestPaise = Math.max(50, Math.round(raw / 50) * 50);
  return { deltaPaise: newCostPaise - oldCostPaise, suggestPaise };
}
