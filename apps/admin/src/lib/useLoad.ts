import { useEffect, useRef } from 'preact/hooks';
import { errorText } from './friendlyError';
import { refused } from './routeSnapshot';

type Say = (next: (shown: string | null) => string) => void;

/**
 * What a page reads when it opens, and again whenever `deps` change. A lost answer is asked again after 5 s, then
 * less often (30 s at most), and at once when the phone is back online: one lost answer used to leave the page empty
 * until it was opened again. Only a refusal (role, membership) is final.
 *
 * `load` checks `live()` after each answer: false once `deps` moved on or the page closed, so a slow answer is never
 * shown under another day or party. `failed` may return the sentence to show in place of the usual one.
 */
export function useLoad(
  load: (live: () => boolean) => Promise<unknown>,
  deps: unknown[],
  say: Say,
  failed?: (e: unknown) => string | void,
) {
  const latest = useRef({ load, failed });
  latest.current = { load, failed };
  useEffect(() => {
    let on = true;
    let said = '';
    let wake: () => void = () => undefined;
    const online = () => wake();
    window.addEventListener('online', online);
    void (async () => {
      for (let wait = 5000; on; wait = Math.min(wait * 2, 30000))
        try {
          await latest.current.load(() => on);
          if (on && said) say((shown) => (shown === said ? '' : (shown ?? '')));
          return;
        } catch (e) {
          if (!on) return;
          const final = refused(e);
          const own = latest.current.failed?.(e);
          const text =
            own || (final ? errorText(e) : 'This page could not be read yet. Trying again…');
          said = text;
          say(() => text);
          if (final) return;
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
}
