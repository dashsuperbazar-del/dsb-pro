import { getSupabaseClient } from './client';

// Shop reset (migration 0085). Every rule is enforced by the server: owner only, the word CONFIRM, a
// password sign-in in the last 5 minutes, no open online orders. These calls only carry the request.
export type ResetCounts = {
  purchaseBills: number;
  sales: number;
  payments: number;
  items: number;
  suppliers: number;
  customers: number;
  expenses: number;
  photos: number;
  openOrders: number;
};
export type ResetPreflight = {
  counts: ResetCounts;
  devices: { label: string | null; lastSeen: string | null; lastSync: string | null }[];
};
export type ResetPoint = {
  id: string;
  kind: 'reset' | 'restore';
  resetAt: string;
  purgeAfter: string;
  daysLeft: number;
  counts: Partial<ResetCounts>;
  tenantId: string;
  /** Owner's choice: on erase, also delete the older cloud backups that hold this data. */
  eraseBackups: boolean;
};
export type ResetResult = { resetId: string; tenantId: string; purgeAfter: string };

const MESSAGES: Record<string, string> = {
  DSB_RESET_OWNER_ONLY: 'Only the shop owner can do this.',
  DSB_RESET_CONFIRM: 'Type CONFIRM (capital letters) to continue.',
  DSB_RESET_PASSWORD: 'Enter your password again.',
  DSB_RESET_OPEN_ORDERS: 'Online orders are still open. Deliver or cancel them first.',
  DSB_RESET_GONE: 'This restore point is no longer available.',
  DSB_RESET_REQUEST: 'Something went wrong with the request. Try again.',
};
function fail(error: { message?: string } | null): never {
  const m = error?.message ?? '';
  const code = /DSB_RESET_[A-Z_]+/.exec(m)?.[0];
  if (code === 'DSB_RESET_OPEN_ORDERS')
    throw new Error(m.replace(/^.*DSB_RESET_OPEN_ORDERS:\s*/, ''));
  throw new Error(code ? MESSAGES[code] : m || 'The request failed. Try again.');
}

/** Signs in again with the owner's password (the server checks this sign-in is fresh). */
export async function confirmOwnerPassword(password: string): Promise<void> {
  const client = getSupabaseClient();
  const { data } = await client.auth.getSession();
  const email = data.session?.user.email;
  if (!email) throw new Error('Sign in again to continue.');
  const { error } = await client.auth.signInWithPassword({ email, password });
  if (error) throw new Error('That password is not right.');
}

export async function getResetPreflight(): Promise<ResetPreflight> {
  const { data, error } = await getSupabaseClient().rpc('shop_reset_preflight' as never);
  if (error) fail(error);
  return data as unknown as ResetPreflight;
}

export async function resetShop(confirmText: string, clientId: string): Promise<ResetResult> {
  const { data, error } = await getSupabaseClient().rpc(
    'reset_shop' as never,
    { p_confirm: confirmText, p_client_id: clientId } as never,
  );
  if (error) fail(error);
  return data as unknown as ResetResult;
}

export async function listResetPoints(): Promise<ResetPoint[]> {
  const { data, error } = await getSupabaseClient().rpc('list_reset_points' as never);
  if (error) fail(error);
  return (data ?? []) as unknown as ResetPoint[];
}

export async function restoreResetPoint(
  resetId: string,
  confirmText: string,
  clientId: string,
): Promise<ResetResult> {
  const { data, error } = await getSupabaseClient().rpc(
    'restore_reset_point' as never,
    { p_reset_id: resetId, p_confirm: confirmText, p_client_id: clientId } as never,
  );
  if (error) fail(error);
  return data as unknown as ResetResult;
}

/** Owner's choice, until day 30: also delete the older cloud backups holding this data when it is erased. */
export async function setResetEraseBackups(resetId: string, erase: boolean): Promise<boolean> {
  const { data, error } = await getSupabaseClient().rpc(
    'set_reset_erase_backups' as never,
    { p_reset_id: resetId, p_erase: erase } as never,
  );
  if (error) fail(error);
  return data as unknown as boolean;
}

/** Of these shop ids, the ones erased for good (purged). */
export async function goneTenants(ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const { data, error } = await getSupabaseClient().rpc(
    'shop_reset_gone_tenants' as never,
    { p_ids: ids.slice(0, 50) } as never,
  );
  if (error) return [];
  return (data ?? []) as string[];
}
