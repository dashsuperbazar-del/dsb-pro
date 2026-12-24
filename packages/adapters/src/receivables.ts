import { getSupabaseClient } from './client';
import { classifyError, errorMessage } from './errors';

export type CustomerOutstandingInvoice = {
  sale_invoice_id: string;
  customer_id: string;
  doc_no: string;
  business_date: string;
  total_paise: number;
  allocated_paise: number;
  outstanding_paise: number;
};

export async function listCustomerOutstandingInvoices(
  customerId: string,
): Promise<CustomerOutstandingInvoice[]> {
  const { data, error } = await getSupabaseClient()
    .from('customer_invoice_outstanding')
    .select(
      'sale_invoice_id,customer_id,doc_no,business_date,total_paise,allocated_paise,outstanding_paise',
    )
    .eq('customer_id', customerId)
    .order('business_date', { ascending: true });
  if (error) throw new Error(errorMessage(classifyError(error), error));
  return (data ?? []) as CustomerOutstandingInvoice[];
}

/** What is still due on each of these invoices, in paise. The server lists only invoices with something due: the rest are '0'. */
export async function listSaleDues(saleIds: string[]): Promise<Map<string, string>> {
  const out = new Map(saleIds.map((id) => [id, '0']));
  for (let i = 0; i < saleIds.length; i += 100) {
    const { data, error } = await getSupabaseClient()
      .from('customer_invoice_outstanding')
      .select('sale_invoice_id,outstanding_paise::text')
      .in('sale_invoice_id', saleIds.slice(i, i + 100));
    if (error) throw new Error(errorMessage(classifyError(error), error));
    for (const r of (data ?? []) as unknown as {
      sale_invoice_id: string;
      outstanding_paise: string;
    }[])
      out.set(r.sale_invoice_id, r.outstanding_paise);
  }
  return out;
}
