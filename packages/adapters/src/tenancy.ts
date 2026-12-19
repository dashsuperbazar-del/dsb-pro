import { makeTenantSlug, type Role } from '@dsb-pro/core';
import { getSupabaseClient } from './client';

export type Membership = { tenantId: string; role: Role; shopIds: string[] };
export type Invite = {
  id: string;
  role: Role;
  shopIds: string[];
  token: string;
  expiresAt: string;
  createdAt: string;
};
export type TenantUser = {
  userId: string;
  email: string | null;
  displayName: string | null;
  role: Role;
  status: 'active' | 'disabled';
};

function newClientId(): string {
  return crypto.randomUUID();
}

export async function createTenant(shopName: string): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('create_tenant', {
    p_name: shopName,
    p_slug: makeTenantSlug(shopName),
    p_shop_name: shopName,
    p_client_id: newClientId(),
  });
  if (error) throw error;
  return data as string;
}

// Home mounts several readers at once; they share ONE lookup while it is in flight (never cached after it
// settles, so a changed default shop is always re-read by the next caller).
let defaultShopInFlight: Promise<string> | null = null;
/** A different user must never reuse another user's in-flight lookup: called on user change / sign-out. */
export function resetDefaultShopInFlight(): void {
  defaultShopInFlight = null;
}
export function getDefaultShopId(): Promise<string> {
  if (defaultShopInFlight) return defaultShopInFlight;
  const p = (async () => {
    const { data, error } = await getSupabaseClient()
      .from('shops')
      .select('id')
      .eq('is_default', true)
      .single();
    if (error) throw error;
    return (data as { id: string }).id;
  })();
  defaultShopInFlight = p;
  const clear = () => {
    if (defaultShopInFlight === p) defaultShopInFlight = null;
  };
  p.then(clear, clear);
  return p;
}

export async function createInvite(role: Role): Promise<Invite> {
  const shopId = await getDefaultShopId();
  const { data, error } = await getSupabaseClient().rpc('create_invite', {
    p_role: role,
    p_shop_ids: [shopId],
  });
  if (error) throw error;
  const row = (data as { id: string; token: string; expires_at: string }[])[0];
  return {
    id: row.id,
    role,
    shopIds: [shopId],
    token: row.token,
    expiresAt: row.expires_at,
    createdAt: new Date().toISOString(),
  };
}

export async function revokeInvite(id: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('revoke_invite', { p_id: id });
  if (error) throw error;
}

export async function acceptInvite(token: string): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('accept_invite', {
    p_token: token,
    p_client_id: newClientId(),
  });
  if (error) throw error;
  return data as string;
}

export async function setUserRole(userId: string, role: Role): Promise<void> {
  const { error } = await getSupabaseClient().rpc('set_user_role', {
    p_user_id: userId,
    p_role: role,
  });
  if (error) throw error;
}

export async function setUserStatus(userId: string, status: 'active' | 'disabled'): Promise<void> {
  const { error } = await getSupabaseClient().rpc('set_user_status', {
    p_user_id: userId,
    p_status: status,
  });
  if (error) throw error;
}

export async function removeTenantUser(userId: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('remove_tenant_user', { p_user_id: userId });
  if (error) throw error;
}

// A token minted this very second can reach the API a tick before the API's clock: PostgREST answers
// "JWT issued at future" (PGRST303). It is not a sign-in failure, so the first read waits and asks once more.
const JWT_FUTURE = /JWT issued at future/i;
export async function getCurrentMembership(retryDelayMs = 1500): Promise<Membership | null> {
  let { data, error } = await getSupabaseClient().rpc('current_membership');
  if (error && (error.code === 'PGRST303' || JWT_FUTURE.test(error.message ?? ''))) {
    await new Promise((r) => setTimeout(r, retryDelayMs));
    ({ data, error } = await getSupabaseClient().rpc('current_membership'));
  }
  if (error) throw error;
  const rows = data as unknown as { tenant_id: string; role: Role; shop_ids: string[] }[];
  if (!rows.length) return null;
  return { tenantId: rows[0].tenant_id, role: rows[0].role, shopIds: rows[0].shop_ids };
}

export async function listTenantUsers(): Promise<TenantUser[]> {
  const { data, error } = await getSupabaseClient().rpc('list_tenant_users_admin');
  if (error) throw error;
  return (
    data as {
      user_id: string;
      email: string | null;
      display_name: string | null;
      role: Role;
      status: 'active' | 'disabled';
    }[]
  ).map((r) => ({
    userId: r.user_id,
    email: r.email,
    displayName: r.display_name,
    role: r.role,
    status: r.status,
  }));
}

export async function listInvites(): Promise<Invite[]> {
  const { data, error } = await getSupabaseClient()
    .from('invites')
    .select('id, role, shop_ids, token, expires_at, created_at');
  if (error) throw error;
  return (
    data as {
      id: string;
      role: Role;
      shop_ids: string[];
      token: string;
      expires_at: string;
      created_at: string;
    }[]
  ).map((r) => ({
    id: r.id,
    role: r.role,
    shopIds: r.shop_ids,
    token: r.token,
    expiresAt: r.expires_at,
    createdAt: r.created_at,
  }));
}
