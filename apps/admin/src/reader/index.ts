import type { Known } from './names';
import type { About, BillDraft } from './readBill';
import type { Ask, Tell } from './worker';

export type { About, BillDraft, Known };
export type Progress = { got: number; of: number } | { page: number; of: number };

let worker: Worker | null = null;
let rest: ReturnType<typeof setTimeout> | undefined;
let turn: Promise<unknown> = Promise.resolve();

/** Without these the phone's browser is too old to read bills. */
export const canRead = () =>
  typeof Worker !== 'undefined' &&
  typeof WebAssembly !== 'undefined' &&
  typeof OffscreenCanvas !== 'undefined' &&
  typeof createImageBitmap !== 'undefined';

function stop() {
  worker?.terminate();
  worker = null;
}

/**
 * Reads the pages of one bill on this phone. Nothing is sent anywhere. Bills are read one after another. The models
 * stay in memory for a minute for the next bill, then the memory is given back.
 */
export function readOnPhone(
  photos: Blob[],
  about: About,
  known: Known,
  onProgress?: (p: Progress) => void,
): Promise<BillDraft | null> {
  const job = () =>
    new Promise<BillDraft | null>((yes, no) => {
      clearTimeout(rest);
      const w = (worker ??= new Worker(new URL('./worker.ts', import.meta.url), {
        type: 'module',
      }));
      // A phone that closes the thread for want of memory says nothing: silence for this long means it is gone.
      let quiet: ReturnType<typeof setTimeout>;
      const end = (keep: boolean) => {
        clearTimeout(quiet);
        w.onmessage = w.onerror = null;
        if (keep) rest = setTimeout(stop, 60_000);
        else stop();
      };
      const fail = (why: string, stack?: string) => {
        end(false);
        no(Object.assign(new Error(why), stack && { stack }));
      };
      const wait = () => {
        clearTimeout(quiet);
        quiet = setTimeout(() => fail('stopped'), 240_000);
      };
      wait();
      w.onerror = (e) => fail(e.message || 'stopped');
      w.onmessage = (e: MessageEvent<Tell>) => {
        const m = e.data;
        wait();
        if ('failed' in m) fail(m.failed, m.stack);
        else if ('bill' in m) {
          end(true);
          yes(m.bill);
        } else if ('got' in m || 'page' in m) onProgress?.(m);
      };
      w.postMessage({ do: 'bill', photos, about, known } satisfies Ask);
    });
  const mine = turn.then(job, job);
  turn = mine.catch(() => undefined);
  return mine;
}
