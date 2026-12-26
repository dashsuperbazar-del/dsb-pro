import { listCartonStock, type CartonSize, type Item } from '@dsb-pro/adapters';
import { useEffect, useState } from 'preact/hooks';
import { hasSizes, sizedItem } from './packs';
import type { UnitItem } from './itemView';
import { stockText } from './priceDeskCard';
import { pickPrice } from './posPicker';
import { keepCartonSizes, keptCartonSizes } from './offlineSync';

// One item bought in cartons of 120 and of 144 (0108). The stock itself is only ever counted in the smallest unit;
// the split per size is a guide, so a list that could not be read hides the split and changes nothing else.
export type CartonSizes = ReadonlyMap<string, CartonSize[]>;

/** The shop's items that are in more than one size. What the phone last read is shown first, and without internet. */
export function useCartonSizes(shopId: string, changed: unknown): CartonSizes | null {
  const [state, setState] = useState<{ shopId: string; sizes: CartonSizes } | null>(null);
  useEffect(() => {
    if (!shopId) return;
    let live = true;
    let fresh = false;
    const last = async () => {
      const kept = await keptCartonSizes(shopId);
      if (live && !fresh && kept)
        setState((s) => (s?.shopId === shopId ? s : { shopId, sizes: new Map(kept) }));
    };
    const read = async () => {
      const sizes = await listCartonStock(shopId);
      fresh = true;
      if (live) setState({ shopId, sizes });
      await keepCartonSizes(shopId, [...sizes]);
    };
    // No connection, or no copy yet: the last known sizes stay, and nothing else on the screen depends on them.
    last().catch(() => undefined);
    read().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [shopId, changed]);
  return state?.shopId === shopId ? state.sizes : null;
}

export type SizeStock = { pack: number; pieces: number; text: string };
/**
 * The stock per carton size ("2 CTN of 120", "1 CTN of 144 + 6 PC"), the one to use up first in front. Empty when the item
 * has one size, or when the sizes were read at another stock figure than the one shown: two counts that disagree
 * help nobody.
 */
export function sizeStock(
  i: UnitItem,
  stock: number | null,
  sizes: CartonSize[] | undefined,
): SizeStock[] {
  if (!sizes || stock === null || !hasSizes(i as never)) return [];
  const total = sizes.reduce((n, s) => n + s.pieces, 0);
  if (Math.abs(total - stock) > 1e-6) return [];
  const held = sizes.filter((s) => s.pieces > 0);
  if (!held.length || (held.length === 1 && held[0]!.pack === Number(i.conv1))) return [];
  const c2 = i.unit3 ? Number(i.conv2 ?? 1) : 1;
  return held.map((s) => {
    const full = Math.floor(s.pieces / (s.pack * c2) + 1e-9);
    const rest = Math.round((s.pieces - full * s.pack * c2) * 1e6) / 1e6;
    const loose = rest > 0 ? stockText(sizedItem(i as never, s.pack) as never, rest) : '';
    const text = full
      ? `${full} ${i.unit1} of ${s.pack}${loose && ` + ${loose}`}`
      : `${loose} from a ${i.unit1} of ${s.pack}`;
    return { pack: s.pack, pieces: s.pieces, text };
  });
}

/** "2 CTN of 120 · 1 CTN of 144", or the stock in the item's own units when it has one size. */
export function stockWords(i: UnitItem, stock: number, sizes: CartonSize[] | undefined): string {
  const split = sizeStock(i, stock, sizes);
  return split.length ? split.map((s) => s.text).join(' · ') : stockText(i, stock);
}

/** Full cartons typed per size → what is saved: the loose pieces left over belong to the carton in use. */
export function cartonCount(
  i: { unit1: string; unit2?: string | null; unit3?: string | null; conv2?: number | null },
  stock: number,
  rows: readonly { pack: number; cartons: string }[],
): { sizes: { pack: number; pieces: number }[]; loose: number } | { problem: string } {
  const c2 = i.unit3 ? Number(i.conv2 ?? 1) : 1;
  const small = i.unit3 || i.unit2 || i.unit1;
  const sizes: { pack: number; pieces: number }[] = [];
  let used = 0;
  for (const r of rows) {
    const t = r.cartons.trim() || '0';
    if (!/^\d{1,6}$/.test(t))
      return { problem: `Enter full ${i.unit1} of ${r.pack} as a whole number.` };
    const pieces = Number(t) * r.pack * c2;
    used += pieces;
    sizes.push({ pack: r.pack, pieces });
  }
  const loose = Math.round((stock - used) * 1e6) / 1e6;
  if (loose < 0)
    return {
      problem: `That is ${Math.round(used * 1000) / 1000} ${small}, but the stock is ${Math.round(stock * 1000) / 1000}. If the shelf is right, use Adjust stock first.`,
    };
  if (sizes[0]) sizes[0].pieces = Math.round((sizes[0].pieces + loose) * 1e6) / 1e6;
  return { sizes, loose };
}

// ---- Selling (0109): old cartons first, each size at its own price ----
type SellItem = Pick<Item, 'unit1' | 'unit2' | 'unit3' | 'conv1' | 'conv2'>;
/**
 * The carton sizes to bill an item in, the one to use up first in front: those in stock, else the one bought last. A
 * size that ran out is not offered, only `now` (the one a line already has) always is. Empty: only the item's own.
 */
export function sellPacks(
  i: SellItem,
  sizes: readonly CartonSize[] | undefined,
  now?: number,
): number[] {
  if (!hasSizes(i as Item)) return [];
  const known = sizes ?? [];
  const held = known.filter((s) => s.pieces > 0);
  const packs = (held.length ? held : known.filter((s) => s.newest)).map((s) => s.pack);
  if (now !== undefined && !packs.includes(now)) packs.push(now);
  return packs.length === 1 && packs[0] === Number(i.conv1) ? [] : packs;
}
/** The size a carton is billed in until another is tapped: the oldest with a full carton. Nothing = the item's own. */
export function firstPack(
  i: SellItem,
  sizes: readonly CartonSize[] | undefined,
): number | undefined {
  const packs = sellPacks(i, sizes);
  const c2 = i.unit3 ? Number(i.conv2 ?? 1) : 1;
  const full = sizes?.find((s) => packs.includes(s.pack) && s.pieces >= s.pack * c2);
  const pack = full?.pack ?? packs[0];
  return pack === Number(i.conv1) ? undefined : pack;
}
/** A line billed again: the same size while there is any, or while the sizes are not known; else the one to use up. */
export const packAgain = (
  i: SellItem,
  pack: number | undefined,
  sizes: readonly CartonSize[] | undefined,
): number | undefined =>
  !sizes || sizes.some((s) => s.pack === (pack ?? Number(i.conv1)) && s.pieces > 0)
    ? pack
    : firstPack(i, sizes);
/** The sizes a price can be set for: in stock or bought last, and not the item's own. */
export const pricedPacks = (i: SellItem, sizes: readonly CartonSize[] | undefined): number[] =>
  sellPacks(i, sizes).filter((p) => p !== Number(i.conv1));
/** Full cartons of a size on the shelf by the last figures, or null when they are not known. */
export function fullCartons(
  i: SellItem,
  sizes: readonly CartonSize[] | undefined,
  pack: number | undefined,
): number | null {
  const s = sizes?.find((x) => x.pack === (pack ?? Number(i.conv1)));
  return s ? Math.floor(s.pieces / (s.pack * (i.unit3 ? Number(i.conv2 ?? 1) : 1)) + 1e-9) : null;
}
type PriceRow = {
  kind: string;
  unit_level: number;
  shop_id: string | null;
  price_paise: number;
  pack?: number;
};
/**
 * A first price for a size that has none: the same rate per piece as the carton of the item's own size, in whole
 * rupees (120 at ₹600 → 144 at ₹720). Only ever put in the box for the owner to confirm.
 */
export function suggestedPrice(
  i: SellItem,
  prices: readonly PriceRow[],
  shopId: string,
  kind: 'retail' | 'wholesale',
  pack: number,
): number | null {
  const own = pickPrice(prices, shopId, kind, 1)?.price_paise;
  return own && i.conv1
    ? Math.max(100, Math.round((own * pack) / Number(i.conv1) / 100) * 100)
    : null;
}
/** An amount for a carton of one size as it would be for the item's own: what is compared with its cost or MRP. */
export const atOwnSize = (i: SellItem, pack: number | undefined, paise: number): number =>
  pack === undefined || !i.conv1 ? paise : Math.round((paise * Number(i.conv1)) / pack);

/** A purchase line's unit with its carton size ("CTN of 144"): a sale line's saved name already has it. */
export const unitBought = (l: {
  unit_name_snapshot: string;
  unit_level: number;
  conv1_snapshot: number | null;
}): string =>
  l.unit_name_snapshot +
  (l.unit_level === 1 && Number(l.conv1_snapshot) > 1 ? ` of ${Number(l.conv1_snapshot)}` : '');
