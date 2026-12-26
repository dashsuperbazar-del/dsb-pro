import { everyPage } from './everyPage';
import { getSupabaseClient } from './client';
import { classifyError, errorMessage } from './errors';
import { collectPaginatedRows } from './masterData';

export type ItemPrice = {
  id: string;
  item_id: string;
  shop_id: string | null;
  kind: 'retail' | 'wholesale' | 'mrp' | 'cost_last';
  unit_level: 1 | 2 | 3;
  price_paise: number;
  effective_from: string;
  effective_to: string | null;
};
const friendly = (error: unknown) => errorMessage(classifyError(error), error);

export async function listCurrentPrices(itemId: string): Promise<ItemPrice[]> {
  const { data, error } = await getSupabaseClient()
    .from('item_prices')
    .select('id,item_id,shop_id,kind,unit_level,price_paise,effective_from,effective_to')
    .eq('item_id', itemId)
    .is('effective_to', null);
  if (error) throw new Error(friendly(error));
  return (data ?? []) as ItemPrice[];
}
/**
 * Current retail prices of the given items (read-only, chunked so the id list stays short). Used by the
 * search and item lists to show a price beside each match; never used to write or to decide anything.
 */
export async function listRetailPrices(itemIds: string[]): Promise<ItemPrice[]> {
  const out: ItemPrice[] = [];
  for (let i = 0; i < itemIds.length; i += 100) {
    const { data, error } = await getSupabaseClient()
      .from('item_prices')
      .select('id,item_id,shop_id,kind,unit_level,price_paise,effective_from,effective_to')
      .in('item_id', itemIds.slice(i, i + 100))
      .eq('kind', 'retail')
      .is('effective_to', null);
    if (error) throw new Error(friendly(error));
    out.push(...((data ?? []) as ItemPrice[]));
  }
  return out;
}
const PRICE_COLS = 'id,item_id,shop_id,kind,unit_level,price_paise,effective_from,effective_to';
/** Price Desk: every current price row the caller may see (RLS hides cost rows from staff). Read-only. */
export async function listAllCurrentPrices(shopId: string): Promise<ItemPrice[]> {
  return collectPaginatedRows<ItemPrice>(async (from, to) => {
    const { data, error } = await getSupabaseClient()
      .from('item_prices')
      .select(PRICE_COLS)
      .is('effective_to', null)
      .or(`shop_id.eq.${shopId},shop_id.is.null`)
      .order('id')
      .range(from, to);
    if (error) throw new Error(friendly(error));
    return (data ?? []) as ItemPrice[];
  });
}
/** Item page: every dated price row of one item, old and current, oldest first. Read-only. */
export async function listItemPriceHistory(itemId: string): Promise<ItemPrice[]> {
  return collectPaginatedRows<ItemPrice>(async (from, to) => {
    const { data, error } = await getSupabaseClient()
      .from('item_prices')
      .select(PRICE_COLS)
      .eq('item_id', itemId)
      .order('effective_from')
      .order('id')
      .range(from, to);
    if (error) throw new Error(friendly(error));
    return (data ?? []) as ItemPrice[];
  });
}
/** The server refused the price (not permitted, invalid price…): it was definitely not written. */
export class PriceRefusedError extends Error {}
export async function setItemPrice(input: {
  itemId: string;
  shopId?: string;
  kind: ItemPrice['kind'];
  unitLevel: 1 | 2 | 3;
  pricePaise: number;
  clientId: string;
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('set_item_price', {
    p_item_id: input.itemId,
    p_shop_id: input.shopId ?? null,
    p_kind: input.kind,
    p_unit_level: input.unitLevel,
    p_price_paise: input.pricePaise,
    p_client_id: input.clientId,
  });
  if (error) {
    const m = friendly(error);
    throw classifyError(error) === 'user' ? new PriceRefusedError(m) : new Error(m);
  }
  if (!data) throw new Error('Price update did not return an id.');
  return data as string;
}

export type SalePriceWrite = {
  itemId: string;
  kind: 'retail' | 'wholesale';
  unitLevel: 1 | 2 | 3;
  pricePaise: number;
  clientId: string;
  /** 0109: pieces in the carton this price is for, when it is not the item's own size. */
  pack?: number;
};
/**
 * 0111: every sale price of a bill in one request. Each is saved or refused by itself: the answer has null for a saved
 * price and the reason for a refused one, by client id. A price the answer does not name counts as not saved.
 */
export async function setSalePrices(
  shopId: string,
  prices: SalePriceWrite[],
): Promise<Map<string, string | null>> {
  const { data, error } = await getSupabaseClient().rpc('set_sale_prices', {
    p_shop_id: shopId,
    p_prices: prices.map((p) => ({
      item_id: p.itemId,
      kind: p.kind,
      unit_level: p.unitLevel,
      price_paise: p.pricePaise,
      client_id: p.clientId,
      ...(p.pack === undefined ? {} : { pack: p.pack }),
    })),
  });
  if (error) throw new Error(friendly(error));
  const answer = (data ?? {}) as unknown as Record<
    string,
    { id?: unknown; error?: unknown } | undefined
  >;
  return new Map(
    prices.map(({ clientId }) => {
      const a = answer[clientId];
      if (typeof a?.id === 'string') return [clientId, null];
      return [clientId, typeof a?.error === 'string' ? a.error : 'The server did not confirm it.'];
    }),
  );
}

/** 0109: the price of an item's carton of another size ("CTN of 144"), per shop. Replaces the one before it. */
export async function setCartonPrice(input: {
  itemId: string;
  shopId: string;
  kind: 'retail' | 'wholesale';
  pack: number;
  pricePaise: number;
  clientId: string;
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('set_carton_price', {
    p_shop_id: input.shopId,
    p_item_id: input.itemId,
    p_kind: input.kind,
    p_pack: input.pack,
    p_price_paise: input.pricePaise,
    p_client_id: input.clientId,
  });
  if (error) {
    const m = friendly(error);
    throw classifyError(error) === 'user' ? new PriceRefusedError(m) : new Error(m);
  }
  if (!data) throw new Error('Price update did not return an id.');
  return data;
}
export type CartonPriceRow = {
  item_id: string;
  shop_id: string;
  kind: 'retail' | 'wholesale';
  unit_level: 1;
  pack: number;
  price_paise: number;
};
/** Every carton size price of the shop. One that cannot be read is an error, never a price left out silently. */
export async function listCartonPrices(shopId: string): Promise<CartonPriceRow[]> {
  const { data, error } = await everyPage((from, to) =>
    getSupabaseClient()
      .rpc('list_carton_prices', { p_shop_id: shopId })
      .order('item_id')
      .order('kind')
      .order('pack')
      .range(from, to),
  );
  if (error) throw new Error(friendly(error));
  return data.map((r) => {
    const row = {
      item_id: r.item_id,
      shop_id: shopId,
      kind: r.kind as 'retail' | 'wholesale',
      unit_level: 1 as const,
      pack: Number(r.pack),
      price_paise: Number(r.price_paise),
    };
    if (!(row.pack > 0) || !Number.isSafeInteger(row.price_paise) || row.price_paise <= 0)
      throw new Error('The carton prices could not be read.');
    return row;
  });
}

/** 0087: ask the server before a typed price is used. Never returns the cost. */
export type PriceCheck = 'ok' | 'has_price' | 'below_cost' | 'no_price';
export async function priceCheck(input: {
  shopId: string;
  itemId: string;
  kind: 'retail' | 'wholesale';
  unitLevel: 1 | 2 | 3;
  pricePaise: number;
}): Promise<PriceCheck> {
  const { data, error } = await getSupabaseClient().rpc('price_check', {
    p_shop_id: input.shopId,
    p_item_id: input.itemId,
    p_kind: input.kind,
    p_unit_level: input.unitLevel,
    p_price_paise: input.pricePaise,
  });
  if (error) throw new Error(friendly(error));
  if (data !== 'ok' && data !== 'has_price' && data !== 'below_cost' && data !== 'no_price')
    throw new Error('The server sent an unexpected price check.');
  return data;
}

export type PriceFlag = {
  id: string;
  sale_invoice_id: string;
  item_id: string;
  item_name: string;
  doc_no: string;
  unit_level: 1 | 2 | 3;
  unit_name: string | null;
  price_kind: 'retail' | 'wholesale';
  unit_price_paise: number;
  reason: 'staff_typed_price' | 'below_cost';
  created_by: string;
  created_at: string;
};
/** Owner/manager: flagged sale lines not yet checked ("To verify"), newest first. */
export async function listOpenPriceFlags(shopId: string): Promise<PriceFlag[]> {
  const { data, error } = await getSupabaseClient()
    .from('sale_price_flags')
    .select(
      'id,sale_invoice_id,item_id,item_name,doc_no,unit_level,unit_name,price_kind,unit_price_paise,reason,created_by,created_at',
    )
    .eq('shop_id', shopId)
    .is('verified_at', null)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(friendly(error));
  return (data ?? []) as PriceFlag[];
}
export async function verifyPriceFlag(
  id: string,
  saveAsPrice: boolean,
  clientId: string,
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('verify_price_flag', {
    p_flag_id: id,
    p_save_as_price: saveAsPrice,
    p_client_id: clientId,
  });
  if (error) throw new Error(friendly(error));
}
