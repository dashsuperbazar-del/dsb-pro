import { getSupabaseClient } from './client';
import { classifyError, errorMessage } from './errors';

// K7 (mig 0091): expiry per purchase line. Metadata only: never read by stock, cost or profit.
const friendly = (error: unknown) => errorMessage(classifyError(error), error);

export async function listExpiryMarks(lineIds: string[]): Promise<Record<string, string>> {
  if (!lineIds.length) return {};
  const { data, error } = await getSupabaseClient()
    .from('item_expiry_marks')
    .select('purchase_bill_item_id,expiry_date')
    .in('purchase_bill_item_id', lineIds);
  if (error) throw new Error(friendly(error));
  return Object.fromEntries(
    (data ?? []).map((r) => [r.purchase_bill_item_id as string, r.expiry_date as string]),
  );
}

export async function setPurchaseLineExpiry(lineId: string, expiry: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('set_purchase_line_expiry', {
    p_line_id: lineId,
    p_expiry: expiry,
    p_client_id: crypto.randomUUID(),
  });
  if (error) throw new Error(friendly(error));
}

export type NearExpiryRow = {
  item_id: string;
  item_name: string;
  expiry_date: string;
  days_left: number;
  bill_date: string;
  bill_no: string | null;
  line_qty: number;
  unit_name: string;
  on_hand: number;
};
export async function getNearExpiry(shopId: string, days = 30): Promise<NearExpiryRow[]> {
  const { data, error } = await getSupabaseClient().rpc('get_near_expiry', {
    p_shop_id: shopId,
    p_days: days,
  });
  if (error) throw new Error(friendly(error));
  return (data ?? []) as NearExpiryRow[];
}
