import { getSupabaseClient } from './client';
import { classifyError, errorMessage } from './errors';
import { isUuid, rpcOutcome, type WriteOutcome } from './outcomes';

// MIG 0110 billinggroup: several items of one price are billed as one ("Biscuits 5"). The group has no stock; its
// items keep their own, and a shelf count of all of them says which were sold and what is missing.
export type GroupItem = {
  id: string;
  name: string;
  /** What the split says is left, in the smallest unit. A guess until it is counted; all items together are right. */
  onHand: number;
  /** Of these, kept for online orders. */
  reserved: number;
  /** It left the group and is counted with it once more. */
  left: boolean;
  /** Taken by the group's bills since the last count, as split. */
  groupSold: number;
  /** The newest count written on a supplier's bill since the last count of the group. */
  count: {
    counted: number;
    at: string;
    /** That count with what came and went by name since. */
    forward: number;
    /** Sold by the group since that count: some of it may be this item. */
    soldSince: number;
  } | null;
};
export type ItemGroup = {
  id: string;
  name: string;
  unit1: string;
  unit2: string | null;
  conv1: number | null;
  lastCountAt: string | null;
  /** Archived, but an item that left it still has to be counted. */
  closed: boolean;
  items: GroupItem[];
};
export type GroupCountLine = {
  item_id: string;
  /** Stock the screen showed; the server refuses the count if it moved. */
  expected_base: number;
  counted_base: number;
  /** The figure is the one carried over from a bill, not counted now. */
  remembered?: true;
};
export type GroupCountResult = {
  stockCountId: string;
  saleInvoiceId: string | null;
  lost: number;
  found: number;
  items: { itemId: string; counted: number; lost: number; found: number; sold: number }[];
};

const plain = (message: string) => message.replace(/^DSB_[A-Z_]+: /, '');
const fail = (error: unknown) => new Error(plain(errorMessage(classifyError(error), error)));
const num = (v: unknown): number => {
  const n = typeof v === 'string' || typeof v === 'number' ? Number(v) : NaN;
  if (!Number.isFinite(n)) throw new Error('The billing groups could not be read.');
  return n;
};

export async function getGroupStock(shopId: string): Promise<ItemGroup[]> {
  const { data, error } = await getSupabaseClient().rpc('get_group_stock', { p_shop_id: shopId });
  if (error) throw fail(error);
  type Raw = {
    id: string;
    name: string;
    unit1: string;
    unit2: string | null;
    conv1: number | null;
    lastCountAt: string | null;
    closed: boolean;
    items: {
      id: string;
      name: string;
      left: boolean;
      onHandBase: string;
      reservedBase: string;
      groupSoldBase: string;
      count: {
        countedBase: string;
        at: string;
        forwardBase: string;
        soldSinceBase: string;
      } | null;
    }[];
  };
  const groups = (data as { groups?: Raw[] } | null)?.groups;
  if (!Array.isArray(groups)) throw new Error('The billing groups could not be read.');
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    unit1: g.unit1,
    unit2: g.unit2,
    conv1: g.conv1 === null ? null : num(g.conv1),
    lastCountAt: g.lastCountAt,
    closed: g.closed,
    items: g.items.map((i) => ({
      id: i.id,
      name: i.name,
      left: i.left,
      onHand: num(i.onHandBase),
      reserved: num(i.reservedBase),
      groupSold: num(i.groupSoldBase),
      count: i.count && {
        counted: num(i.count.countedBase),
        at: i.count.at,
        forward: num(i.count.forwardBase),
        soldSince: num(i.count.soldSinceBase),
      },
    })),
  }));
}

/** Makes a group from an item and puts that item in it. newId and clientId stay the same on a retry. */
export function createBillingGroup(input: {
  shopId: string;
  itemId: string;
  name: string;
  packUnit: string | null;
  packQty: number | null;
  prices: { kind: 'retail' | 'wholesale'; level: 1 | 2; pricePaise: number }[];
  newId: string;
  clientId: string;
}): Promise<WriteOutcome<string>> {
  return rpcOutcome(
    'create_billing_group',
    {
      p_shop_id: input.shopId,
      p_item_id: input.itemId,
      p_name: input.name.trim(),
      p_pack_unit: input.packUnit,
      p_pack_qty: input.packQty,
      p_prices: input.prices,
      p_new_id: input.newId,
      p_client_id: input.clientId,
    },
    (data) => {
      const id = (data as { groupId?: unknown } | null)?.groupId;
      return isUuid(id) ? id : null;
    },
  );
}

/** Puts an item in a group or, with groupId null, takes it out. Sending it twice changes nothing. */
export async function setItemGroup(
  shopId: string,
  itemId: string,
  groupId: string | null,
  takePrice = false,
): Promise<{ pricesChanged: number }> {
  const { data, error } = await getSupabaseClient().rpc('set_item_group', {
    p_shop_id: shopId,
    p_item_id: itemId,
    p_group_id: groupId as string,
    p_take_price: takePrice,
  });
  if (error) {
    const e = fail(error);
    // The one refusal with an answer: "take the group's price".
    if (/^DSB_GROUP_PRICE/.test((error as { message?: string }).message ?? ''))
      e.name = 'GroupPriceError';
    throw e;
  }
  return {
    pricesChanged: Number((data as { pricesChanged?: unknown } | null)?.pricesChanged ?? 0),
  };
}

/** Idempotent on clientId: a retry returns the first count, never a second one. */
export async function postGroupCount(input: {
  shopId: string;
  groupId: string;
  lines: GroupCountLine[];
  /** Of what is missing: sold without a bill, for this much. */
  soldBase: number;
  soldPaise: number;
  notes: string;
  clientId: string;
}): Promise<WriteOutcome<GroupCountResult>> {
  const out = await rpcOutcome(
    'post_group_count',
    {
      p_shop_id: input.shopId,
      p_group_id: input.groupId,
      p_lines: input.lines,
      p_sold_base: input.soldBase,
      p_sold_paise: input.soldPaise,
      p_notes: input.notes,
      p_client_id: input.clientId,
    },
    (data): GroupCountResult | null => {
      const d = data as Record<string, unknown> | null;
      if (!d || !isUuid(d.stockCountId) || !Array.isArray(d.items)) return null;
      return {
        stockCountId: d.stockCountId,
        saleInvoiceId: isUuid(d.saleInvoiceId) ? d.saleInvoiceId : null,
        lost: Number(d.lostBase),
        found: Number(d.foundBase),
        items: (d.items as Record<string, unknown>[]).map((i) => ({
          itemId: String(i.itemId),
          counted: Number(i.countedBase),
          lost: Number(i.lostBase),
          found: Number(i.foundBase),
          sold: Number(i.soldBase),
        })),
      };
    },
  );
  return out.kind === 'rejected' ? { ...out, message: plain(out.message) } : out;
}
