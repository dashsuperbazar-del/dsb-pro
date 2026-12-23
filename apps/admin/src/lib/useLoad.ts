import { useEffect, useRef, useState } from 'preact/hooks';
import { classifyError, errorMessage } from '@dsb-pro/adapters';
import { errorText } from './friendlyError';
import { refused } from './routeSnapshot';

/** Why the page has no fresh data. A lost answer may arrive already worded by the adapter, as if a save had failed. */
function reason(e: unknown) {
  const text = errorText(e);
  if (/\bPGRST116\b/.test(String((e as { code?: unknown } | null)?.code)))
    return 'Your shop could not be opened. If you were removed from it, ask the owner.';
  if (refused(e)) return text;
  const kind = classifyError(e);
  if (kind === 'auth-expired') return errorMessage(kind, e);
  if (kind !== 'user' || [errorMessage('offline', ''), errorMessage('server', '')].includes(text))
    return 'This page could not be read yet. Trying again…';
  return `${text.replace(/[.…]$/, '')}. Trying again…`;
}

/**
 * What a page reads when it opens, and again whenever `deps` change. A lost answer is asked again after 5 s, then
 * less often (30 s at most), and at once when the phone is back online: one lost answer used to leave the page empty
 * until it was opened again. Only a refusal (role, membership) is final.
 *
 * Returns what to show while the data is missing, '' once it is read. It is the page's own line, apart from its other
 * messages: a retry must never write over (or wipe) the result of something the user did.
 *
 * `load` checks `live()` after each answer: false once `deps` moved on or the page closed, so a slow answer is never
 * shown under another day or party. `failed` may return the sentence to show in place of the usual one.
 */
export function useLoad(
  load: (live: () => boolean) => Promise<unknown>,
  deps: unknown[],
  failed?: (e: unknown) => string | void,
): string {
  const [lost, setLost] = useState('');
  const latest = useRef({ load, failed });
  latest.current = { load, failed };
  useEffect(() => {
    let on = true;
    let wake: () => void = () => undefined;
    const online = () => wake();
    window.addEventListener('online', online);
    setLost('');
    void (async () => {
      for (let wait = 5000; on; wait = Math.min(wait * 2, 30000))
        try {
          await latest.current.load(() => on);
          if (on) setLost('');
          return;
        } catch (e) {
          if (!on) return;
          setLost(latest.current.failed?.(e) || reason(e));
          if (refused(e)) return;
          await new Promise<void>((r) => {
            wake = r;
            setTimeout(r, wait);
          });
        }
    })();
    return () => {
      on = false;
      window.removeEventListener('online', online);
    };
  }, deps);
  return lost;
}
