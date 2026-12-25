import { getSupabaseClient } from './client';
import { classifyError, errorMessage } from './errors';

// I08: an item's recent purchase costs (old DSB price chart). Read-only; voided bills are left out.
export type ItemPurchasePrice = {
  billId: string;
  lineNo: number;
  createdAt: string;
  businessDate: string;
  partyId: string | null;
  unitName: string;
  unitLevel: number;
  qty: number;
  baseQty: number;
  /** The rate as typed on the bill: without the line's own discount and GST. */
  unitPricePaise: number;
  lineTotalPaise: number;
  /** What one bought unit cost: line total ÷ quantity, so the line's discount and GST count (paise, not rounded). */
  costPaise: number;
};

/**
 * Not rounded: a paisa lost here would be multiplied by the pack size. The screens round it at the unit they show.
 * Bill-level discount, charges and round-off are not in it; nothing is stored or posted from it.
 */
const unitCost = (lineTotalPaise: number, qty: number) => (qty > 0 ? lineTotalPaise / qty : 0);

const fail = () => new Error('The server sent an unexpected price history. Nothing is shown.');
const num = (v: unknown) => {
  const n = typeof v === 'string' ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw fail();
  return n;
};

export async function listItemPurchasePrices(
  shopId: string,
  itemId: string,
  limit = 20,
): Promise<ItemPurchasePrice[]> {
  const client = getSupabaseClient();
  const lines = await client
    .from('purchase_bill_items')
    .select(
      'purchase_bill_id,line_no,unit_level,unit_name_snapshot,qty,base_qty,unit_price_paise,line_total_paise,created_at',
    )
    .eq('shop_id', shopId)
    .eq('item_id', itemId)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    // Over-fetch: voided bills' lines are dropped below and must not use up the limit.
    .limit(limit * 3);
  if (lines.error) throw new Error(errorMessage(classifyError(lines.error), lines.error));
  if (!Array.isArray(lines.data)) throw fail();
  const ids = [...new Set(lines.data.map((l) => l.purchase_bill_id as string))];
  if (!ids.length) return [];
  const bills = await client
    .from('purchase_bills')
    .select('id,business_date,status,party_id')
    .in('id', ids);
  if (bills.error) throw new Error(errorMessage(classifyError(bills.error), bills.error));
  if (!Array.isArray(bills.data)) throw fail();
  const byId = new Map(bills.data.map((b) => [b.id as string, b]));
  const out: ItemPurchasePrice[] = [];
  for (const l of lines.data) {
    const bill = byId.get(l.purchase_bill_id as string);
    // A bill we cannot see (other shop, permissions) or a voided one is not part of the history.
    if (!bill || bill.status !== 'POSTED') continue;
    if (typeof bill.business_date !== 'string' || typeof l.unit_name_snapshot !== 'string')
      throw fail();
    out.push({
      billId: l.purchase_bill_id as string,
      lineNo: num(l.line_no),
      createdAt: String(l.created_at),
      businessDate: bill.business_date,
      partyId: (bill.party_id as string | null) ?? null,
      unitName: l.unit_name_snapshot,
      unitLevel: num(l.unit_level),
      qty: num(l.qty),
      baseQty: num(l.base_qty),
      unitPricePaise: num(l.unit_price_paise),
      lineTotalPaise: num(l.line_total_paise),
      costPaise: unitCost(num(l.line_total_paise), num(l.qty)),
    });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Price Desk: the LAST posted purchase cost of every item in the shop (newest line wins; voided bills skipped).
 * Purchases do not maintain the `cost_last` price row, so "last buy cost" is read from the bills themselves.
 */
export async function listLastPurchaseCosts(
  shopId: string,
): Promise<
  Array<{ itemId: string; unitLevel: number; costPaise: number; per: number; createdAt: string }>
> {
  const client = getSupabaseClient();
  const lines: Array<Record<string, unknown>> = [];
  for (let from = 0; ; from += 1000) {
    const r = await client
      .from('purchase_bill_items')
      .select(
        'item_id,purchase_bill_id,unit_level,qty,base_qty,line_total_paise,created_at,line_no',
      )
      .eq('shop_id', shopId)
      .is('deleted_at', null)
      .gt('line_total_paise', 0) // free (bonus) lines are not a cost
      .order('created_at', { ascending: false })
      .order('line_no', { ascending: false })
      .order('id')
      .range(from, from + 999);
    if (r.error) throw new Error(errorMessage(classifyError(r.error), r.error));
    if (!Array.isArray(r.data)) throw fail();
    lines.push(...r.data);
    if (r.data.length < 1000) break;
  }
  const ids = [...new Set(lines.map((l) => l.purchase_bill_id as string))];
  const posted = new Map<string, string>(); // bill id -> business_date
  for (let i = 0; i < ids.length; i += 100) {
    const b = await client
      .from('purchase_bills')
      .select('id,status,business_date')
      .in('id', ids.slice(i, i + 100));
    if (b.error) throw new Error(errorMessage(classifyError(b.error), b.error));
    if (!Array.isArray(b.data)) throw fail();
    for (const bill of b.data)
      if (bill.status === 'POSTED') posted.set(bill.id as string, String(bill.business_date));
  }
  const out = new Map<
    string,
    { itemId: string; unitLevel: number; costPaise: number; per: number; createdAt: string }
  >();
  // Same order as the server's cost: bill date, then line time, then line number (newest first).
  const date = (l: Record<string, unknown>) => posted.get(l.purchase_bill_id as string) ?? '';
  lines.sort(
    (a, b) =>
      date(b).localeCompare(date(a)) ||
      String(b.created_at).localeCompare(String(a.created_at)) ||
      num(b.line_no) - num(a.line_no),
  );
  for (const l of lines) {
    const itemId = l.item_id as string;
    if (out.has(itemId) || !posted.has(l.purchase_bill_id as string)) continue;
    out.set(itemId, {
      itemId,
      unitLevel: num(l.unit_level),
      costPaise: unitCost(num(l.line_total_paise), num(l.qty)),
      per: num(l.base_qty) / num(l.qty),
      createdAt: String(l.created_at),
    });
  }
  return [...out.values()];
}

export type LastPurchase = {
  itemId: string;
  partyId: string | null;
  partyName: string | null;
  businessDate: string;
  unitLevel: number;
  /** What one bought unit cost: line total ÷ quantity, so the line's discount and GST count (paise, not rounded). */
  costPaise: number;
  /** Smallest units in one bought unit on that bill (a carton of 144 when the item's own is 120). */
  per: number;
};
/**
 * The newest posted purchase of each given item (the rows on screen), in few small reads. Voided bills and free
 * lines are skipped. An item that was never bought has no entry.
 */
export async function listLastPurchases(
  shopId: string,
  itemIds: string[],
): Promise<Map<string, LastPurchase>> {
  const out = new Map<string, LastPurchase & { sort: string }>();
  let ask = [...new Set(itemIds)];
  // One item bought very often can fill the 1,000-row answer: the items not seen yet are asked again.
  for (let round = 0; ask.length && round < 4; round++) {
    const r = await getSupabaseClient()
      .from('purchase_bill_items')
      .select(
        'item_id,line_no,unit_level,qty,base_qty,line_total_paise,created_at,bill:purchase_bills!purchase_items_bill_same_tenant_fk!inner(status,business_date,party:parties!purchase_bills_party_id_fkey(id,name))',
      )
      .eq('shop_id', shopId)
      .in('item_id', ask)
      .eq('bill.status', 'POSTED')
      .is('deleted_at', null)
      .gt('line_total_paise', 0)
      .order('created_at', { ascending: false })
      .limit(1000);
    if (r.error) throw new Error(errorMessage(classifyError(r.error), r.error));
    if (!Array.isArray(r.data)) throw fail();
    type Bill = {
      business_date: string;
      party: { id: string; name: string } | null;
    };
    for (const l of r.data) {
      const bill = l.bill as unknown as Bill | null;
      if (!bill || typeof bill.business_date !== 'string') throw fail();
      // Same order as the server's cost: bill date, then line time, then line number.
      const sort = `${bill.business_date}|${String(l.created_at)}|${String(l.line_no).padStart(5, '0')}`;
      const seen = out.get(l.item_id as string);
      if (seen && seen.sort >= sort) continue;
      out.set(l.item_id as string, {
        itemId: l.item_id as string,
        partyId: bill.party?.id ?? null,
        partyName: bill.party?.name ?? null,
        businessDate: bill.business_date,
        unitLevel: num(l.unit_level),
        costPaise: unitCost(num(l.line_total_paise), num(l.qty)),
        per: num(l.base_qty) / num(l.qty),
        sort,
      });
    }
    if (r.data.length < 1000) break;
    ask = ask.filter((id) => !out.has(id));
  }
  return out;
}
