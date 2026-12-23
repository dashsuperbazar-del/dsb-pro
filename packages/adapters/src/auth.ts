import type { Session } from '@supabase/supabase-js';
import { getSupabaseClient, storedSession } from './client';

export type { Session };

// Returns the new session, or null when email confirmation is required (the
// project's Auth settings have confirmations enabled) — Supabase resolves
// signUp() successfully in that case with data.session: null rather than
// throwing, so callers must check the return value to tell "signed up and
// signed in" apart from "signed up, confirmation email pending" and give
// the user feedback accordingly.
export async function signUp(email: string, password: string): Promise<Session | null> {
  const { data, error } = await getSupabaseClient().auth.signUp({ email, password });
  if (error) throw error;
  return data?.session ?? null;
}

export async function signIn(email: string, password: string): Promise<void> {
  const { error } = await getSupabaseClient().auth.signInWithPassword({ email, password });
  if (error) throw error;
}

// Default scope is 'global' (signs this device out, matching a normal logout
// button). Task 6 passes 'others' for the self-revoke-a-lost-device case:
// Supabase can't selectively invalidate one OTHER session, but 'others'
// invalidates every session for this account except the current one, which
// is the closest real enforcement available without new backend work.
export async function signOut(scope: 'global' | 'local' | 'others' = 'global'): Promise<void> {
  const { auth } = getSupabaseClient();
  const { error } = await auth.signOut({ scope });
  if (!error) return;
  // An old sign-in that cannot be renewed is left in place by the library: leaving this phone works offline too.
  if (scope === 'local' && storedSession())
    return (auth as unknown as { _removeSession(): Promise<void> })._removeSession();
  throw error;
}

let unanswered = false;
/**
 * Who is signed in on this device. A sign-in over an hour old must be renewed by the server first; with no connection,
 * or no answer, the one kept here is returned instead: it opens this device's own copy, and the server still refuses
 * anything sent with it until it is renewed.
 */
export async function getSession(): Promise<Session | null> {
  const read = getSupabaseClient()
    .auth.getSession()
    .then(({ data, error }) => {
      if (error) throw error;
      unanswered = false;
      return data.session;
    });
  const kept = storedSession();
  if (!kept || (kept.expires_at ?? 0) * 1000 - Date.now() > 90_000) return read;
  const late = new Promise<Session | null>((resolve) =>
    setTimeout(
      () => {
        unanswered = true;
        resolve(storedSession()); // signed out meanwhile, in another tab: nobody
      },
      unanswered || navigator.onLine === false ? 0 : 1500,
    ),
  );
  return Promise.race([read, late]).catch((error) => {
    const still = storedSession();
    if (still) return still;
    throw error;
  });
}

export async function ensureFreshSession(minValiditySeconds = 60): Promise<Session | null> {
  if (!Number.isFinite(minValiditySeconds) || minValiditySeconds < 0) {
    throw new Error('minValiditySeconds must be a non-negative number');
  }
  const client = getSupabaseClient();
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  const session = data.session;
  if (!session) return null;

  const nowSeconds = Math.floor(Date.now() / 1000);
  const expiresAt = session.expires_at;
  if (typeof expiresAt !== 'number' || expiresAt > nowSeconds + minValiditySeconds) {
    return session;
  }

  const refreshed = await client.auth.refreshSession();
  if (refreshed.error) throw refreshed.error;
  return refreshed.data.session;
}

export function onAuthStateChange(cb: (session: Session | null) => void): () => void {
  const { data } = getSupabaseClient().auth.onAuthStateChange((event, session) =>
    // The library starts with "nobody" when it could not reach the server to renew the sign-in.
    cb(session ?? (event === 'INITIAL_SESSION' ? storedSession() : null)),
  );
  return () => data.subscription.unsubscribe();
}

export function isEmailVerified(session: Session): boolean {
  return Boolean(session.user.email_confirmed_at);
}

export async function resendVerificationEmail(email: string): Promise<void> {
  const { error } = await getSupabaseClient().auth.resend({ type: 'signup', email });
  if (error) throw error;
}

export async function resetPasswordForEmail(email: string): Promise<void> {
  const { error } = await getSupabaseClient().auth.resetPasswordForEmail(email);
  if (error) throw error;
}
