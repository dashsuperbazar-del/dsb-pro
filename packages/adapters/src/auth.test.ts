import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { createClient } from '@supabase/supabase-js';
import { __setSupabaseClientForTest, keepaliveFetch } from './client';
import {
  signUp,
  signIn,
  signOut,
  getSession,
  ensureFreshSession,
  onAuthStateChange,
  isEmailVerified,
  resendVerificationEmail,
  resetPasswordForEmail,
} from './auth';

function makeMockClient(overrides: Record<string, unknown> = {}) {
  return {
    auth: {
      signUp: vi.fn().mockResolvedValue({ error: null }),
      signInWithPassword: vi.fn().mockResolvedValue({ error: null }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      refreshSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      resend: vi.fn().mockResolvedValue({ error: null }),
      resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
      ...overrides,
    },
  };
}

describe('auth adapter', () => {
  beforeEach(() => {
    __setSupabaseClientForTest(makeMockClient() as never);
  });

  it('signUp calls supabase.auth.signUp with email/password', async () => {
    const client = makeMockClient();
    __setSupabaseClientForTest(client as never);
    await signUp('a@example.com', 'shop2026');
    expect(client.auth.signUp).toHaveBeenCalledWith({
      email: 'a@example.com',
      password: 'shop2026',
    });
  });

  it('signUp throws the underlying error on failure', async () => {
    const client = makeMockClient({
      signUp: vi.fn().mockResolvedValue({ error: new Error('already registered') }),
    });
    __setSupabaseClientForTest(client as never);
    await expect(signUp('a@example.com', 'shop2026')).rejects.toThrow();
  });

  it('signIn calls supabase.auth.signInWithPassword', async () => {
    const client = makeMockClient();
    __setSupabaseClientForTest(client as never);
    await signIn('a@example.com', 'shop2026');
    expect(client.auth.signInWithPassword).toHaveBeenCalledWith({
      email: 'a@example.com',
      password: 'shop2026',
    });
  });

  it('signOut defaults to scope "global"', async () => {
    const client = makeMockClient();
    __setSupabaseClientForTest(client as never);
    await signOut();
    expect(client.auth.signOut).toHaveBeenCalledWith({ scope: 'global' });
  });

  it('signOut passes through an explicit scope', async () => {
    const client = makeMockClient();
    __setSupabaseClientForTest(client as never);
    await signOut('others');
    expect(client.auth.signOut).toHaveBeenCalledWith({ scope: 'others' });
  });

  it('getSession returns the session from supabase', async () => {
    const fakeSession = { user: { id: 'u1' } };
    const client = makeMockClient({
      getSession: vi.fn().mockResolvedValue({ data: { session: fakeSession }, error: null }),
    });
    __setSupabaseClientForTest(client as never);
    await expect(getSession()).resolves.toBe(fakeSession);
  });

  it('ensureFreshSession keeps a token that has enough validity left', async () => {
    const fakeSession = { user: { id: 'u1' }, expires_at: Math.floor(Date.now() / 1000) + 3600 };
    const client = makeMockClient({
      getSession: vi.fn().mockResolvedValue({ data: { session: fakeSession }, error: null }),
    });
    __setSupabaseClientForTest(client as never);
    await expect(ensureFreshSession()).resolves.toBe(fakeSession);
    expect(client.auth.refreshSession).not.toHaveBeenCalled();
  });

  it('ensureFreshSession refreshes an expired token before authenticated work', async () => {
    const expired = { user: { id: 'u1' }, expires_at: Math.floor(Date.now() / 1000) - 1 };
    const fresh = { user: { id: 'u1' }, expires_at: Math.floor(Date.now() / 1000) + 3600 };
    const client = makeMockClient({
      getSession: vi.fn().mockResolvedValue({ data: { session: expired }, error: null }),
      refreshSession: vi.fn().mockResolvedValue({ data: { session: fresh }, error: null }),
    });
    __setSupabaseClientForTest(client as never);
    await expect(ensureFreshSession()).resolves.toBe(fresh);
    expect(client.auth.refreshSession).toHaveBeenCalledTimes(1);
  });

  it('isEmailVerified reads email_confirmed_at off the session user', () => {
    expect(isEmailVerified({ user: { email_confirmed_at: '2026-01-01' } } as never)).toBe(true);
    expect(isEmailVerified({ user: { email_confirmed_at: null } } as never)).toBe(false);
  });

  it('resendVerificationEmail calls supabase.auth.resend with type "signup"', async () => {
    const client = makeMockClient();
    __setSupabaseClientForTest(client as never);
    await resendVerificationEmail('a@example.com');
    expect(client.auth.resend).toHaveBeenCalledWith({ type: 'signup', email: 'a@example.com' });
  });

  it('resetPasswordForEmail calls supabase.auth.resetPasswordForEmail', async () => {
    const client = makeMockClient();
    __setSupabaseClientForTest(client as never);
    await resetPasswordForEmail('a@example.com');
    expect(client.auth.resetPasswordForEmail).toHaveBeenCalledWith('a@example.com');
  });
});

describe('a sign-in over an hour old that the server cannot renew', () => {
  const kept = { user: { id: 'u1' }, refresh_token: 'r', access_token: 'a', expires_at: 1000 };
  let store: Record<string, string>;
  const start = (getSessionMock: () => Promise<unknown>, onLine = true) => {
    vi.stubGlobal('localStorage', { getItem: (k: string) => store[k] ?? null });
    vi.stubGlobal('navigator', { onLine });
    __setSupabaseClientForTest(
      makeMockClient({ storageKey: 'sb-auth', getSession: vi.fn(getSessionMock) }) as never,
    );
  };
  beforeEach(() => {
    store = { 'sb-auth': JSON.stringify(kept) };
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const failed = { data: { session: null }, error: new Error('Failed to fetch') };

  it('no answer: the one kept here after 1.5 s; offline: at once', async () => {
    start(() => new Promise(() => undefined));
    let got: unknown;
    void getSession().then((s) => (got = s));
    await vi.advanceTimersByTimeAsync(1400);
    expect(got).toBeUndefined();
    await vi.advanceTimersByTimeAsync(200);
    expect(got).toEqual(kept);
    start(() => new Promise(() => undefined), false);
    const offline = getSession();
    await vi.advanceTimersByTimeAsync(0);
    expect(await offline).toEqual(kept);
  });

  it('a failed renewal keeps it; a refused one (removed by the library) does not', async () => {
    start(async () => failed);
    expect(await getSession()).toEqual(kept);
    start(async () => {
      store = {};
      return failed;
    });
    await expect(getSession()).rejects.toThrow('Failed to fetch');
  });

  it('a renewed one wins, and one still valid is never replaced', async () => {
    const fresh = { ...kept, expires_at: 9e9 };
    start(async () => ({ data: { session: fresh }, error: null }));
    expect(await getSession()).toEqual(fresh);
    store = { 'sb-auth': JSON.stringify(fresh) };
    start(() => new Promise(() => undefined), false);
    let got: unknown = 'waiting';
    void getSession().then((s) => (got = s));
    await vi.advanceTimersByTimeAsync(5000);
    expect(got).toBe('waiting');
  });

  it('signed out in another tab while waiting: nobody', async () => {
    start(async () => ({ data: { session: kept }, error: null }));
    await getSession(); // the server answers again, so the next silence is waited for
    start(() => new Promise(() => undefined));
    const got = getSession();
    await vi.advanceTimersByTimeAsync(1000);
    store = {};
    await vi.advanceTimersByTimeAsync(600);
    expect(await got).toBeNull();
  });

  it('leaving this phone works when the sign-in cannot be renewed', async () => {
    start(async () => failed);
    const remove = vi.fn(async () => void (store = {}));
    __setSupabaseClientForTest(
      makeMockClient({
        storageKey: 'sb-auth',
        signOut: vi.fn().mockResolvedValue({ error: new Error('Failed to fetch') }),
        _removeSession: remove,
      }) as never,
    );
    await expect(signOut('others')).rejects.toThrow('Failed to fetch');
    expect(remove).not.toHaveBeenCalled();
    await signOut('local');
    expect(remove).toHaveBeenCalledTimes(1);
    // The two library internals this relies on: an upgrade that renames them must fail here.
    const { auth } = createClient('https://x.test', 'k', { auth: { storageKey: 'kept' } });
    expect(auth).toMatchObject({ storageKey: 'kept', _removeSession: expect.any(Function) });
  });

  it('the first "nobody" is not a sign-out; a real sign-out is', () => {
    let emit: (event: string, session: unknown) => void = () => undefined;
    start(async () => failed);
    __setSupabaseClientForTest(
      makeMockClient({
        storageKey: 'sb-auth',
        onAuthStateChange: (cb: typeof emit) => {
          emit = cb;
          return { data: { subscription: { unsubscribe: () => undefined } } };
        },
      }) as never,
    );
    const seen: unknown[] = [];
    onAuthStateChange((s) => seen.push(s));
    emit('INITIAL_SESSION', null);
    emit('SIGNED_OUT', null);
    store = {};
    emit('INITIAL_SESSION', null);
    expect(seen).toEqual([kept, null, null]);
  });

  it('nothing is ever asked or sent as "nobody" while someone is signed in', async () => {
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public');
    const sent = vi.fn(async () => new Response('[]'));
    vi.stubGlobal('fetch', sent);
    start(async () => failed);
    const url = 'https://x.test/rest/v1/rpc/current_membership';
    const as = (key: string) => ({ headers: new Headers({ Authorization: `Bearer ${key}` }) });
    await expect(keepaliveFetch(url, as('public'))).rejects.toThrow('Failed to fetch');
    expect(sent).not.toHaveBeenCalled();
    await keepaliveFetch(url, as('a'));
    await keepaliveFetch('https://x.test/auth/v1/token', as('public'));
    store = {};
    await keepaliveFetch(url, as('public'));
    expect(sent).toHaveBeenCalledTimes(3);
  });
});

describe('a request refused because the API clock is a tick behind', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const refused = (message: string) => new Response(JSON.stringify({ message }), { status: 401 });

  it('is sent once more, unchanged; any other refusal is not', async () => {
    vi.useFakeTimers();
    const url = 'https://x.test/rest/v1/rpc/post_expense';
    const init = { method: 'POST', body: '{"p_client_id":"same"}' };
    const sent = vi
      .fn()
      .mockResolvedValueOnce(refused('JWT issued at future'))
      .mockResolvedValueOnce(new Response('"ok"'));
    vi.stubGlobal('fetch', sent);
    const got = keepaliveFetch(url, init);
    await vi.advanceTimersByTimeAsync(1500);
    expect((await got).status).toBe(200);
    expect(sent.mock.calls).toEqual([
      [url, init],
      [url, init],
    ]);
    for (const message of ['JWT expired', 'JWT issued at future']) {
      sent.mockReset().mockImplementation(async () => refused(message));
      const again = keepaliveFetch(url, init);
      await vi.advanceTimersByTimeAsync(1500);
      const answer = await again;
      expect(answer.status).toBe(401);
      expect(await answer.json()).toEqual({ message }); // still readable by the caller
      expect(sent).toHaveBeenCalledTimes(message === 'JWT expired' ? 1 : 2);
    }
  });
});
