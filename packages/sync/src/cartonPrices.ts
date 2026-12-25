import { getMeta, setMeta, type DsbSyncDb } from './db';

// A carton of 144 has a price of its own (0109). The rows look like item prices with a `pack`, so every place that
// picks a price picks one for exactly the size it asks for, and never the carton of 120's for a carton of 144.
export type CartonPrice = Readonly<{
  item_id: string;
  shop_id: string;
  kind: 'retail' | 'wholesale';
  unit_level: 1;
  pack: number;
  price_paise: number;
}>;
const key = (shopId: string) => `cartonPrices:${shopId}`;
export const saveCartonPrices = (db: DsbSyncDb, shopId: string, rows: readonly CartonPrice[]) =>
  setMeta(db, key(shopId), rows);
export const readCartonPrices = async (db: DsbSyncDb, shopId: string): Promise<CartonPrice[]> =>
  (await getMeta<CartonPrice[]>(db, key(shopId))) ?? [];

/** The stock per carton size of each item, as last read. Kept without an end date: a shop may open without internet. */
export type KeptCartonSizes = Array<
  [itemId: string, sizes: Array<{ pack: number; pieces: number; newest: boolean }>]
>;
const sizesKey = (shopId: string) => `cartonSizes:${shopId}`;
export const saveCartonSizes = (db: DsbSyncDb, shopId: string, rows: KeptCartonSizes) =>
  setMeta(db, sizesKey(shopId), rows);
export const readCartonSizes = (db: DsbSyncDb, shopId: string) =>
  getMeta<KeptCartonSizes>(db, sizesKey(shopId));

/**
 * The size a line is sold in when that is not the item's own: only a big unit that holds a counted number of small
 * ones has sizes. Anything else is a mistake that would book the wrong pieces, so it is refused, not guessed.
 */
export function soldPack(
  item: { name: string; unit2?: string | null; conv1?: number | null },
  level: number,
  pack: number | undefined,
): number | undefined {
  if (pack === undefined) return undefined;
  if (level !== 1 || !item.unit2 || !item.conv1 || !(pack > 0 && pack < 1_000_000))
    throw new Error(`The carton size is no longer available for ${item.name}.`);
  return pack === Number(item.conv1) ? undefined : pack;
}
