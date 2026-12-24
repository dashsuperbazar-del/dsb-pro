import { getSupabaseClient } from './client';
import { classifyError, errorMessage } from './errors';
import type { PaymentMode } from './supplierPayments';

// The records behind the Day Book and Profit figures. Read-only, under the caller's row rules. Each list takes the
// same rows as the server's get_day_book (posted, stock close left out), so a list adds up to the figure above it:
// returns and refunds are lines of their own with a minus. Money stays text or bigint.

export type DayEntry = {
  id: string;
  /** Null when there is no name: a walk-in, a bill with no party, or a party since archived. */
  who: string | null;
  /** The bill or invoice number, the payment mode, or what an expense was for. */
  note: string;
  /** Signed: a return or a refund counts against its list. */
  paise: string;
  kind: 'bill' | 'sale' | 'return' | 'payment' | 'refund' | 'expense';
};
export type DayEntries = {
  bills: DayEntry[];
  sales: DayEntry[];
  paid: DayEntry[];
  received: DayEntry[];
  expenses: DayEntry[];
  /** A list reached its limit: it no longer adds up to the figure. */
  cut: boolean;
};
export const DAY_ROWS = 300;
const PAGE = 500;

const fail = (error: unknown): never => {
  throw new Error(errorMessage(classifyError(error), error));
};
const minus = (paise: string) => (/^0+$/.test(paise) ? paise : `-${paise}`);
type Named = { name: string } | null;
type Doc = { id: string; no: string | null; paise: string; who: Named };

export async function getDayEntries(shopId: string, day: string): Promise<DayEntries> {
  const db = getSupabaseClient();
  let cut = false;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- one reader for six tables
  async function read<T>(table: string, columns: string, status: string, more = (q: any) => q) {
    const q = db
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .from(table as any)
      .select(columns)
      .eq('shop_id', shopId)
      .eq('business_date', day)
      .eq('status', status);
    const { data, error } = await more(q)
      .order('created_at', { ascending: false })
      .order('id')
      .limit(DAY_ROWS);
    if (error) fail(error);
    const rows = (data ?? []) as T[];
    if (rows.length === DAY_ROWS) cut = true;
    return rows;
  }
  const doc = (no: string, who: string) => `id,no:${no},paise:total_paise::text,who:${who}(name)`;
  const [bills, billReturns, sales, saleReturns, payments, expenses] = await Promise.all([
    read<Doc>('purchase_bills', doc('bill_no', 'parties!purchase_bills_party_id_fkey'), 'POSTED'),
    read<Doc>('purchase_returns', doc('doc_no', 'parties'), 'POSTED'),
    read<Doc>(
      'sale_invoices',
      doc('doc_no', 'customers!sale_invoices_customer_id_fkey'),
      'FINALIZED',
      (q) => q.is('summary_kind', null),
    ),
    read<Doc>('sale_returns', doc('doc_no', 'customers'), 'POSTED'),
    read<{
      id: string;
      paise: string;
      mode: PaymentMode;
      reference: string | null;
      direction: 'in' | 'out';
      kind: 'party' | 'customer' | 'walkin';
      parties: Named;
      customers: Named;
    }>(
      'payments',
      'id,paise:amount_paise::text,mode,reference,direction,kind,parties(name),customers(name)',
      'POSTED',
    ),
    read<{ id: string; paise: string; category: string; description: string; mode: string }>(
      'expenses',
      'id,paise:amount_paise::text,category,description,mode',
      'POSTED',
    ),
  ]);
  const docs = (rows: Doc[], kind: 'bill' | 'sale' | 'return') =>
    rows.map((r) => ({
      id: r.id,
      who: r.who?.name ?? null,
      note: r.no ?? '',
      paise: kind === 'return' ? minus(r.paise) : r.paise,
      kind,
    }));
  const money = (party: boolean) =>
    payments
      .filter((p) => (p.kind === 'party') === party)
      .map((p) => {
        const refund = (p.direction === 'in') === party;
        return {
          id: p.id,
          who: p.parties?.name ?? p.customers?.name ?? null,
          note: [p.mode.toUpperCase(), p.reference].filter(Boolean).join(' · '),
          paise: refund ? minus(p.paise) : p.paise,
          kind: refund ? ('refund' as const) : ('payment' as const),
        };
      });
  return {
    bills: [...docs(bills, 'bill'), ...docs(billReturns, 'return')],
    sales: [...docs(sales, 'sale'), ...docs(saleReturns, 'return')],
    paid: money(true),
    received: money(false),
    expenses: expenses.map((e) => ({
      id: e.id,
      who: e.category,
      note: [e.mode.toUpperCase(), e.description === e.category ? '' : e.description]
        .filter(Boolean)
        .join(' · '),
      paise: e.paise,
      kind: 'expense' as const,
    })),
    cut,
  };
}

/** Posted expenses of the period added up by category, biggest first. */
export async function getExpensesByCategory(
  shopId: string,
  from: string,
  to: string,
): Promise<[category: string, paise: string][]> {
  const sums = new Map<string, bigint>();
  for (let at = 0; ; at += PAGE) {
    const { data, error } = await getSupabaseClient()
      .from('expenses')
      .select('category,paise:amount_paise::text')
      .eq('shop_id', shopId)
      .eq('status', 'POSTED')
      .gte('business_date', from)
      .lte('business_date', to)
      .order('id')
      .range(at, at + PAGE - 1);
    if (error) fail(error);
    const rows = (data ?? []) as unknown as { category: string; paise: string }[];
    for (const r of rows) sums.set(r.category, (sums.get(r.category) ?? 0n) + BigInt(r.paise));
    if (rows.length < PAGE) break;
  }
  return [...sums]
    .sort((a, b) => (a[1] === b[1] ? a[0].localeCompare(b[0]) : a[1] < b[1] ? 1 : -1))
    .map(([category, paise]) => [category, paise.toString()]);
}
