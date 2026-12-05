import { getSupabaseClient } from './client';
import { classifyError, errorMessage } from './errors';

// K8 (mig 0092): GSTR-1 source lines and filed months. Read-only except mark-filed (owner).
const friendly = (error: unknown) => errorMessage(classifyError(error), error);

export type Gstr1Line = {
  kind: 'sale' | 'credit_note' | 'void_invoice' | 'void_credit_note';
  doc_id: string;
  doc_no: string | null;
  business_date: string;
  buyer_gstin: string | null;
  buyer_name: string | null;
  orig_doc_no: string | null;
  orig_date: string | null;
  hsn: string | null;
  unit_name: string | null;
  qty: number;
  rate_bp: number;
  taxable_paise: number;
  tax_paise: number;
  doc_total_paise: number;
};

export type Gstr1Filing = {
  period: string;
  filed_at: string;
  taxable_paise: number;
  tax_paise: number;
  changed: boolean;
  now_taxable_paise: number;
  now_tax_paise: number;
};

export async function getGstr1Lines(shopId: string, from: string, to: string) {
  const { data, error } = await getSupabaseClient().rpc('get_gstr1_lines', {
    p_shop_id: shopId,
    p_from: from,
    p_to: to,
  });
  if (error) throw new Error(friendly(error));
  return ((data ?? []) as Gstr1Line[]).map((l) => ({
    ...l,
    qty: Number(l.qty),
    taxable_paise: Number(l.taxable_paise),
    tax_paise: Number(l.tax_paise),
    doc_total_paise: Number(l.doc_total_paise),
  }));
}

export async function getGstr1Filings(shopId: string): Promise<Gstr1Filing[]> {
  const { data, error } = await getSupabaseClient().rpc('get_gstr1_filings', { p_shop_id: shopId });
  if (error) throw new Error(friendly(error));
  return (data ?? []) as Gstr1Filing[];
}

export async function markGstr1Filed(shopId: string, period: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('mark_gstr1_filed', {
    p_shop_id: shopId,
    p_period: period,
    p_client_id: crypto.randomUUID(),
  });
  if (error) throw new Error(friendly(error));
}
