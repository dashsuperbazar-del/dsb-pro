import { errorSays } from './friendlyError';
import { useEffect, useState } from 'preact/hooks';
import {
  getSession,
  onAuthStateChange,
  getCurrentMembership,
  registerCurrentDevice,
  resetDefaultShopInFlight,
  classifyError,
  errorMessage,
  type Session,
  type Membership,
} from '@dsb-pro/adapters';
import {
  cacheOfflineMembership,
  clearCachedOfflineMembership,
  getCachedOfflineMembership,
} from '@dsb-pro/sync';

export type SessionState =
  | { status: 'loading' }
  | { status: 'signed-out' }
  | { status: 'error'; message: string }
  | { status: 'no-tenant'; session: Session }
  | {
      status: 'active';
      session: Session;
      membership: Membership;
      offline: boolean;
      /** False while the app is open on the CACHED membership and the server has not answered yet. */
      verified: boolean;
    };

class DeviceRevoked extends Error {}

/**
 * requireVerified: owner-only/write screens (Team, Devices, Audit log) stay on "loading" while online until
 * the server has confirmed the membership, so a role changed server-side never shows owner controls.
 */
export function useSession(options: { requireVerified?: boolean } = {}): SessionState {
  const raw = useSessionState();
  if (
    options.requireVerified &&
    raw.status === 'active' &&
    !raw.verified &&
    !raw.offline &&
    (typeof navigator === 'undefined' || navigator.onLine)
  )
    return { status: 'loading' };
  return raw;
}

function useSessionState(): SessionState {
  const [state, setState] = useState<SessionState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    let registered: { userId: string; done: Promise<void> } | null = null;
    let resolutionId = 0;

    // Keep the SAME state object when a revalidation returns what is already on screen, so the Home
    // tiles do not remount and re-fetch (the cached membership is shown first, the server's confirms it).
    // The sign-in event also comes each time the app returns to the front. While that re-check runs, what the server
    // already confirmed for this user stays (`recheck`): dropping to unverified for a moment closed the open screen
    // and lost what was typed in it.
    function setActive(next: Extract<SessionState, { status: 'active' }>, recheck = false) {
      setState((prev) =>
        prev.status === 'active' &&
        ((recheck && prev.verified) ||
          (prev.offline === next.offline && prev.verified === next.verified)) &&
        prev.session.user.id === next.session.user.id &&
        prev.membership.tenantId === next.membership.tenantId &&
        prev.membership.role === next.membership.role &&
        prev.membership.shopIds.join(',') === next.membership.shopIds.join(',')
          ? prev
          : next,
      );
    }

    // The two start-up resolutions (getSession + the first auth event) share one membership read.
    // Keyed on the user: a different user (A signs out, B signs in) never reuses another user's read.
    let membershipInFlight: {
      userId: string;
      promise: ReturnType<typeof getCurrentMembership>;
    } | null = null;
    function readMembership(userId: string) {
      if (membershipInFlight?.userId !== userId) {
        const entry = { userId, promise: getCurrentMembership() };
        membershipInFlight = entry;
        const clear = () => {
          if (membershipInFlight === entry) membershipInFlight = null;
        };
        entry.promise.then(clear, clear);
      }
      return membershipInFlight!.promise;
    }

    function setError(error: unknown, context: string, id: number) {
      const errorClass = classifyError(error);
      const message = errorMessage(errorClass, error);
      console.error(`useSession: ${context}:`, message);
      if (!cancelled && id === resolutionId) setState({ status: 'error', message });
    }

    async function resolve(session: Session | null) {
      const id = ++resolutionId;
      if (!session) {
        membershipInFlight = null;
        resetDefaultShopInFlight();
        if (!cancelled && id === resolutionId) setState({ status: 'signed-out' });
        return;
      }

      // Boot-order (perf): the device registration and the membership read are independent, so they run
      // together instead of one after the other, and a membership this device already verified opens the
      // app at once (stale-while-revalidate): the server answer replaces it moments later, and a revoked
      // device still stops with the same error. Every write/read is still authorised by the server (RLS).
      if (registered?.userId !== session.user.id) {
        resetDefaultShopInFlight();
        const entry = { userId: session.user.id, done: Promise.resolve() };
        registered = entry;
        entry.done = registerCurrentDevice().then(
          () => undefined,
          (error: unknown) => {
            const message = errorSays(error);
            if (/device revoked/i.test(message)) {
              // Not opened from this phone's copy again until the server says otherwise.
              clearCachedOfflineMembership(entry.userId);
              throw new DeviceRevoked();
            }
            // The server was not reached: the next check asks again, so a revoked phone is still stopped.
            if (registered === entry) registered = null;
            // Network failure must not destroy offline access. Membership below
            // will fall back to the last verified cache if the backend is down.
          },
        );
      }
      const registration = registered!.done;
      const cachedNow = getCachedOfflineMembership(session.user.id);
      if (cachedNow && !cancelled && id === resolutionId)
        setActive(
          {
            status: 'active',
            session,
            membership: {
              tenantId: cachedNow.tenantId,
              role: cachedNow.role,
              shopIds: cachedNow.shopIds,
            },
            offline: false,
            verified: false,
          },
          true,
        );
      const membershipRead = readMembership(session.user.id).then(
        (value) => ({ value }) as const,
        (error: unknown) => ({ error }) as const,
      );
      try {
        await registration;
      } catch {
        if (!cancelled && id === resolutionId)
          setState({
            status: 'error',
            message:
              'This device has been revoked. Use an active device or ask the shop owner to review device access.',
          });
        return;
      }
      const result = await membershipRead;

      try {
        if ('error' in result) throw result.error;
        const membership = result.value;
        if (cancelled || id !== resolutionId) return;
        if (membership) {
          cacheOfflineMembership({
            userId: session.user.id,
            tenantId: membership.tenantId,
            role: membership.role,
            shopIds: membership.shopIds,
          });
          setActive({ status: 'active', session, membership, offline: false, verified: true });
        } else {
          clearCachedOfflineMembership(session.user.id);
          setState({ status: 'no-tenant', session });
        }
      } catch (error) {
        const errorClass = classifyError(error);
        if (errorClass === 'offline' || errorClass === 'server') {
          const cached = getCachedOfflineMembership(session.user.id);
          if (cached && !cancelled && id === resolutionId) {
            setActive({
              status: 'active',
              session,
              membership: { tenantId: cached.tenantId, role: cached.role, shopIds: cached.shopIds },
              offline: true,
              verified: false,
            });
            return;
          }
        }
        setError(error, 'getCurrentMembership failed', id);
      }
    }

    void getSession()
      .then(resolve)
      .catch((error) => setError(error, 'getSession failed', ++resolutionId));
    const unsubscribe = onAuthStateChange((session) => {
      void resolve(session);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);
  return state;
}
