import { getSupabaseClient } from './client';
import { classifyError, errorMessage } from './errors';
import { collectPaginatedRows } from './masterData';

/** 0096: a saved spoken name for an item ("cheeni" = Sugar), matched by the Quick Bill smart entry bar. */
export type ItemAlias = { id: string; item_id: string; alias: string };

const friendly = (e: unknown) => {
  const m = errorMessage(classifyError(e), e);
  if (m.includes('DSB_ALIAS_TAKEN')) return m.replace(/^.*DSB_ALIAS_TAKEN:\s*/, '');
  if (m.includes('DSB_ALIAS_IS_ITEM_NAME')) return m.replace(/^.*DSB_ALIAS_IS_ITEM_NAME:\s*/, '');
  if (m.includes('DSB_ALIAS_INVALID')) return 'A saved name is 2 to 40 letters.';
  if (/not permitted/i.test(m)) return 'Only the owner or a manager can save names.';
  return m;
};

export async function listItemAliases(): Promise<ItemAlias[]> {
  const client = getSupabaseClient();
  return collectPaginatedRows<ItemAlias>(async (from, to) => {
    const { data, error } = await client
      .from('item_aliases')
      .select('id,item_id,alias')
      .is('deleted_at', null)
      .order('alias')
      .order('id')
      .range(from, to);
    if (error) throw new Error(friendly(error));
    return (data ?? []) as ItemAlias[];
  });
}

export async function saveItemAlias(input: {
  itemId: string;
  alias: string;
  clientId: string;
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('save_item_alias', {
    p_item_id: input.itemId,
    p_alias: input.alias,
    p_client_id: input.clientId,
  });
  if (error) throw new Error(friendly(error));
  if (!data) throw new Error('Saving the name did not return an id.');
  return data as string;
}

export async function removeItemAlias(id: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('remove_item_alias', { p_alias_id: id });
  if (error) throw new Error(friendly(error));
}
