import { getSupabaseClient } from './client';
import { classifyError, errorMessage } from './errors';

/** 0097: a purchase bill read by the AI from a photo, waiting for the owner. Drafts touch no stock or money. */
export type AiDraftStatus = 'ai_draft' | 'in_review' | 'posted' | 'rejected';
export type AiDraft = {
  id: string;
  tenant_id: string;
  shop_id: string;
  supplier_id: string | null;
  proposed_supplier_name: string | null;
  bill_no: string | null;
  bill_date: string | null;
  printed_total_paise: number | null;
  paid_cash_marked: boolean;
  ai_note: string | null;
  status: AiDraftStatus;
  version: number;
  purchase_bill_id: string | null;
  review_note: string | null;
  created_at: string;
};
export type AiDraftLine = {
  id: string;
  draft_id: string;
  draft_version: number;
  line_no: number;
  item_id: string | null;
  proposed_item_name: string | null;
  unit_level: 1 | 2 | 3;
  qty: number;
  unit_price_paise: number | null;
  printed_line_total_paise: number | null;
  source_text: string | null;
  confidence: number | null;
  flags: string[];
  received_qty: number | null;
  proposed_item: Record<string, unknown> | null;
};
export type AiKey = {
  id: string;
  shop_id: string;
  expires_at: string;
  revoked_at: string | null;
  last_used_at: string | null;
  created_at: string;
};

const friendly = (e: unknown) => {
  const m = errorMessage(classifyError(e), e);
  const code = /DSB_[A-Z_]+:\s*(.*)$/.exec(m);
  if (code) return code[1];
  if (/not permitted/i.test(m)) return 'Only the owner can do this.';
  return m;
};

const DRAFT_COLS =
  'id,tenant_id,shop_id,supplier_id,proposed_supplier_name,bill_no,bill_date,printed_total_paise,paid_cash_marked,ai_note,status,version,purchase_bill_id,review_note,created_at';

export async function listAiDrafts(shopId: string, statuses: AiDraftStatus[]): Promise<AiDraft[]> {
  const { data, error } = await getSupabaseClient()
    .from('purchase_drafts')
    .select(DRAFT_COLS)
    .eq('shop_id', shopId)
    .in('status', statuses)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(friendly(error));
  return (data ?? []) as AiDraft[];
}

/** Lines of the draft's current version only (older versions are kept as history). */
export async function listAiDraftLines(
  draft: Pick<AiDraft, 'id' | 'version'>,
): Promise<AiDraftLine[]> {
  const { data, error } = await getSupabaseClient()
    .from('purchase_draft_lines')
    .select(
      'id,draft_id,draft_version,line_no,item_id,proposed_item_name,unit_level,qty,unit_price_paise,printed_line_total_paise,source_text,confidence,flags,received_qty,proposed_item',
    )
    .eq('draft_id', draft.id)
    .eq('draft_version', draft.version)
    .order('line_no');
  if (error) throw new Error(friendly(error));
  return ((data ?? []) as AiDraftLine[]).map((l) => ({
    ...l,
    qty: Number(l.qty),
    received_qty: l.received_qty == null ? null : Number(l.received_qty),
  }));
}

/** Locks the draft against AI edits and returns the version being reviewed. */
export async function startAiDraftReview(draftId: string): Promise<number> {
  const { data, error } = await getSupabaseClient().rpc('start_purchase_draft_review', {
    p_draft_id: draftId,
  });
  if (error) throw new Error(friendly(error));
  return Number(data);
}

export async function rejectAiDraft(draftId: string, note: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('reject_purchase_draft', {
    p_draft_id: draftId,
    p_note: note,
  });
  if (error) throw new Error(friendly(error));
}

/** The bill posted with client_id = draft id, if any (posted online or synced later from offline). */
export async function findBillForDraft(draftId: string): Promise<string | null> {
  const { data, error } = await getSupabaseClient()
    .from('purchase_bills')
    .select('id')
    .eq('client_id', draftId)
    .is('voided_at', null)
    .limit(1);
  if (error) throw new Error(friendly(error));
  return (data?.[0] as { id: string } | undefined)?.id ?? null;
}

export async function linkAiDraft(draftId: string, version: number, billId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('link_purchase_draft', {
    p_draft_id: draftId,
    p_expected_version: version,
    p_purchase_bill_id: billId,
  });
  if (error) throw new Error(friendly(error));
}

export async function listAiKeys(shopId: string): Promise<AiKey[]> {
  const { data, error } = await getSupabaseClient()
    .from('ai_keys')
    .select('id,shop_id,expires_at,revoked_at,last_used_at,created_at')
    .eq('shop_id', shopId)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) throw new Error(friendly(error));
  return (data ?? []) as AiKey[];
}

/** Returns the new key ONCE (only its hash is stored); any older key of the shop is revoked. */
export async function createAiKey(
  shopId: string,
): Promise<{ id: string; key: string; expiresAt: string }> {
  const { data, error } = await getSupabaseClient().rpc('create_ai_key', { p_shop_id: shopId });
  if (error) throw new Error(friendly(error));
  return data as { id: string; key: string; expiresAt: string };
}

export async function revokeAiKey(keyId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('revoke_ai_key', { p_key_id: keyId });
  if (error) throw new Error(friendly(error));
}

/** 0098: the newest bill photo the AI attached to a draft (base64), or null. Owner/manager only. */
export async function getAiDraftPhoto(
  draftId: string,
): Promise<{ id: string; mime: 'image/jpeg' | 'image/png' | 'image/webp'; data: string } | null> {
  const { data, error } = await getSupabaseClient().rpc('purchase_draft_photo', {
    p_draft_id: draftId,
  });
  if (error) throw new Error(friendly(error));
  return (
    (data as {
      id: string;
      mime: 'image/jpeg' | 'image/png' | 'image/webp';
      data: string;
    } | null) ?? null
  );
}
