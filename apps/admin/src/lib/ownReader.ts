import { useEffect, useState } from 'preact/hooks';
import {
  billReaderMemory,
  fillBillScan,
  getAiDraftPhotos,
  getShopSettings,
  listItemAliases,
  startBillReading,
  type AiDraft,
  type AiDraftLine,
  type BillScan,
  type Item,
  type Party,
  type ReaderMemory,
} from '@dsb-pro/adapters';
import { canRead, readOnPhone, type BillDraft, type Known, type Progress } from '../reader';
import { base64Bytes } from './aiDraftPhoto';
import { readingSays } from './billReading';
import { keepReaderMemory, keptReaderMemory } from './offlineSync';

export { canRead };
/** 0113 (owner, 26 Dec: "build our own reader"): the app reads a bill on this phone and fills the waiting draft. */
export type ReaderShop = { shopId: string; today: string; items: Item[]; parties: Party[] };
type Kept = ReaderMemory & { shopName: string; aliases: [item: string, alias: string][] };

const same = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** The shop's items with all they are called, what they cost, and the writing seen before. */
export function knownFrom(kept: Kept, items: Item[]): Known {
  const names = new Map<string, string[]>();
  const call = (id: string, name: string) => names.set(id, [...(names.get(id) ?? []), name]);
  for (const [id, alias] of kept.aliases) call(id, alias);
  // A short form explained to Claude is a name of the item it meant, when there is one item of that name and the
  // same short form never meant another.
  const byName = new Map<string, string[]>();
  for (const i of items) byName.set(same(i.name), [...(byName.get(same(i.name)) ?? []), i.id]);
  const means = new Map<string, Set<string>>();
  for (const [, written, meaning] of kept.hints) {
    const to = byName.get(same(meaning)) ?? [];
    const key = same(written);
    means.set(key, new Set([...(means.get(key) ?? []), ...(to.length === 1 ? to : ['?'])]));
  }
  for (const [written, ids] of means)
    if (ids.size === 1 && !ids.has('?')) call([...ids][0]!, written);
  return {
    items: items.map((i) => ({
      id: i.id,
      name: i.name,
      units: ([1, 2, 3] as const).flatMap((level) => {
        const name = i[`unit${level}`];
        const holds = level === 1 && i.unit2 && i.conv1 ? { holds: Number(i.conv1) } : {};
        return name ? [{ level, name, ...holds }] : [];
      }),
      also: names.get(i.id) ?? [],
    })),
    bought: kept.bought.map(([itemId, partyId, level, paise]) => ({
      itemId,
      partyId,
      level,
      paise,
    })),
    written: kept.written.map(([partyId, text, itemId, level]) => ({
      partyId,
      text,
      itemId,
      level,
    })),
  };
}

/** Read again for every bill: the last one may just have been posted. Without a signal, as it was last time. */
async function memoryOf(shopId: string): Promise<Kept> {
  try {
    const [memory, shop, aliases] = await Promise.all([
      billReaderMemory(shopId),
      getShopSettings(shopId),
      listItemAliases(),
    ]);
    const kept: Kept = {
      ...memory,
      shopName: shop.name,
      aliases: aliases.map((a) => [a.item_id, a.alias]),
    };
    await keepReaderMemory(shopId, kept).catch(() => undefined);
    return kept;
  } catch (e) {
    const kept = await keptReaderMemory<Kept>(shopId).catch(() => null);
    if (kept) return kept;
    throw e;
  }
}

const mb = (n: number) => Math.max(1, Math.round(n / 1e6));
const step = (p: Progress) =>
  'got' in p
    ? `Getting the reader, this once: ${mb(p.got)} of ${mb(p.of)} MB`
    : `Reading here… page ${p.page} of ${p.of}`;
const why = (e: unknown) =>
  /download|fetch|network/i.test((e as Error).message)
    ? 'the reader could not be downloaded. It comes with the first bill read with a good signal'
    : /stopped/.test((e as Error).message)
      ? 'this phone stopped the reading, it may be short of memory'
      : (e as Error).message;

type Said = { supplierId: string | null; supplierName: string | null; note: string | null };
async function read(shop: ReaderShop, said: Said, photos: Blob[], tell: (says: string) => void) {
  tell('Reading here…');
  const kept = await memoryOf(shop.shopId);
  const about = {
    ...said,
    today: shop.today,
    shopName: kept.shopName,
    parties: shop.parties.map((p) => ({ id: p.id, name: p.name, gstin: p.gstin })),
  };
  globalThis.dsbCrash?.reading(true);
  try {
    return await readOnPhone(photos, about, knownFrom(kept, shop.items), (p) => tell(step(p)));
  } catch (e) {
    globalThis.dsbCrash?.('reader', e);
    throw e;
  } finally {
    globalThis.dsbCrash?.reading(false);
  }
}

/** What is being read now, and what became of bills that stay in the list: scan id → words. */
type Doing = Record<string, { says: string; busy: boolean }>;
let doing: Doing = {};
const hear = new Set<() => void>();
function tell(id: string, now: Doing[string] | null) {
  const { [id]: _, ...rest } = doing;
  void _;
  doing = now ? { ...rest, [id]: now } : rest;
  hear.forEach((f) => f());
}
export function useReading(): Doing {
  const [, again] = useState(0);
  useEffect(() => {
    const f = () => again((n) => n + 1);
    hear.add(f);
    return () => void hear.delete(f);
  }, []);
  return doing;
}

/**
 * Bills this phone reads by itself: the ones it sent, or answered. How often it tried is kept, so a phone that closes
 * the app for want of memory does not try the same bill for ever.
 */
const TRIES = 'dsb-own-reader';
const MOST = 2;
function tries(): Record<string, number> {
  try {
    const all = JSON.parse(localStorage.getItem(TRIES) ?? '{}') as unknown;
    return all && typeof all === 'object' ? (all as Record<string, number>) : {};
  } catch {
    return {};
  }
}
function setTries(id: string, n: number | null) {
  const { [id]: _, ...rest } = tries();
  void _;
  try {
    const all = Object.entries(n === null ? rest : { ...rest, [id]: n });
    localStorage.setItem(TRIES, JSON.stringify(Object.fromEntries(all.slice(-50))));
  } catch {
    // No room to note it: then nothing is read by itself, only on a tap.
  }
}
const photosOf = new Map<string, Blob[]>();
/** This phone has the bill in hand: it reads it as soon as the server lists it. */
export function readItHere(scanId: string, photos?: Blob[]) {
  if (!canRead()) return;
  if (photos) photosOf.set(scanId, photos);
  tell(scanId, null);
  setTries(scanId, 0);
}
export const readsItself = (s: BillScan) =>
  canRead() && !s.scan_problem && !doing[s.id] && (tries()[s.id] ?? MOST) < MOST;
/** Claude was asked for this bill. */
const ASKED = 99;
/** The app was closed before Claude was asked, or closed by the phone while it read. */
export const leftForClaude = (s: BillScan) =>
  canRead() && !s.scan_problem && !doing[s.id] && (tries()[s.id] ?? 0) >= MOST;

/** Bills for Claude: when the server got each, and why it is not read here. */
const forClaude = new Map<string, { since: number; why: string }>();
const SOON = 45_000;
const MINUTE = 60_000;
let start: ReturnType<typeof setTimeout> | undefined;
let notBefore = 0;
let again = 0;
/**
 * What the app cannot read goes to Claude by itself (owner, 31 Dec): no tap, no wait for the 4-hour check. Every start is a
 * run of the owner's plan: it waits a little for the next bill, one start is for all of them, none comes while the last
 * one may still be at work, and none twice for a bill. `since`: when the server got it; left out for one given back just now.
 */
export function giveToClaude(shopId: string, id: string, since = Infinity, why = '', hint = '') {
  const back = since === Infinity;
  if (!back && (tries()[id] ?? 0) >= ASKED) return;
  // Noted on the phone: when the app is closed before that, it asks when it is opened again.
  setTries(id, MOST);
  forClaude.set(id, { since, why });
  tell(id, { says: `${why} It goes to Claude. ${hint}`.trim(), busy: false });
  if (back) notBefore = 0;
  startSoon(shopId, back ? 3000 : SOON);
}
function startSoon(shopId: string, wait: number) {
  clearTimeout(start);
  start = setTimeout(() => void startClaude(shopId), Math.max(wait, notBefore - Date.now()));
}
async function startClaude(shopId: string) {
  if (Object.values(doing).some((d) => d.busy)) return startSoon(shopId, SOON);
  // One that was read here meanwhile, after a tap, is no longer among them.
  const bills = [...forClaude].filter(([id]) => doing[id]);
  forClaude.clear();
  if (!bills.length) return;
  const say = (text: string) => {
    for (const [id, { why }] of bills)
      if (doing[id] && !doing[id].busy) tell(id, { says: `${why} ${text}`.trim(), busy: false });
  };
  const later = (which: typeof bills, wait: number) => {
    for (const [id, bill] of which) if (!forClaude.has(id)) forClaude.set(id, bill);
    notBefore = Date.now() + wait;
    startSoon(shopId, 0);
  };
  const r = await startBillReading(shopId).catch((e: Error) => e);
  if (r instanceof Error) {
    if (!/offline/i.test(r.message)) return say(`Claude was not asked: ${r.message}`);
    say('No signal: Claude is asked when it is back.');
    return later(bills, 2 * MINUTE);
  }
  if (r.state === 'none') return bills.forEach(([id]) => (setTries(id, null), tell(id, null)));
  say(readingSays(r).text);
  // The limit, or a key that ran out: the 4-hour check tries, and so does the app when it is opened again.
  if (r.state === 'failed') return;
  // The server's own two times: the clock of the phone may be wrong.
  const run = r.next ? Date.parse(r.next) - Date.parse(r.since!) : 3 * MINUTE;
  notBefore = Date.now() + run;
  // The answer got lost on the way, or Claude was at work before these came: it may not have seen them.
  const left = r.state === 'started' ? [] : bills.filter(([, b]) => r.state === 'lost' || b.since > Date.parse(r.since!)); // prettier-ignore
  for (const b of bills) if (!left.includes(b)) setTries(b[0], ASKED);
  again = left.length && again < 3 ? again + 1 : 0;
  if (again) later(left, run);
}

/** The bills the owner wants read here, however unclear. */
const tapped = new Set<string>();

/**
 * Reads one waiting bill here and fills its draft. True when its draft is there now, whoever read it. Writing it could
 * hardly read waits for Claude, unless the owner tapped to have it read here (`anyway`).
 */
export async function readScan(shop: ReaderShop, s: BillScan, anyway = false): Promise<boolean> {
  if (doing[s.id]?.busy) return false;
  // Also when its names were changed meanwhile, and it is read once more.
  if (anyway) tapped.add(s.id);
  const say = (says: string) => tell(s.id, { says, busy: true });
  say('Reading here…');
  setTries(s.id, (tries()[s.id] ?? 0) + 1);
  const unread = (why: string, hint?: string) => {
    tell(s.id, { says: why, busy: false });
    // One that Claude gave back already would only come back again.
    if (!s.scan_problem) giveToClaude(shop.shopId, s.id, Date.parse(s.created_at), why, hint);
  };
  try {
    const photos =
      photosOf.get(s.id) ??
      (await getAiDraftPhotos(s.id)).map((p) => new Blob([base64Bytes(p.data)], { type: p.mime }));
    const said = {
      supplierId: s.scan_supplier_id,
      supplierName: s.scan_supplier_name,
      note: s.scan_note,
    };
    const bill = await read(shop, said, photos, say);
    if (!bill) {
      unread('The app found no item lines on it.');
      return false;
    }
    const { poor, ...draft } = bill;
    if (poor && !tapped.has(s.id)) {
      unread('Too unclear for the app.', 'Read here makes a draft of it anyway.');
      return false;
    }
    const became = await fillBillScan(s.id, {
      ...draft,
      scan_note: s.scan_note,
      scan_supplier_id: s.scan_supplier_id,
      scan_supplier_name: s.scan_supplier_name,
      version: s.version,
    });
    if (became === 'changed') {
      // The list brings the new names, and it is read again with them.
      setTries(s.id, 0);
      tell(s.id, null);
      return false;
    }
    photosOf.delete(s.id);
    setTries(s.id, null);
    tell(s.id, null);
    return true;
  } catch (e) {
    // Nothing is wrong with the bill: the phone tries once more when the app is opened again.
    const says = `Not read here: ${why(e)}.`;
    if ((tries()[s.id] ?? 0) < MOST) tell(s.id, { says, busy: false });
    else unread(says);
    return false;
  }
}

/** Without a signal nothing can be sent: the bill is read here and becomes a draft on this phone only. */
export async function readUnsent(
  shop: ReaderShop & { tenantId: string },
  said: Said,
  photos: Blob[],
  say: (says: string) => void,
): Promise<{ draft: AiDraft; lines: AiDraftLine[] } | null> {
  const bill = await read(shop, said, photos, say).catch((e) => {
    throw new Error(why(e));
  });
  return bill && localDraft(bill, shop, said);
}

/** The same rows the server makes of a reading (0113 dsb_draft_lines). */
export function localDraft(
  bill: BillDraft,
  shop: { shopId: string; tenantId: string },
  said: Said,
): { draft: AiDraft; lines: AiDraftLine[] } {
  const id = crypto.randomUUID();
  return {
    draft: {
      id,
      tenant_id: shop.tenantId,
      shop_id: shop.shopId,
      supplier_id: bill.supplier_id ?? null,
      proposed_supplier_name: bill.proposed_supplier_name ?? null,
      bill_no: bill.bill_no ?? null,
      bill_date: bill.bill_date ?? null,
      printed_total_paise: bill.printed_total_paise ?? null,
      paid_cash_marked: false,
      ai_note: bill.ai_note ?? null,
      status: 'in_review',
      version: 1,
      purchase_bill_id: null,
      review_note: null,
      created_at: new Date().toISOString(),
      scan_note: said.note,
      read_by: 'phone',
    },
    lines: bill.lines.map((l, i) => {
      const unclear = l.flags.includes('name_unclear') && !!l.item_id;
      return {
        id: `${id}:${i + 1}`,
        draft_id: id,
        draft_version: 1,
        line_no: i + 1,
        item_id: unclear ? null : (l.item_id ?? null),
        proposed_item_name: l.proposed_item_name ?? null,
        unit_level: l.unit_level,
        qty: l.qty,
        unit_price_paise: l.unit_price_paise,
        printed_line_total_paise: l.printed_line_total_paise ?? null,
        source_text: l.source_text,
        confidence: l.confidence,
        flags: l.flags,
        received_qty: l.received_qty ?? null,
        proposed_item: unclear
          ? { ...l.proposed_item, guess_item_id: l.item_id }
          : (l.proposed_item ?? null),
        photo_strip: l.strip,
      };
    }),
  };
}
