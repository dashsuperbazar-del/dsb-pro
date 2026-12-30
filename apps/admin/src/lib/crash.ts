/**
 * 0115 (owner, 30 Dec: "build the crash reports"): what broke is noted on the phone at once, because the app may be gone a
 * moment later. It stays there as it is; `crashSend.ts` sends on what holds no name, amount or word of a bill.
 */
export type CrashKind = 'page' | 'background' | 'load' | 'reader' | 'closed';
export type Crash = {
  id: string;
  kind: CrashKind;
  text: string;
  code: string;
  stack: string;
  page: string;
  version: string;
  at: number;
  times: number;
};
export const CRASHES = 'dsb-crashes';

export function crashesHere(): Crash[] {
  try {
    const all = JSON.parse(localStorage.getItem(CRASHES)!) as unknown;
    return Array.isArray(all) ? (all as Crash[]) : [];
  } catch {
    return [];
  }
}

let noted = 0;
export function crash(kind: CrashKind, e?: unknown) {
  // One that comes back all the time must not keep the phone busy.
  if (++noted > 40) return;
  try {
    const x = (e ?? {}) as Partial<Error> & { code?: unknown };
    const text = `${x.name ?? ''}: ${x.message ?? ''}`.slice(0, 500);
    const stack = `${x.stack ?? ''}`.slice(0, 3000);
    // The first part of the address only: what follows can be a key (/join/…).
    const page = location.pathname.slice(import.meta.env.BASE_URL.length).split('/')[0]!;
    const all = crashesHere();
    const same = all.find(
      (c) => c.kind === kind && c.text === text && c.stack === stack && c.page === page,
    );
    if (same) same.times++;
    else
      all.push({
        id: crypto.randomUUID(),
        kind,
        text,
        code: `${x.code ?? ''}`,
        stack,
        page,
        version: import.meta.env.VITE_APP_VERSION ?? 'dev',
        at: Date.now(),
        times: 1,
      });
    localStorage.setItem(CRASHES, JSON.stringify(all.slice(-10)));
    dispatchEvent(new Event(CRASHES));
  } catch {
    // No room, or no storage: then it is not noted.
  }
}
