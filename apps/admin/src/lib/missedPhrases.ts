// Quick Bill missed-phrase log: what the entry bar did not understand, kept on this phone
// only (per shop), so the owner can see which words to teach the parser. No money data.
export type MissWhy = 'not understood' | 'not in items' | 'asked';
export type Miss = { text: string; why: MissWhy; picked?: string; n: number; at: number };

const MAX = 100;
const key = (shopId: string) => `dsb-qb-misses:${shopId}`;
const norm = (t: string) => t.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 120);

function read(shopId: string): Miss[] {
  try {
    const v = JSON.parse(localStorage.getItem(key(shopId)) ?? '[]') as unknown;
    return Array.isArray(v)
      ? (v as Miss[]).filter(
          (m) => typeof m?.text === 'string' && Number.isFinite(m.n) && Number.isFinite(m.at),
        )
      : [];
  } catch {
    return [];
  }
}
function write(shopId: string, list: Miss[]) {
  try {
    const keep = [...list].sort((a, b) => b.at - a.at).slice(0, MAX);
    localStorage.setItem(key(shopId), JSON.stringify(keep));
  } catch {
    // private mode / full storage: the log is a convenience, billing does not depend on it
  }
}

export function recordMiss(shopId: string, text: string, why: MissWhy, now = Date.now()) {
  const t = norm(text);
  if (!shopId || t.length < 2) return;
  const list = read(shopId);
  const m = list.find((x) => x.text === t);
  if (m) {
    m.n += 1;
    m.at = now;
    m.why = why;
  } else list.push({ text: t, why, n: 1, at: now });
  write(shopId, list);
}

/** What the person picked after the bar asked or did not know the word. */
export function recordPick(shopId: string, text: string, picked: string, now = Date.now()) {
  const t = norm(text);
  const list = read(shopId);
  const m = list.find((x) => x.text === t);
  if (!m) return;
  m.picked = picked.slice(0, 80);
  m.at = now;
  write(shopId, list);
}

/** Most frequent first, then most recent. */
export function listMisses(shopId: string): Miss[] {
  return read(shopId).sort((a, b) => b.n - a.n || b.at - a.at);
}

export function clearMisses(shopId: string) {
  try {
    localStorage.removeItem(key(shopId));
  } catch {
    // ignore
  }
}

export function missesAsText(list: readonly Miss[]): string {
  return list
    .map((m) => `${m.n}× "${m.text}" — ${m.why}${m.picked ? ` → picked ${m.picked}` : ''}`)
    .join('\n');
}
