import { getSupabaseClient } from './client';
import { classifyError, errorMessage } from './errors';
import type { PaymentMode } from './supplierPayments';

// Reads for the Daily Ledger page. Read-only, under the caller's row rules: a role that may not see supplier payments
// gets none. Money stays text; nothing here is a balance (balances come from the server's own ledger functions).

export type LedgerDirection = 'out' | 'in' | 'both';
export type LedgerPayment = {
  id: string;
  business_date: string;
  created_at: string;
  amount_paise: string;
  mode: PaymentMode;
  reference: string | null;
  direction: 'in' | 'out';
  kind: 'party' | 'customer' | 'walkin';
  party_id: string | null;
  customer_id: string | null;
  /** Null for a walk-in, and for a supplier or customer since archived. */
  who: string | null;
};
export const LEDGER_PAGE = 30;

const fail = (error: unknown): never => {
  throw new Error(errorMessage(classifyError(error), error));
};

/** Posted payments of the shop, newest day first, one page at a time. `from` null = since the beginning. */
export async function listLedgerPayments(input: {
  shopId: string;
  from: string | null;
  direction: LedgerDirection;
  offset?: number;
}): Promise<{ rows: LedgerPayment[]; more: boolean }> {
  const offset = input.offset ?? 0;
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error('Invalid payment page.');
  let q = getSupabaseClient()
    .from('payments')
    .select(
      'id,business_date,created_at,amount_paise::text,mode,reference,direction,kind,party_id,customer_id,parties(name),customers(name)',
    )
    .eq('shop_id', input.shopId)
    .eq('status', 'POSTED')
    .is('deleted_at', null);
  if (input.from) q = q.gte('business_date', input.from);
  if (input.direction !== 'both') q = q.eq('direction', input.direction);
  // One row more than a page: its presence is what says there is another page.
  const { data, error } = await q
    .order('business_date', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id')
    .range(offset, offset + LEDGER_PAGE);
  if (error) fail(error);
  type Row = Omit<LedgerPayment, 'who'> & {
    parties: { name: string } | null;
    customers: { name: string } | null;
  };
  const rows = ((data ?? []) as unknown as Row[]).map(({ parties, customers, ...p }) => ({
    ...p,
    who: parties?.name ?? customers?.name ?? null,
  }));
  return { rows: rows.slice(0, LEDGER_PAGE), more: rows.length > LEDGER_PAGE };
}

const LAST_PAID_ROWS = 500; // below the server's row cap, so a full page really means "there may be older ones"
/**
 * When each supplier was last paid. `since` is null when every payment was read, so a supplier not in `last` was never
 * paid; otherwise all that is known of a missing supplier is: not since that date.
 */
export async function listLastSupplierPayments(
  shopId: string,
): Promise<{ last: Map<string, string>; since: string | null }> {
  const { data, error } = await getSupabaseClient()
    .from('payments')
    .select('party_id,business_date')
    .eq('shop_id', shopId)
    .eq('kind', 'party')
    .eq('direction', 'out')
    .eq('status', 'POSTED')
    .is('deleted_at', null)
    .order('business_date', { ascending: false })
    .order('id')
    .limit(LAST_PAID_ROWS);
  if (error) fail(error);
  const rows = (data ?? []) as { party_id: string | null; business_date: string }[];
  const last = new Map<string, string>();
  for (const r of rows)
    if (r.party_id && !last.has(r.party_id)) last.set(r.party_id, r.business_date);
  return {
    last,
    since: rows.length < LAST_PAID_ROWS ? null : rows[rows.length - 1]!.business_date,
  };
}
