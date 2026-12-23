// The only file in this package (and the only file in the whole repo outside
// apps/admin's Phase 0 HealthPanel, which predates this package) allowed to
// import @supabase/supabase-js directly — DSB_PRO_BUILD_PLAN.md §4's adapter
// rule: "no provider name appears outside packages/adapters."
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';
import type { AppDatabase } from '@dsb-pro/db';

export type DsbSupabaseClient = SupabaseClient<AppDatabase>;

let client: DsbSupabaseClient | undefined;

// RPCs whose request must outlive the page: a user who taps "Set price" and immediately leaves or reloads
// must not have the write cancelled by the browser. keepalive lets the request finish after unload
// (small JSON bodies only, well under the 64 KiB keepalive budget).
const KEEPALIVE_RPCS = ['/rest/v1/rpc/set_item_price'];
// The API's clock can be a tick behind the one that signed the token. It refuses before doing anything, so the same
// request is simply sent once more, writes included.
export async function keepaliveFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const path = (() => {
    try {
      return new URL(href).pathname;
    } catch {
      return href;
    }
  })();
  // A sign-in that could not be renewed makes the library ask with the public key alone: the server would answer as if
  // to a stranger (no shop, nothing allowed). Not sent at all, so it counts as no connection and is tried again.
  if (
    path.startsWith('/rest/v1/') &&
    new Headers(init?.headers).get('Authorization') ===
      `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` &&
    storedSession()
  )
    throw new TypeError('Failed to fetch: the sign-in is not renewed yet');
  const keep = (init?.method ?? 'GET').toUpperCase() === 'POST' && KEEPALIVE_RPCS.includes(path);
  const send = () => fetch(input, keep ? { ...init, keepalive: true } : init);
  const answer = await send();
  if (answer.status !== 401 || !/JWT issued at future/i.test(await answer.clone().text()))
    return answer;
  await new Promise((r) => setTimeout(r, 1500));
  return send();
}

export function getSupabaseClient(): DsbSupabaseClient {
  if (client) return client;

  const url = import.meta.env.VITE_SUPABASE_URL;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not set.');
  }

  client = createClient<AppDatabase>(url, anonKey, { global: { fetch: keepaliveFetch } });
  return client;
}

/** The sign-in kept on this device, renewed or not. The library removes it when the server refuses to renew it. */
export function storedSession(): Session | null {
  try {
    const { storageKey } = client!.auth as unknown as { storageKey: string };
    const kept = JSON.parse(localStorage.getItem(storageKey)!) as Session | null;
    return kept?.user?.id && kept.refresh_token ? kept : null;
  } catch {
    return null;
  }
}

// Test-only escape hatch: vitest specs inject a mock client instead of
// hitting the network. Never called from apps/admin.
export function __setSupabaseClientForTest(mock: DsbSupabaseClient): void {
  client = mock;
}
