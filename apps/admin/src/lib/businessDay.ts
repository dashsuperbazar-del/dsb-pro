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
