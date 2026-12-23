import { useEffect, useRef } from 'preact/hooks';
import { getShopBusinessDate } from '@dsb-pro/adapters';
import { getOfflineBusinessDate } from './offlineSync';

/** The phone's calendar date (YYYY-MM-DD). */
export function localToday() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
/**
 * Today without the server's answer: the latest of the date the page already has, the last sync's and the phone's
 * (the supplier payment rule). The last sync's alone can be days old and would misdate the entry.
 */
export const offlineToday = async (known = '') =>
  [known, (await getOfflineBusinessDate().catch(() => null)) ?? '', localToday()].sort().pop()!;
/** The shop's date from the server; without a signal, or on a line that brings nothing, `offlineToday`. */
export const shopToday = async (shopId: string, known = '') =>
  (navigator.onLine &&
    (await Promise.race([
      getShopBusinessDate(shopId),
      new Promise<null>((done) => {
        window.addEventListener('offline', () => done(null), { once: true });
        setTimeout(() => done(null), 3000);
      }),
    ]).catch((e) => {
      if (navigator.onLine) throw e;
    }))) ||
  offlineToday(known);

/**
 * For what a page cannot work without (its shop, the shop's date): asks every 5 s until there is an answer, while the
 * page is open. One lost answer used to leave the form dead until the page was opened again.
 */
export function useAsk(say: (text: string) => void) {
  const gone = useRef(false);
  useEffect(() => () => void (gone.current = true), []);
  return async <T>(question: () => Promise<T>): Promise<T> => {
    for (let failed = false; ; failed = true)
      try {
        const answer = await question();
        if (failed) say('');
        return answer;
      } catch (e) {
        if (gone.current) throw e;
        say('Your shop could not be read yet. Trying again…');
        await new Promise((r) => setTimeout(r, 5000));
      }
  };
}

/**
 * A page left open overnight: once the phone's day passes the page's `day`, the shop's date is asked again and
 * `moved` gets it. A date field takes it only while it still holds `day`: a date the user typed stays.
 */
export function useNewDay(shopId: string, day: string, moved: (now: string) => void) {
  const latest = useRef(moved);
  latest.current = moved;
  useEffect(() => {
    if (!shopId || !day) return;
    let live = true;
    // A phone whose clock already runs ahead of the shop's day never decides it: only the server does.
    const ahead = localToday() > day;
    const check = () => {
      if (!document.hidden && localToday() > day)
        void (ahead ? getShopBusinessDate(shopId) : shopToday(shopId, day)).then(
          (now) => live && now > day && latest.current(now),
          () => undefined, // asked again at the next check
        );
    };
    const timer = setInterval(check, 30_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [shopId, day]);
}
