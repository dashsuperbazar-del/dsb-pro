import { listCartonStock, type CartonSize } from '@dsb-pro/adapters';
import { useEffect, useState } from 'preact/hooks';
import { hasSizes, sizedItem } from './billCards';
import type { UnitItem } from './itemView';
import { stockText } from './priceDeskCard';
import { peekSnapshot, putSnapshot, snapshotRefreshFailed, snapshotUserId } from './routeSnapshot';

// One item bought in cartons of 120 and of 144 (0108). The stock itself is only ever counted in the smallest unit;
// the split per size is a guide, so a list that could not be read hides the split and changes nothing else.
export type CartonSizes = ReadonlyMap<string, CartonSize[]>;
const NAME = 'carton-sizes';

/** The shop's items that are in more than one size. The copy kept on the phone is shown first, also offline. */
export function useCartonSizes(shopId: string, changed: unknown): CartonSizes | null {
  const [state, setState] = useState<{ shopId: string; sizes: CartonSizes } | null>(null);
  useEffect(() => {
    if (!shopId) return;
    let live = true;
    let fresh = false;
    void (async () => {
      const userId = await snapshotUserId();
      const kept = peekSnapshot<[string, CartonSize[]][]>(NAME, userId, shopId);
      if (live && !fresh && kept)
        setState((s) => (s?.shopId === shopId ? s : { shopId, sizes: new Map(kept.value) }));
      try {
        const sizes = await listCartonStock(shopId);
        fresh = true;
        putSnapshot(NAME, userId, shopId, [...sizes]);
        if (live) setState({ shopId, sizes });
      } catch (e) {
        snapshotRefreshFailed(NAME, e, userId);
      }
    })();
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
