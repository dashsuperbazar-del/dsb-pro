import { getSupabaseClient } from './client';
import { classifyError, errorMessage } from './errors';
import { deleteItemImage, putItemImage } from './itemImageStorage';

export type Item = {
  id: string;
  name: string;
  sku: string | null;
  unit1: string;
  unit2: string | null;
  unit3: string | null;
  conv1: number | null;
  conv2: number | null;
  tax_rate_bp: number;
  min_stock: number;
  image_path: string | null;
  /** A billing group (0110): billed like an item, has no stock of its own. */
  is_group?: boolean;
  /** The billing group this item is in. */
  group_id?: string | null;
  /** The group it left and is not counted since. */
  left_group_id?: string | null;
};
export type Party = {
  id: string;
  name: string;
  phone: string | null;
  gstin: string | null;
  address?: string | null;
};
export type StockRow = {
  tenant_id: string;
  shop_id: string;
  item_id: string;
  qty_base: number;
  /** Changes with every stock movement, even one that brings the figure back to the same number. */
  updated_at?: number;
};
export type PurchaseLine = {
  itemId: string;
  unitLevel: 1 | 2 | 3;
  qty: string | number;
  unitPricePaise: number;
};
export type ItemBarcode = { id: string; item_id: string; barcode: string; unit_level: 1 | 2 | 3 };

const friendly = (error: unknown) => errorMessage(classifyError(error), error);
function must<T>(value: T | null, error: unknown): T {
  if (error) throw new Error(friendly(error));
  if (value === null) throw new Error('Expected data was not returned.');
  return value;
}

const READ_PAGE_SIZE = 1000;
export async function collectPaginatedRows<T>(
  readPage: (from: number, to: number) => Promise<T[]>,
  pageSize = READ_PAGE_SIZE,
): Promise<T[]> {
  if (!Number.isInteger(pageSize) || pageSize <= 0)
    throw new Error('Page size must be a positive integer.');
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const page = await readPage(from, from + pageSize - 1);
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

// True when the shop has at least one item. One row only (RLS-scoped), never the whole catalogue.
export async function hasAnyItem(): Promise<boolean> {
  const { data, error } = await getSupabaseClient().from('items').select('id').limit(1);
  if (error) throw new Error(friendly(error));
  return (data ?? []).length > 0;
}
export async function listItems(): Promise<Item[]> {
  const client = getSupabaseClient();
  return collectPaginatedRows<Item>(async (from, to) => {
    const { data, error } = await client
      .from('items')
      .select(
        'id,name,sku,unit1,unit2,unit3,conv1,conv2,tax_rate_bp,min_stock,image_path,is_group,group_id,left_group_id',
      )
      // Owners/managers also match the write policy, which does not hide archived rows.
      .is('deleted_at', null)
      .order('name')
      .order('id')
      .range(from, to);
    if (error) throw new Error(friendly(error));
    return (data ?? []) as Item[];
  });
}
export async function listParties(): Promise<Party[]> {
  const { data, error } = await getSupabaseClient()
    .from('parties')
    .select('id,name,phone,gstin,address')
    .order('name');
  if (error) throw new Error(friendly(error));
  return (data ?? []) as Party[];
}
/** Plain words for DSB_ITEM_NAME_TAKEN: an item with this name (other units, or 2+ same-name items) exists.
 * Same name + different units is refused (owner decision, 25 Oct): the user picks it or names this one apart. */
export function itemNameTakenMessage(name: string): string {
  const n = name.trim();
  return `An item called “${n}” already exists with different units, so it was not created. Choose that item, or give this one a distinct name (for example “Sugar 50kg bag” next to “Sugar”).`;
}
/**
 * Online item create (0073): through create_item_v2, the same locked RPC the offline sync uses, so online
 * and offline creates of one name are serialised and follow one rule: exactly one same-name item with the
 * same units is returned (mapped=true, nothing written); any other same-name item is DSB_ITEM_NAME_TAKEN.
 * The client id doubles as the item id, so retrying the same create is an exact replay (same item).
 */
export async function createItem(input: {
  tenantId: string;
  name: string;
  sku?: string;
  unit1: string;
  unit2?: string;
  unit3?: string;
  conv1?: number;
  conv2?: number;
  taxRateBp?: number;
  clientId: string;
}): Promise<Item & { mapped: boolean }> {
  const sb = getSupabaseClient();
  const { data, error } = await sb.rpc('create_item_v2', {
    p_item_id: input.clientId,
    p_client_id: input.clientId,
    p_item: {
      name: input.name,
      sku: input.sku ?? null,
      unit1: input.unit1,
      unit2: input.unit2 ?? null,
      unit3: input.unit3 ?? null,
      conv1: input.conv1 ?? null,
      conv2: input.conv2 ?? null,
      tax_rate_bp: input.taxRateBp ?? 0,
    },
  });
  if (error) {
    const raw = (error as { message?: unknown }).message;
    if (typeof raw === 'string' && raw.includes('DSB_ITEM_NAME_TAKEN'))
      throw new Error(itemNameTakenMessage(input.name));
    throw new Error(friendly(error));
  }
  const r = data as Record<string, unknown> | null;
  const itemId = typeof r?.itemId === 'string' ? r.itemId : '';
  const mapped = r?.mapped === true;
  if (
    !r ||
    !itemId ||
    r.requestedItemId !== input.clientId ||
    (!mapped && itemId !== input.clientId)
  )
    throw new Error('Item create returned an unexpected answer. Check Stock before trying again.');
  const read = await sb.from('items').select().eq('id', itemId).single();
  return { ...(must(read.data, read.error) as Item), mapped };
}
export type ItemChanges = Partial<
  Record<'name' | 'unit1' | 'unit2' | 'unit3' | 'conv1' | 'conv2', string | null>
>;
export type ItemEditCode = 'in_use' | 'relabel' | 'refused' | 'unknown';
/** Why the server did not make an edit, for the screens that offer another way. */
export class ItemEditError extends Error {
  /** in_use: it has stock or bills. relabel: needs a clear yes. refused: nothing was saved. unknown: this or an earlier
   * try may have been saved; only the same edit with the same id may be sent again. */
  readonly code: ItemEditCode;
  constructor(code: ItemEditCode, message: string) {
    super(message);
    this.code = code;
  }
}
/** replaced: `item` is a new one in the place of the wrong one, which is archived with its sale prices. */
export type ItemEdit = { item: Item; replaced: boolean; pricesLeft: number };
/**
 * Corrects an item's name, unit names or pack size (0106). An item's pack never changes: the corrected item is made
 * under `newId` and the wrong one archived in the same step. Only the changed fields are sent, so an old phone never
 * puts old units back. Sending the same edit with the same id again changes nothing more.
 */
export async function updateItem(
  itemId: string,
  changes: ItemChanges,
  newId: string,
  relabel = false,
): Promise<ItemEdit> {
  const sb = getSupabaseClient();
  const { data, error } = await sb.rpc('update_item', {
    p_item_id: itemId,
    p_changes: changes,
    p_relabel: relabel,
    p_new_id: newId,
    p_client_id: newId,
  });
  if (error) {
    const raw = String((error as { message?: unknown }).message ?? '');
    const code: ItemEditCode = raw.includes('DSB_ITEM_IN_USE')
      ? 'in_use'
      : raw.includes('DSB_ITEM_RELABEL')
        ? 'relabel'
        : /DSB_(ITEM_|INVALID_ITEM)/.test(raw) // asked after the id was looked up: no try was saved
          ? 'refused'
          : 'unknown';
    const taken = /DSB_ITEM_NAME_TAKEN: an item called (.*) already exists/.exec(raw);
    throw new ItemEditError(
      code,
      taken
        ? `“${taken[1]}” already exists. Give this item another name.`
        : raw.includes('DSB_')
          ? raw.replace(/^.*?DSB_[A-Z_]+: /, '').replace(/^./, (c) => c.toUpperCase()) + '.'
          : friendly(error),
    );
  }
  const answer = data as { itemId?: unknown; replaced?: unknown; pricesLeft?: unknown } | null;
  const replaced = answer?.replaced === true;
  if (answer?.itemId !== (replaced ? newId : itemId))
    throw new ItemEditError(
      'unknown',
      'The item edit returned an unexpected answer. Check the item before going on.',
    );
  const read = await sb
    .from('items')
    .select()
    .eq('id', replaced ? newId : itemId)
    .single();
  if (read.error || !read.data)
    throw new ItemEditError('unknown', `The item is saved, but not read back. Try again.`);
  return { item: read.data as Item, replaced, pricesLeft: Number(answer.pricesLeft) || 0 };
}
export async function setItemMinStock(itemId: string, minStock: number): Promise<Item> {
  if (!Number.isFinite(minStock) || minStock < 0)
    throw new Error('Minimum stock must be zero or more.');
  const { data, error } = await getSupabaseClient()
    .from('items')
    .update({ min_stock: minStock })
    .eq('id', itemId)
    .select()
    .single();
  return must(data, error) as Item;
}
/** salepricing (0065): item GST % in basis points (0..10000), owner/manager only, server-side and audited. */
export async function setItemTaxRate(itemId: string, taxRateBp: number): Promise<number> {
  if (!Number.isSafeInteger(taxRateBp) || taxRateBp < 0 || taxRateBp > 10000)
    throw new Error('Enter a GST rate from 0 to 100%.');
  const { data, error } = await getSupabaseClient().rpc('set_item_tax_rate', {
    p_item_id: itemId,
    p_tax_rate_bp: taxRateBp,
  });
  if (error) throw new Error(friendly(error));
  if (typeof data !== 'number') throw new Error('GST rate update did not return the rate.');
  return data;
}
export async function addItemBarcode(input: {
  tenantId: string;
  itemId: string;
  barcode: string;
  unitLevel: 1 | 2 | 3;
  clientId: string;
}): Promise<ItemBarcode> {
  const barcode = input.barcode.trim();
  if (!barcode) throw new Error('Barcode is required.');
  const { data, error } = await getSupabaseClient()
    .from('item_barcodes')
    .insert({
      tenant_id: input.tenantId,
      item_id: input.itemId,
      barcode,
      unit_level: input.unitLevel,
      client_id: input.clientId,
    })
    .select('id,item_id,barcode,unit_level')
    .single();
  return must(data, error) as ItemBarcode;
}
export async function listItemBarcodes(itemId: string): Promise<ItemBarcode[]> {
  const { data, error } = await getSupabaseClient()
    .from('item_barcodes')
    .select('id,item_id,barcode,unit_level')
    .eq('item_id', itemId)
    .is('deleted_at', null)
    .order('barcode');
  if (error) throw new Error(friendly(error));
  return (data ?? []) as ItemBarcode[];
}
export async function findItemByBarcode(barcode: string): Promise<ItemBarcode | null> {
  const { data, error } = await getSupabaseClient()
    .from('item_barcodes')
    .select('id,item_id,barcode,unit_level')
    .eq('barcode', barcode.trim())
    .maybeSingle();
  if (error) throw new Error(friendly(error));
  return data as ItemBarcode | null;
}
export async function createParty(input: {
  tenantId: string;
  name: string;
  phone?: string;
  gstin?: string;
  clientId: string;
}): Promise<Party> {
  const { data, error } = await getSupabaseClient()
    .from('parties')
    .insert({
      tenant_id: input.tenantId,
      name: input.name,
      phone: input.phone ?? null,
      gstin: input.gstin ?? null,
      client_id: input.clientId,
    })
    .select()
    .single();
  return must(data, error) as Party;
}
// Paginated: a plain select is cut at the server row cap, silently reading missing stock as 0 (K10 review).
export async function listStock(shopId: string): Promise<StockRow[]> {
  const client = getSupabaseClient();
  return collectPaginatedRows<StockRow>(async (from, to) => {
    const { data, error } = await client
      .from('stock_current')
      .select('tenant_id,shop_id,item_id,qty_base,updated_at')
      .eq('shop_id', shopId)
      .order('item_id')
      .range(from, to);
    if (error) throw new Error(friendly(error));
    return (data ?? []) as StockRow[];
  });
}
/** On-hand of a few items straight from the server; an item with no row was never stocked. Display only. */
export async function listStockOf(shopId: string, itemIds: string[]): Promise<StockRow[]> {
  const out: StockRow[] = [];
  for (let i = 0; i < itemIds.length; i += 100) {
    const { data, error } = await getSupabaseClient()
      .from('stock_current')
      .select('tenant_id,shop_id,item_id,qty_base,updated_at')
      .eq('shop_id', shopId)
      .in('item_id', itemIds.slice(i, i + 100));
    if (error) throw new Error(friendly(error));
    out.push(...((data ?? []) as StockRow[]));
  }
  return out;
}
// N1: only below-zero rows, filtered by the server (no row cap issue on large catalogs).
export async function listBelowZeroStock(shopId: string): Promise<StockRow[]> {
  const client = getSupabaseClient();
  return collectPaginatedRows<StockRow>(async (from, to) => {
    const { data, error } = await client
      .from('stock_current')
      .select('tenant_id,shop_id,item_id,qty_base')
      .eq('shop_id', shopId)
      .lt('qty_base', 0)
      .order('item_id')
      .range(from, to);
    if (error) throw new Error(friendly(error));
    return (data ?? []) as StockRow[];
  });
}
export async function getShopBusinessDate(shopId: string): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('shop_business_date', {
    p_shop_id: shopId,
  });
  return must(data, error) as string;
}
export async function postPurchase(input: {
  shopId: string;
  partyId?: string;
  billNo?: string;
  businessDate: string;
  discountPaise?: number;
  extraChargesPaise?: number;
  clientId: string;
  lines: PurchaseLine[];
  billImagePath?: string;
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('post_purchase', {
    p_shop_id: input.shopId,
    p_party_id: input.partyId ?? null,
    p_bill_no: input.billNo ?? null,
    p_business_date: input.businessDate,
    p_discount_paise: input.discountPaise ?? 0,
    p_extra_charges_paise: input.extraChargesPaise ?? 0,
    p_client_id: input.clientId,
    p_lines: input.lines.map((l) => ({
      item_id: l.itemId,
      unit_level: l.unitLevel,
      qty: l.qty,
      unit_price_paise: l.unitPricePaise,
    })),
    p_bill_image_path: input.billImagePath ?? null,
  });
  return must(data, error) as string;
}
export async function voidPurchase(purchaseId: string, clientId: string): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('void_purchase', {
    p_purchase_id: purchaseId,
    p_client_id: clientId,
  });
  return must(data, error) as string;
}
export async function archiveMaster(
  table: 'categories' | 'parties' | 'items',
  id: string,
): Promise<void> {
  const { error } = await getSupabaseClient().rpc('archive_master', { p_table: table, p_id: id });
  if (error) throw new Error(friendly(error));
}

export async function uploadItemImage(
  tenantId: string,
  itemId: string,
  file: Blob,
): Promise<string> {
  if (file.size > 150 * 1024) throw new Error('Compressed item image must be 150 KB or smaller.');
  const path = `${tenantId}/items/${itemId}/${Date.now()}.webp`;
  await putItemImage(path, file);
  return path;
}
export async function purgeItemImage(path: string): Promise<void> {
  await deleteItemImage(path);
}

export type ArchivedItem = { id: string; name: string };
/** Archived items (only rows the caller may manage are visible: owners/managers). */
export async function listArchivedItems(): Promise<ArchivedItem[]> {
  const { data, error } = await getSupabaseClient()
    .from('items')
    .select('id,name')
    .not('deleted_at', 'is', null)
    .order('name')
    .limit(500);
  if (error) throw new Error(friendly(error));
  return (data ?? []) as ArchivedItem[];
}
/** Restore an archived item (migration 0084). Refused when an active item already uses the name. */
export async function restoreItem(itemId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('restore_item', { p_item_id: itemId });
  if (error) {
    const m = error.message ?? '';
    const taken = /DSB_ITEM_NAME_TAKEN: (.*)/.exec(m);
    throw new Error(taken ? taken[1] : friendly(error));
  }
}
