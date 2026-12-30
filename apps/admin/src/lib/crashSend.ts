import { reportCrashes, type CrashReport } from '@dsb-pro/adapters';
import type { Crash } from './crash';

/**
 * The owner was told: the error, the page, the app's version, the phone and the time, and no names or amounts. An error's
 * text can hold them ("Ramesh 500" is not valid JSON), so it is never sent: only these phrases, where they stand in it.
 */
const PHRASES =
  /\b[A-Z][A-Za-z]{2,30}Error\b|Cannot (?:read|set) properties of (?:undefined|null)|(?:undefined|null) is not an object|is not (?:a function|defined|iterable|a constructor|valid JSON|a child of this node)|is (?:undefined|null)\b|before initialization|Assignment to constant variable|Maximum call stack|too much recursion|Invalid (?:array length|time value|count value)|allocation failed|[Oo]ut of (?:memory|bounds)|bad_alloc|Cannot convert|Failed to execute|imported module|module script|preload CSS|Failed to fetch|Load failed|Unexpected (?:token|end of JSON input)|did not start in time|\bDSB_[A-Z0-9_]{2,60}/g;
/** What our own bill reader says when it stops. */
const OWN = /^Error: (download|canvas|stopped|helper)$/;
/** A fault inside a function of our server: its name (packages/adapters/src/client.ts). */
const SERVER = /^server: (\w{3,60})$/;
/** Our files only, with line and column; never a function's name. */
const PLACE = /\/(?:assets|reader)\/([\w.-]{1,70}\.m?js)(?:\?[^\s:)]*)?:(\d{1,7}):(\d{1,7})/g;
/** The file of a page that did not open. */
const FILE = /\/assets\/([\w.-]{1,70}\.(?:js|css))/;
const DAY = 86400;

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
  const file = c.kind === 'load' && c.text.match(FILE);
  const place = file
    ? [`${file[1]}:1:1`]
    : [...c.stack.matchAll(PLACE)].map((m) => `${m[1]}:${m[2]}:${m[3]}`);
  const ago = Math.max(0, Math.round((now - c.at) / 1000));
  if (ago > 30 * DAY) return null;
  // Something added to the browser (a translator, a password keeper) ran into its own fault on our page.
  if (!place.length && /:\d+:\d+/.test(c.stack) && c.kind !== 'reader') return null;
  const what = [
    ...(c.text.match(OWN)?.slice(1) ?? c.text.match(SERVER)?.slice(1) ?? []),
    ...(all.match(PHRASES) ?? []),
    ...(/^(?:(?:[02-5][0-9A-Z]|P0|XX)[0-9A-Z]{3}|PGRST\d{1,4})$/.test(c.code) ? [c.code] : []),
  ];
  return {
    id: c.id,
    kind: c.kind,
    what: [...new Set(what)].join('; ').slice(0, 200),
    place: place.slice(0, 9).join(' '),
    page: /^[a-z-]{0,40}$/.test(c.page) ? `/${c.page}` : '/other',
    // Not filled in: a version built by hand.
    version: /^[\w.-]{1,40}$/.test(`${c.version}`) ? `${c.version}` : 'dev',
    phone,
    times: c.times,
    ago,
  };
}

const KEY = 'dsb-crashes';
const noted = () => (JSON.parse(localStorage.getItem(KEY) ?? '[]') as Crash[]).filter(Boolean);
function keep(all: Crash[]) {
  const left = all.filter((c) => !c.sent || Date.now() - c.at < DAY * 1000);
  if (left.length) localStorage.setItem(KEY, JSON.stringify(left));
  else localStorage.removeItem(KEY);
}
let busy = false;
/**
 * Sends what this phone noted. A sent note stays for a day, so that the same fault again is the same report with a higher
 * count, told at 2, 4, 8 … times. Without a signal or a sign-in, or when the server has enough for today, it waits.
 */
export async function sendCrashes(): Promise<void> {
  if (busy || !navigator.onLine) return;
  busy = true;
  try {
    const phone = phoneText(
      navigator.userAgent,
      matchMedia('(display-mode: standalone)').matches,
      (navigator as { deviceMemory?: number }).deviceMemory,
    );
    for (const c of noted()) {
      if (c.times < 2 * (c.sent ?? 0)) continue;
      const report = toReport(c, Date.now(), phone);
      // One at a time: what the server has no more room for today does not hold up the others.
      if (report) await reportCrashes([report]);
      // Read again: another may have been noted meanwhile.
      keep(noted().map((o) => (o.id === c.id ? { ...o, sent: c.times } : o)));
    }
    keep(noted());
  } catch {
    // Kept for the next time. A failure here is never a crash of its own.
  } finally {
    busy = false;
  }
}
