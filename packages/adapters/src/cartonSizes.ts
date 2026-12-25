import { getSupabaseClient } from './client';
import { classifyError, errorMessage } from './errors';
import { rpcOutcome, type WriteOutcome } from './outcomes';

/** One carton size of an item that was bought in more than one (0108). */
export type CartonSize = {
  /** How many of the item's next unit one big unit holds. */
  pack: number;
  /** Stock in this size, in the smallest unit. All sizes together are the item's stock. */
  pieces: number;
  /** The size on the last bill. */
  newest: boolean;
};

/**
 * The stock per carton size, the size to use up first in front, for every item of the shop that has more than one
 * (or for the given items). An item kept in one size only is not in the answer.
 */
export async function listCartonStock(
  shopId: string,
  itemIds?: string[],
): Promise<Map<string, CartonSize[]>> {
  const { data, error } = await getSupabaseClient().rpc(
    'list_carton_stock' as never,
    { p_shop_id: shopId, ...(itemIds ? { p_item_ids: itemIds } : {}) } as never,
  );
  if (error) throw new Error(errorMessage(classifyError(error), error));
  if (!Array.isArray(data)) throw new Error('The carton sizes could not be read.');
  const out = new Map<string, CartonSize[]>();
  const rows = data as {
    item_id: string;
    pack: number;
    pieces: number;
    seq: number;
    newest: boolean;
  }[];
  for (const r of [...rows].sort((a, b) => a.seq - b.seq)) {
    const size = { pack: Number(r.pack), pieces: Number(r.pieces), newest: r.newest === true };
    if (!(size.pack > 0) || !Number.isFinite(size.pieces))
      throw new Error('The carton sizes could not be read.');
    out.set(r.item_id, [...(out.get(r.item_id) ?? []), size]);
  }
  return out;
}

/** The owner's count of the shelf per size. Never changes the stock: the pieces must add up to it. */
export function setCartonStock(
  shopId: string,
  itemId: string,
  sizes: { pack: number; pieces: number }[],
  clientId: string,
): Promise<WriteOutcome<string>> {
  return rpcOutcome(
    'set_carton_stock',
    {
      p_shop_id: shopId,
      p_item_id: itemId,
      p_sizes: sizes.map((s) => ({ pack: String(s.pack), pieces: String(s.pieces) })),
      p_client_id: clientId,
    },
    (data) => (typeof data === 'string' && data ? data : null),
  );
}
