import { stockKey, type DsbSyncDb } from './db';
import type { SyncedItem } from './types';

/**
 * What an item's stock is counted under when a bill is made: the group, for a billing group and every item in it, else
 * the item. Between the items of a group pieces are only split by a guess until they are counted, so one of them is
 * short only when all of them together are (the server decides the same way, 0110). One that left is still in it until
 * it is counted.
 */
export const stockPool = (item: Pick<SyncedItem, 'id' | 'group_id' | 'left_group_id'>): string =>
  item.group_id ?? item.left_group_id ?? item.id;

/** What the phone knows to be left in that pool: the server's figure less the bills waiting to be sent. */
export async function poolAvailable(db: DsbSyncDb, shopId: string, pool: string): Promise<number> {
  const ids = [pool];
  const item = await db.items.get(pool);
  // Not on the phone (yet): only an item's group can be missing here, never an item that is being sold.
  if (!item || item.is_group)
    ids.push(
      ...(await db.items
        .filter((i) => i.group_id === pool || i.left_group_id === pool)
        .primaryKeys()),
    );
  const keys = ids.map((id) => stockKey(shopId, id));
  const [stock, waiting] = await Promise.all([
    db.stock.bulkGet(keys),
    db.reservations.bulkGet(keys),
  ]);
  const sum = (n: number[]) => n.reduce((a, b) => a + b, 0);
  return sum(stock.map((s) => s?.available ?? 0)) - sum(waiting.map((r) => r?.qty ?? 0));
}
