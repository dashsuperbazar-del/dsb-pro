import { getSupabaseClient } from './client';
import { classifyError, errorMessage } from './errors';

// K11: bulk → packed stock as one server event (post_repack, mig 0093). Quantities are base (smallest) units.
export async function postRepack(input: {
  shopId: string;
  bulkItemId: string;
  bulkQtyBase: number;
  packedItemId: string;
  packedQtyBase: number;
  note?: string;
  clientId: string;
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('post_repack', {
    p_shop_id: input.shopId,
    p_bulk_item_id: input.bulkItemId,
    p_bulk_qty_base: input.bulkQtyBase,
    p_packed_item_id: input.packedItemId,
    p_packed_qty_base: input.packedQtyBase,
    p_note: input.note ?? '',
    p_client_id: input.clientId,
  });
  if (error) throw new Error(errorMessage(classifyError(error), error));
  return data as string;
}
