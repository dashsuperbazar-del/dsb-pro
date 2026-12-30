import { reportCrashes, type CrashReport } from '@dsb-pro/adapters';
import type { Crash } from './crash';

/**
 * The owner was told: the error, the page, the app's version, the phone and the time, and no names or amounts. An error's
 * text can hold them ("Ramesh 500" is not valid JSON), so it is never sent: only these phrases, where they stand in it.
 */
const PHRASES =
  /\b(?:Type|Range|Reference|Syntax|Runtime|Compile|Link|URI|Security|Abort|Timeout|Not(?:Found|Readable|Allowed|Supported)|Invalid(?:State|Access|Character)|Data(?:Clone)?|Constraint|Version|TransactionInactive|QuotaExceeded|Unknown|Encoding|Operation|Network)Error\b|Cannot (?:read|set) properties of (?:undefined|null)|(?:undefined|null) is not an object|is not (?:a function|defined|iterable|a constructor|valid JSON|a child of this node)|is (?:undefined|null)\b|before initialization|Assignment to constant variable|Maximum call stack size exceeded|too much recursion|Invalid (?:array length|time value|count value)|allocation failed|out of (?:memory|bounds)|bad_alloc|Cannot convert|Failed to execute|dynamically imported module|Importing a module script failed|Failed to fetch|Load failed|Unexpected (?:token|end of JSON input)|\bDSB_[A-Z0-9_]{2,60}/g;
/** What our own bill reader says when it stops. */
const OWN = /^Error: (download|canvas|stopped|helper)$/;
/** Our files only, with line and column; never a function's name. */
const PLACE = /\/(?:assets|reader)\/([\w.-]{1,80}\.m?js)(?:\?[^\s:)]*)?:(\d+):(\d+)/g;
const NO_SIGNAL = /Failed to fetch|Load failed|NetworkError|AbortError/;
const MONTH = 30 * 86400;

export function phoneText(ua: string, installed: boolean, memory?: number): string {
  const os = ua.match(/(Android|iPhone OS|CPU OS|Windows NT|Mac OS X) [\d._]+/)?.[0];
  const app =
    ua.match(/(?:SamsungBrowser|EdgA?|OPR|CriOS|FxiOS|Firefox)\/\d+/) ??
    ua.match(/Chrome\/\d+/) ??
    ua.match(/Version\/\d+/);
  return [
    os ?? 'other',
    app?.[0].replace('/', ' ').replace('Version', 'Safari'),
    installed && 'installed',
    memory && `${memory} GB`,
  ]
    .filter(Boolean)
    .join(' ')
    .slice(0, 80);
}

/** What leaves the phone. null: nothing of ours broke, or it is too old. */
export function toReport(c: Crash, now: number, phone: string): CrashReport | null {
  const all = `${c.text}\n${c.stack}`;
  const place = [...c.stack.matchAll(PLACE)].map((m) => `${m[1]}:${m[2]}:${m[3]}`);
  const ago = Math.max(0, Math.round((now - c.at) / 1000));
  if (ago > MONTH) return null;
  // Something added to the browser (a translator, a password keeper) ran into its own fault on our page.
  if (!place.length && /:\d+:\d+/.test(c.stack) && c.kind !== 'reader') return null;
  // A request without a signal is asked again by the page. It is no fault.
  if (c.kind === 'background' && NO_SIGNAL.test(c.text)) return null;
  const what = [
    ...(c.text.match(OWN)?.slice(1) ?? []),
    ...(all.match(PHRASES) ?? []),
    ...(/^(?:[0-9A-Z]{5}|PGRST\d{1,4})$/.test(c.code) ? [c.code] : []),
  ];
  return {
    id: c.id,
    kind: c.kind,
    what: [...new Set(what)].join('; ').slice(0, 200),
    place: place.slice(0, 9).join(' '),
    page: /^[a-z-]{0,40}$/.test(c.page) ? `/${c.page}` : '/other',
    version: /^[\w.-]{1,40}$/.test(c.version) ? c.version : 'other',
    phone,
    times: c.times,
    ago,
  };
}

let busy = false;
/** Sends what this phone noted and forgets it. Without a signal or a sign-in it waits for the next time. */
async function send(key: string, kept: () => Crash[]): Promise<void> {
  if (busy || !navigator.onLine) return;
  busy = true;
  try {
    const all = kept();
    if (!all.length) return;
    const phone = phoneText(
      navigator.userAgent,
      matchMedia('(display-mode: standalone)').matches,
      (navigator as { deviceMemory?: number }).deviceMemory,
    );
    const reports = all.flatMap((c) => toReport(c, Date.now(), phone) ?? []);
    if (reports.length) await reportCrashes(reports);
    // Read again: another may have been noted meanwhile.
    const left = kept().filter((c) => !all.some((a) => a.id === c.id));
    localStorage.setItem(key, JSON.stringify(left));
  } catch {
    // Kept for the next time. A failure here is never a crash of its own.
  } finally {
    busy = false;
  }
}

let started = false;
/** Once signed in: now, soon after each new one, and when the signal is back. `kept` reads what `crash.ts` noted. */
export function startCrashReports(key: string, kept: () => Crash[]): Promise<void> {
  if (!started) {
    started = true;
    let soon: ReturnType<typeof setTimeout>;
    const later = () => {
      clearTimeout(soon);
      soon = setTimeout(() => void send(key, kept), 2000);
    };
    addEventListener(key, later);
    addEventListener('online', later);
  }
  return send(key, kept);
}
