import { getSupabaseClient } from './client';
import { classifyError, errorMessage } from './errors';

/** 0097: a purchase bill read by the AI from a photo, waiting for the owner. Drafts touch no stock or money. */
export type AiDraftStatus = 'scan' | 'ai_draft' | 'in_review' | 'posted' | 'rejected';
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
  /** 0105: the item names the owner gave while scanning. */
  scan_note?: string | null;
  /** 0113: who read it. Null: not read, or read before that was kept. */
  read_by?: 'claude' | 'phone' | null;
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
  /** 0105: the band of the photo the line is written in, in % of the picture's height. */
  photo_strip?: PhotoStrip | null;
};
/** 0113: with left, right (%) and `turn`: a smaller cut-out, on the photo turned that many quarters clockwise. */
export type PhotoStrip = {
  page: number;
  top: number;
  bottom: number;
  left?: number;
  right?: number;
  turn?: number;
};
export type AiKey = {
  id: string;
  shop_id: string;
  expires_at: string;
  revoked_at: string | null;
  last_used_at: string | null;
  created_at: string;
};

/** Nothing here is queued on the phone, so it must not promise a later sync. */
const friendly = (e: unknown) => {
  const kind = classifyError(e);
  if (kind === 'offline') return 'You are offline';
  if (kind === 'server') return 'No answer from the server';
  const m = errorMessage(kind, e);
  const code = /DSB_[A-Z_]+:\s*(.*)$/.exec(m);
  if (code) return code[1];
  if (/not permitted/i.test(m)) return 'Only the owner can do this.';
  return m;
};

const DRAFT_COLS =
  'id,tenant_id,shop_id,supplier_id,proposed_supplier_name,bill_no,bill_date,printed_total_paise,paid_cash_marked,ai_note,status,version,purchase_bill_id,review_note,created_at,scan_note,read_by';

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
      'id,draft_id,draft_version,line_no,item_id,proposed_item_name,unit_level,qty,unit_price_paise,printed_line_total_paise,source_text,confidence,flags,received_qty,proposed_item,photo_strip',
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

export type AiDraftPhoto = {
  id: string;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  data: string;
};
/** 0104: every bill photo of a draft (base64), in page order. Owner/manager only. */
export async function getAiDraftPhotos(draftId: string): Promise<AiDraftPhoto[]> {
  const { data, error } = await getSupabaseClient().rpc('purchase_draft_photo_pages', {
    p_draft_id: draftId,
  });
  if (error) throw new Error(friendly(error));
  return (data ?? []) as AiDraftPhoto[];
}

/** These photos are saved on this device with the bill: the server may drop its copies once the bill is posted. */
export async function keptAiDraftPhotos(draftId: string, photoIds: string[]): Promise<void> {
  const { error } = await getSupabaseClient().rpc('purchase_draft_photos_kept', {
    p_draft_id: draftId,
    p_photo_ids: photoIds,
  });
  if (error) throw new Error(friendly(error));
}

/** 0104: a bill photographed in the app, waiting to be read (scan_problem: why it could not be). */
export type BillScan = {
  id: string;
  created_at: string;
  scan_problem: string | null;
  scan_supplier_id: string | null;
  scan_supplier_name: string | null;
  scan_note: string | null;
  version: number;
};
/** 0105: what the owner says about a bill while scanning: who it is from, and the names that are hard to read. What is
 * left out stays as it is on the server. */
export type BillScanAbout = {
  supplierId?: string | null;
  supplierName?: string | null;
  note?: string | null;
};
const aboutJson = (a: BillScanAbout) => ({
  ...(a.supplierId === undefined && a.supplierName === undefined
    ? {}
    : {
        supplier_id: a.supplierId || null,
        supplier_name: a.supplierId ? null : a.supplierName?.trim() || null,
      }),
  ...(a.note === undefined ? {} : { note: a.note?.trim() || null }),
});

/**
 * What became of a send: 'none' = stored now; 'send' = this very send (same clientId) had arrived before;
 * 'photo' = one of its photos belongs to an earlier bill (`status`), and nothing was stored.
 */
export type BillScanSent = { id: string; status: AiDraftStatus; match: 'none' | 'send' | 'photo' };

/** Sends all pages of one bill together, or none. */
export async function sendBillScan(
  shopId: string,
  clientId: string,
  pages: { mime: string; data: string }[],
  about: BillScanAbout = {},
): Promise<BillScanSent> {
  const { data, error } = await getSupabaseClient().rpc('send_bill_scan_about', {
    p_shop_id: shopId,
    p_client_id: clientId,
    p_pages: pages,
    p_about: aboutJson(about),
  });
  if (error) throw new Error(friendly(error));
  return data as BillScanSent;
}

/** Says who a waiting bill is from and what is written on it. One that could not be read is then read again. */
export async function setBillScanAbout(scanId: string, about: BillScanAbout): Promise<void> {
  const { error } = await getSupabaseClient().rpc('set_bill_scan_about', {
    p_draft_id: scanId,
    p_about: aboutJson(about),
  });
  if (error) throw new Error(friendly(error));
}

/** Takes back a bill nobody has read yet; one that was read meanwhile is refused and left alone. */
export async function removeBillScan(scanId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('remove_bill_scan', { p_draft_id: scanId });
  if (error) throw new Error(friendly(error));
}

export async function listBillScans(shopId: string): Promise<BillScan[]> {
  const { data, error } = await getSupabaseClient()
    .from('purchase_drafts')
    .select('id,created_at,scan_problem,scan_supplier_id,scan_supplier_name,scan_note,version')
    .eq('shop_id', shopId)
    .eq('status', 'scan')
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(friendly(error));
  return (data ?? []) as BillScan[];
}

/** 0113: what the app's own reader knows: only what was posted before. Lists, to stay small on the phone. */
export type ReaderMemory = {
  /** Writing that became an item on a posted bill: supplier, writing, item, unit. */
  written: [string | null, string, string, 1 | 2 | 3][];
  /** What one unit cost last: item, supplier, unit, paise. */
  bought: [string, string | null, 1 | 2 | 3, number][];
  /** Short forms the owner explained to Claude: supplier, writing, meaning. */
  hints: [string, string, string][];
};
export async function billReaderMemory(shopId: string): Promise<ReaderMemory> {
  const { data, error } = await getSupabaseClient().rpc('bill_reader_memory', {
    p_shop_id: shopId,
  });
  if (error) throw new Error(friendly(error));
  return data as ReaderMemory;
}

/**
 * Puts what this phone read into a waiting bill, as it was (`version`) when the reading began. 'read': somebody was
 * faster, or gave the bill to Claude meanwhile, and that stays. 'changed': the names
 * the owner gave were changed while it was being read, so it is read again with them.
 */
export async function fillBillScan(
  scanId: string,
  draft: object,
): Promise<'filled' | 'read' | 'changed'> {
  const { error } = await getSupabaseClient().rpc('fill_bill_scan', {
    p_draft_id: scanId,
    p_draft: draft as never,
  });
  if (!error) return 'filled';
  if (/DSB_SCAN_READ/.test(error.message)) return 'read';
  if (/DSB_SCAN_CHANGED/.test(error.message)) return 'changed';
  throw new Error(friendly(error));
}

/** The app read this bill badly: it waits for Claude again. Not once it was opened. */
export async function leaveBillToClaude(draftId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('leave_bill_to_claude', { p_draft_id: draftId });
  if (error) throw new Error(friendly(error));
}

/** 0112: the owner's bill reading task at Claude, as far as the app may see it: never its token or its id. */
export type BillReader = {
  created_at: string;
  last_started_at: string | null;
  last_problem: ReadingProblem | null;
};
/** Why Claude did not start; `unknown` = Claude gave no clear answer, so it may have. */
export type ReadingProblem = 'key' | 'token' | 'paused' | 'gone' | 'limit' | 'down' | 'unknown';
/** `lost`: the answer did not reach this phone. */
export type ReadingStart = {
  state: 'started' | 'running' | 'none' | 'failed' | 'lost';
  waiting: number;
  since?: string;
  /** From when another tap starts it again. */
  next?: string;
  problem?: ReadingProblem;
};

/** Reads the waiting bills now instead of at the next check. Not again while those bills are being read. */
export async function startBillReading(shopId: string): Promise<ReadingStart> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false)
    throw new Error('You are offline');
  const { data, error } = await getSupabaseClient().rpc('start_bill_reading', {
    p_shop_id: shopId,
  });
  if (error && ['offline', 'server'].includes(classifyError(error)))
    return { state: 'lost', waiting: 0 };
  if (error) throw new Error(friendly(error));
  return data as ReadingStart;
}

export async function getBillReader(shopId: string): Promise<BillReader | null> {
  const { data, error } = await getSupabaseClient()
    .from('bill_readers')
    .select('created_at,last_started_at,last_problem')
    .eq('shop_id', shopId)
    .is('deleted_at', null)
    .maybeSingle();
  if (error) throw new Error(friendly(error));
  return data as BillReader | null;
}

/** Owner only. The token goes into the database's locked store and can never be read back. */
export async function setBillReader(shopId: string, address: string, token: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('set_bill_reader', {
    p_shop_id: shopId,
    p_address: address,
    p_token: token,
  });
  if (error) throw new Error(friendly(error));
}

export async function removeBillReader(shopId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('remove_bill_reader', { p_shop_id: shopId });
  if (error) throw new Error(friendly(error));
}
