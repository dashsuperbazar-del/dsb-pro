import { errorSays } from '../lib/friendlyError';
import '../quickBill.css';
// Quick Bill (owner decisions 4 Dec 2026). A calculator-fast way to BUILD a bill; it never posts a sale.
// Each of Bill 1/2/3 is a held cart tagged 'quick', saved on this device on every change (and when the app is
// hidden). Charge opens the normal POS checkout with that cart, which posts it through the existing sale path.
// Owner/manager only (staff bill through the POS).
import {
  canonicalQuantity,
  normalizeUnitWord,
  parseRupeesToPaise,
  parseSmartEntry,
  searchQuickItems,
  stepQty,
  toRupeeString,
} from '@dsb-pro/core';
import type { HeldCartLine, HeldCartRecord } from '@dsb-pro/sync';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { route } from 'preact-router';
import { haptic } from '../lib/haptics';
import { VoiceEntryButton } from '../components/VoiceEntryButton';
import { speechRecognitionCtor, voiceToEntry } from '../lib/voiceEntry';
import { CameraScanner } from '../components/CameraScanner';
import { FullScreenPage } from '../components/FullScreenPage';
import { SavedNames } from '../components/SavedNames';
import { MissedPhrases } from '../components/MissedPhrases';
import { recordMiss, recordPick, type MissWhy } from '../lib/missedPhrases';
import { appRoute } from '../lib/paths';
import { addQuantity, defaultSellLevel, pickPrice } from '../lib/posPicker';
import { firstPack, packAgain, useCartonSizes } from '../lib/cartonSizes';
import { SellUnits } from '../components/SellUnits';
import {
  QUICK_SLOTS,
  lineAmountPaise,
  quickTotal,
  resolveSmart,
  switchKind,
  type Kind,
  type QbItem,
  type QbPrice,
  type Slot,
  readIncoming,
} from '../lib/quickSale';
import {
  findItemByBarcode,
  listCurrentPrices,
  listItemAliases,
  listItems,
  saveItemAlias,
  type ItemAlias,
} from '@dsb-pro/adapters';
import {
  cartonPricesOf,
  findOfflineBarcode,
  getOfflineItems,
  getOfflinePrices,
  getOfflineRuntimeIdentity,
  listHeldCartsForShop,
  saveQuickCart,
  setQuickCheckoutFlag,
  waitForOfflineRuntime,
} from '../lib/offlineSync';

const money = (p: number) => toRupeeString(p);
const GST_CHIPS = [0, 500, 1200, 1800, 2800];
type Draft = { lines: HeldCartLine[]; kind: Kind };
const EMPTY: Draft = { lines: [], kind: 'retail' };
const usesKey = (shop: string) => `dsb-pro:qb:uses:${shop}`;
const recentKey = (shop: string) => `dsb-pro:qb:recent:${shop}`;
const speedKey = (shop: string) => `dsb-pro:qb:speed:${shop}`;
type Speed = { secs: number; lines: number };
const lastQtyKey = (shop: string) => `dsb-pro:qb:lastqty:${shop}`;
const lastBillKey = (shop: string) => `dsb-pro:qb:last:${shop}`;
const pendingLastKey = (shop: string, slot: number) => `dsb-pro:qb:charged:${shop}:${slot}`;
const slotKey = (shop: string) => `dsb-pro:qb:slot:${shop}`;
const readJson = <T,>(k: string, d: T): T => {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : d;
  } catch {
    return d;
  }
};
const writeJson = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    // storage full or blocked: only conveniences are lost, never the bill (that is in Dexie)
  }
};
const tick = haptic.tap;
const unitOf = (item: QbItem, level: 1 | 2 | 3, pack?: number) =>
  ((level === 1 ? item.unit1 : level === 2 ? item.unit2 : item.unit3) ?? item.unit1) +
  (pack === undefined ? '' : ` of ${pack}`);

export function QuickBillScreen() {
  const [shopId, setShopId] = useState('');
  const [role, setRole] = useState('');
  const [items, setItems] = useState<QbItem[]>([]);
  const [prices, setPrices] = useState<Map<string, QbPrice[]>>(new Map());
  const [slot, setSlot] = useState<Slot>(1);
  // 0109: an item bought in two carton sizes is billed in the one to use up first until the other is tapped.
  const sizes = useCartonSizes(shopId, slot);
  const packFor = (item: QbItem, level: 1 | 2 | 3) =>
    level === 1 ? firstPack(item as never, sizes?.get(item.id)) : undefined;
  const [drafts, setDrafts] = useState<Record<Slot, Draft>>({ 1: EMPTY, 2: EMPTY, 3: EMPTY });
  const [locked, setLocked] = useState<Set<Slot>>(new Set());
  const [amountOnly, setAmountOnly] = useState('');
  const startedAt = useRef<Partial<Record<Slot, number>>>({});
  // Undo reverses exactly the last smart-bar add (merges included), only while the bill is unchanged since.
  const lastAdd = useRef<{
    slot: Slot;
    before: HeldCartLine[];
    after: HeldCartLine[] | null;
  } | null>(null);
  const [choices, setChoices] = useState<{
    why: string;
    /** the phrase the person typed or said (missed-phrase log) */
    from: string;
    options: Array<{ label: string; text: string; learn?: { name: string; itemId: string } }>;
  } | null>(null);
  // 0096 saved names: the owner's own words for items, matched whole by the smart bar
  const [aliases, setAliases] = useState<ItemAlias[]>([]);
  const [missTick, setMissTick] = useState(0);
  const [learn, setLearn] = useState<{ name: string; itemId: string; itemName: string } | null>(
    null,
  );
  // K9: speech fills the Quick add box only; the owner checks it and taps Add (never auto-added).
  const [voiceLang, setVoiceLang] = useState<'en-IN' | 'hi-IN'>('en-IN');
  const [quick, setQuick] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [misc, setMisc] = useState<{ pricePaise: number; name: string; gstBp: number } | null>(
    null,
  );
  const [undo, setUndo] = useState<{ slot: Slot; line: HeldCartLine; at: number } | null>(null);
  const [ready, setReady] = useState(false);
  const pending = useRef<Record<number, Draft> | null>(null);
  const shopRef = useRef('');
  const longPress = useRef<{ timer?: number; held: boolean }>({ held: false });
  const timer = useRef<number | undefined>(undefined);
  const draft = drafts[slot];
  const canUse = role === 'owner' || role === 'manager';

  useEffect(() => {
    let alive = true;
    void (async () => {
      await waitForOfflineRuntime();
      const id = getOfflineRuntimeIdentity();
      if (!id || !alive) return;
      setShopId(id.shopId);
      shopRef.current = id.shopId;
      setRole(id.role);
      setSlot(readJson<Slot>(slotKey(id.shopId), 1));
      // Calculator "To bill": open the typed-line form with that amount (owner/manager only).
      const incoming =
        id.role === 'owner' || id.role === 'manager' ? readIncoming(id.shopId) : null;
      if (incoming) setMisc({ pricePaise: incoming, name: 'Misc', gstBp: 0 });
      const [cached, held] = await Promise.all([getOfflineItems(), listHeldCartsForShop('quick')]);
      if (!alive) return;
      setItems(cached as QbItem[]);
      if (navigator.onLine && (id.role === 'owner' || id.role === 'manager'))
        void listItemAliases()
          .then((rows) => alive && setAliases(rows))
          .catch(() => undefined); // offline or older server: the bar works without saved names
      // Same as the POS: the device cache first, then (online) the full list merged in.
      if (navigator.onLine)
        void listItems()
          .then((rows) => {
            if (!alive) return;
            const m = new Map<string, QbItem>((cached as QbItem[]).map((i) => [i.id, i]));
            for (const r of rows as QbItem[]) m.set(r.id, r);
            setItems([...m.values()]);
          })
          .catch(() => undefined);
      const next: Record<Slot, Draft> = { 1: EMPTY, 2: EMPTY, 3: EMPTY };
      const lock = new Set<Slot>();
      // A charged bill whose record is gone was sold: it becomes this device's "last bill".
      for (const s of QUICK_SLOTS) {
        const charged = readJson<HeldCartLine[] | null>(pendingLastKey(id.shopId, s), null);
        if (!charged) continue;
        if (!held.some((h) => h.label === `Quick ${s}`)) writeJson(lastBillKey(id.shopId), charged);
        if (!held.some((h) => h.label === `Quick ${s}` && h.atCheckout)) {
          try {
            localStorage.removeItem(pendingLastKey(id.shopId, s));
          } catch {
            // ignore
          }
        }
      }
      for (const r of held) {
        const s = Number(r.label.replace(/\D/g, '')) as Slot;
        if (!QUICK_SLOTS.includes(s)) continue;
        next[s] = {
          lines: r.lines,
          kind: (r.lines.find((l) => !l.freeText)?.priceKind ?? 'retail') as Kind,
        };
        if (r.atCheckout || (r.resumeToken && (r.resumingAt ?? 0) > Date.now() - 60_000))
          lock.add(s);
      }
      setDrafts(next);
      setLocked(lock);
      setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, []);

  // Prices for every item on screen (offline cache: works with no network).
  const neededIds = useMemo(() => {
    const ids = new Set<string>();
    for (const d of Object.values(drafts)) for (const l of d.lines) if (l.itemId) ids.add(l.itemId);
    return [...ids];
  }, [drafts]);
  const uses = useMemo(
    () => readJson<Record<string, number>>(usesKey(shopId), {}),
    [shopId, drafts],
  );
  // K1: tile positions stay put while billing (cashiers learn positions); order refreshes on the next visit.
  const usesAtOpen = useMemo(() => readJson<Record<string, number>>(usesKey(shopId), {}), [shopId]);
  const recent = useMemo(
    () =>
      readJson<string[]>(recentKey(shopId), [])
        .map((id) => items.find((i) => i.id === id))
        .filter((i): i is QbItem => !!i)
        .slice(0, 6),
    [shopId, items, drafts],
  );
  const tiles = useMemo(() => {
    const typed = quick.trim();
    const pool = typed
      ? searchQuickItems(
          items.map((i) => ({ ...i, uses: uses[i.id] ?? 0 })),
          typed.replace(/[\d.₹]+|rs|kg|g\b/gi, '').trim() || typed,
        )
      : [...items].sort(
          (a, b) =>
            (usesAtOpen[b.id] ?? 0) - (usesAtOpen[a.id] ?? 0) || a.name.localeCompare(b.name),
        );
    return pool.slice(0, 24);
  }, [items, uses, usesAtOpen, quick]);
  useEffect(() => {
    const want = [...new Set([...neededIds, ...tiles.map((t) => t.id)])].filter(
      (id) => !prices.has(id),
    );
    if (!want.length) return;
    let alive = true;
    const load = async (id: string): Promise<QbPrice[]> => [
      ...(await ownPrices(id)),
      ...(await cartonPricesOf(id)),
    ];
    const ownPrices = async (id: string): Promise<QbPrice[]> => {
      if (navigator.onLine) {
        try {
          return (await listCurrentPrices(id)) as QbPrice[];
        } catch {
          // fall back to the device cache
        }
      }
      return (await getOfflinePrices(id)) as QbPrice[];
    };
    void Promise.all(want.map(async (id) => [id, await load(id)] as const)).then((rows) => {
      if (alive) setPrices((m) => new Map([...m, ...rows]));
    });
    return () => {
      alive = false;
    };
  }, [neededIds, tiles]);

  // Durable save: debounced 300 ms, flushed at once when the app is hidden or closed.
  // Reads only refs, so the one listener set registered below always saves the latest drafts.
  const flushNow = async (): Promise<boolean> => {
    window.clearTimeout(timer.current);
    const p = pending.current;
    if (!p || !shopRef.current) return true; // nothing to save yet (kept until the shop is known)
    pending.current = null;
    try {
      for (const [s, d] of Object.entries(p)) await saveQuickCart(Number(s) as Slot, d.lines);
      return true;
    } catch (e) {
      pending.current = { ...p, ...(pending.current ?? {}) };
      setErr(String(e instanceof Error ? e.message : e));
      return false;
    }
  };
  const flush = () => void flushNow();
  useEffect(() => {
    const onHide = () => document.visibilityState === 'hidden' && flush();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', flush);
    return () => {
      flush();
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', flush);
    };
  }, []);
  function update(s: Slot, fn: (d: Draft) => Draft) {
    if (locked.has(s)) {
      setErr('This bill is at the POS checkout. Finish the sale there, or tap "Cancel checkout".');
      return;
    }
    setDrafts((all) => {
      const d = fn(all[s]);
      pending.current = { ...(pending.current ?? {}), [s]: d };
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, 300);
      return { ...all, [s]: d };
    });
  }

  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const priceOf = (l: HeldCartLine) => {
    if (l.freeText) return l.freeText.unitPricePaise;
    if (l.typedPricePaise !== undefined) return l.typedPricePaise;
    const p = prices.get(l.itemId);
    return p ? (pickPrice(p, shopId, l.priceKind, l.unitLevel, l.pack)?.price_paise ?? null) : null;
  };
  const speed = useMemo(() => {
    const list = readJson<Speed[]>(speedKey(shopId), []).slice(0, 20);
    if (!list.length) return null;
    const avg = (f: (x: Speed) => number) =>
      Math.round((list.reduce((a, x) => a + f(x), 0) / list.length) * 10) / 10;
    return { n: list.length, secs: avg((x) => x.secs), lines: avg((x) => x.lines) };
  }, [shopId, locked]);
  const amounts = draft.lines.map((l) => lineAmountPaise(l, priceOf(l)));
  const totals = quickTotal(amounts);

  function addLine(line: HeldCartLine) {
    setErr('');
    if (!draft.lines.length) startedAt.current[slot] = Date.now();
    update(slot, (d) => {
      const at = d.lines.findIndex(
        (l) =>
          !l.freeText &&
          !line.freeText &&
          l.typedPricePaise === undefined && // a typed price never merges into a list-price line
          line.typedPricePaise === undefined &&
          line.discountPaise === 0 &&
          l.itemId === line.itemId &&
          l.unitLevel === line.unitLevel &&
          l.pack === line.pack &&
          l.priceKind === line.priceKind &&
          l.discountPaise === 0,
      );
      if (at >= 0) {
        const sum = addQuantity(String(d.lines[at]!.qty), String(line.qty));
        if (sum) return { ...d, lines: d.lines.map((l, i) => (i === at ? { ...l, qty: sum } : l)) };
      }
      return { ...d, lines: [...d.lines, line] };
    });
    if (line.itemId) {
      const u = readJson<Record<string, number>>(usesKey(shopId), {});
      u[line.itemId] = (u[line.itemId] ?? 0) + 1;
      writeJson(usesKey(shopId), u);
      writeJson(
        recentKey(shopId),
        [
          line.itemId,
          ...readJson<string[]>(recentKey(shopId), []).filter((x) => x !== line.itemId),
        ].slice(0, 12),
      );
      const lq = readJson<Record<string, string>>(lastQtyKey(shopId), {});
      lq[line.itemId] = String(line.qty);
      writeJson(lastQtyKey(shopId), lq);
    }
  }

  const missingPrice = (item: QbItem, level: 1 | 2 | 3, pack: number | undefined, kind: Kind) =>
    pack === undefined
      ? `${item.name} has no ${kind} price. Set it in Items Price Desk or Inventory first.`
      : `${item.name} / ${unitOf(item, level, pack)} has no ${kind} price. Set it on the item's page, or bill it once at the POS.`;
  function tapTile(item: QbItem, useLast = false) {
    tick();
    const level = defaultSellLevel(item);
    const pack = packFor(item, level);
    const p = prices.get(item.id) ?? [];
    if (!pickPrice(p, shopId, draft.kind, level, pack)) {
      setErr(missingPrice(item, level, pack, draft.kind));
      return;
    }
    const last = readJson<Record<string, string>>(lastQtyKey(shopId), {})[item.id];
    const qty = useLast && last ? last : '1';
    addLine({
      itemId: item.id,
      unitLevel: level,
      qty,
      priceKind: draft.kind,
      discountPaise: 0,
      ...(pack === undefined ? {} : { pack }),
    });
    setMsg(`Added ${item.name} × ${qty}`);
  }

  // Smart entry bar (Q13, Calculator 0.0.111 port): several items per entry, never guesses (offers choices).
  const smartItems = useMemo(() => {
    const names = new Map<string, string[]>();
    for (const a of aliases) names.set(a.item_id, [...(names.get(a.item_id) ?? []), a.alias]);
    return items.map((i) => {
      const lvl = defaultSellLevel(i);
      const u = unitOf(i, lvl);
      return {
        ...i,
        uses: uses[i.id] ?? 0,
        unit: normalizeUnitWord(u) ?? u.toLowerCase(),
        aliases: names.get(i.id) ?? [],
      };
    });
  }, [items, uses, aliases]);
  async function rememberName() {
    const l = learn;
    if (!l) return;
    setLearn(null);
    try {
      await saveItemAlias({ itemId: l.itemId, alias: l.name, clientId: crypto.randomUUID() });
      setAliases(await listItemAliases());
      setErr('');
      setMsg(`Saved: "${l.name}" now means ${l.itemName}.`);
    } catch (e) {
      setErr(errorSays(e));
    }
  }
  function addQuick(ev?: Event, textIn?: string) {
    ev?.preventDefault();
    const text = textIn ?? quick;
    setChoices(null);
    if (textIn === undefined) setLearn(null);
    if (/^\s*\d{8,14}\s*$/.test(text)) {
      void scanCode(text.trim());
      return;
    }
    const r = parseSmartEntry(text, smartItems);
    if (r.kind === 'empty') {
      setErr(
        'Type an item and a quantity, e.g. "sugar 500g", "rice 20rs" or "sugar 2kg, gud 1kg".',
      );
      return;
    }
    if (r.kind === 'undo') {
      const la = lastAdd.current;
      if (!la || la.slot !== slot || JSON.stringify(la.after) !== JSON.stringify(draft.lines))
        return setErr('Undo works right after adding. Use × to remove a line.');
      update(slot, (d) => ({ ...d, lines: la.before }));
      lastAdd.current = null;
      setQuick('');
      setMsg('Last add undone.');
      return;
    }
    const typed = textIn === undefined; // a pick re-parses its own text: not a new miss
    const miss = (why: MissWhy) => {
      if (!typed) return;
      recordMiss(shopId, text, why);
      setMissTick((t) => t + 1);
    };
    if (r.kind === 'error') {
      miss('not understood');
      return setErr(r.message);
    }
    if (r.kind === 'choose') {
      miss('asked');
      setErr('');
      setChoices({ why: r.why, options: r.options, from: typed ? text : (choices?.from ?? text) });
      return;
    }
    if (r.kind === 'unknown') {
      miss('not in items');
      setErr(`"${r.name}" is not in your item list.`);
      return;
    }
    // Resolve EVERY line first: nothing is added unless all lines are good.
    const lines: HeldCartLine[] = [];
    const notes: string[] = [];
    for (const e of r.lines) {
      const res = resolveSmart(e, prices.get(e.item.id) ?? [], {
        shopId,
        kind: draft.kind,
        defaultLevel: defaultSellLevel,
        allowTyped: canUse, // owner/manager (the screen is theirs only; kept explicit)
        pack: packFor(e.item, 1),
      });
      if (!res.ok) return setErr(res.reason);
      lines.push(res.line);
      if (e.savedName) notes.push(`"${e.savedName}" = ${e.item.name} (saved name)`);
      if (res.note) notes.push(res.note);
    }
    lastAdd.current = { slot, before: draft.lines, after: null };
    for (const l of lines) addLine(l);
    tick();
    setNote(notes.join(' · '));
    setQuick('');
    setMsg(`Added ${r.lines.map((e) => e.item.name).join(', ')}`);
  }
  useEffect(() => {
    const la = lastAdd.current;
    if (la && la.slot === slot && la.after === null && la.before !== draft.lines)
      la.after = draft.lines;
  }, [draft.lines, slot]);
  // K1: barcode in Quick Bill (camera, or a scanner typing digits into the bar). Unknown codes add nothing.
  async function scanCode(code: string) {
    setErr('');
    let hit;
    try {
      hit = navigator.onLine
        ? await findItemByBarcode(code).catch(() => findOfflineBarcode(code))
        : await findOfflineBarcode(code);
    } catch {
      hit = null;
    }
    if (!hit) return setErr(`No item with barcode ${code}.`);
    const item = itemById.get(hit.item_id);
    if (!item) return setErr('That barcode’s item is not available on this device yet.');
    const level = (hit.unit_level ?? 1) as 1 | 2 | 3;
    const pack = packFor(item, level);
    if (!pickPrice(prices.get(item.id) ?? [], shopId, draft.kind, level, pack))
      return setErr(missingPrice(item, level, pack, draft.kind));
    addLine({
      itemId: item.id,
      unitLevel: level,
      qty: '1',
      priceKind: draft.kind,
      discountPaise: 0,
      ...(pack === undefined ? {} : { pack }),
    });
    tick();
    setQuick('');
    setMsg(`Added ${item.name}`);
  }
  function stepLine(i: number, dir: 1 | -1) {
    const l = draft.lines[i];
    if (!l || l.freeText) return;
    if (l.discountPaise > 0 || l.typedTotal)
      return setErr(
        'This line has a discount or a set total: remove it and add it again to change the quantity.',
      );
    const item = itemById.get(l.itemId);
    const u = item ? unitOf(item, l.unitLevel) : 'pc';
    const next = stepQty(String(l.qty), normalizeUnitWord(u) ?? u, dir);
    if (next === null) return setErr('Use × to remove the line.');
    tick();
    setErr('');
    update(slot, (d) => ({
      ...d,
      lines: d.lines.map((x, j) => (j === i ? { ...x, qty: next } : x)),
    }));
  }
  function addAmount(ev: Event) {
    ev.preventDefault();
    let pricePaise: number;
    try {
      pricePaise = parseRupeesToPaise(amountOnly.trim());
    } catch {
      return setErr('Type an amount in rupees, e.g. 45 or 45.50.');
    }
    if (!(pricePaise > 0)) return setErr('Type an amount above zero.');
    setErr('');
    setMisc({ pricePaise, name: 'Misc', gstBp: 0 });
    setAmountOnly('');
  }

  function confirmMisc(ev: Event) {
    ev.preventDefault();
    if (!misc) return;
    const name = misc.name.trim() || 'Misc';
    addLine({
      itemId: '',
      unitLevel: 1,
      qty: '1',
      priceKind: 'retail',
      discountPaise: 0,
      freeText: {
        name: name.slice(0, 120),
        taxRateBp: misc.gstBp,
        unitPricePaise: misc.pricePaise,
      },
    });
    setMisc(null);
  }
  function removeLine(i: number) {
    const line = draft.lines[i];
    if (!line) return;
    update(slot, (d) => ({ ...d, lines: d.lines.filter((_, j) => j !== i) }));
    setUndo({ slot, line, at: i });
  }
  function undoRemove() {
    if (!undo) return;
    setLearn(null);
    update(undo.slot, (d) => {
      const lines = [...d.lines];
      lines.splice(Math.min(Math.max(undo.at, 0), lines.length), 0, undo.line);
      return { ...d, lines };
    });
    setUndo(null);
  }
  function editQty(i: number, value: string) {
    let qty: string;
    try {
      qty = canonicalQuantity(value.trim());
    } catch {
      setErr('Type a quantity above zero, e.g. 2 or 0.5.');
      setDrafts((d) => ({ ...d })); // redraw the old value
      return;
    }
    if ((draft.lines[i]?.discountPaise ?? 0) > 0 || draft.lines[i]?.typedTotal) {
      setErr(
        'This line has a discount or a set total: remove it and add it again to change the quantity.',
      );
      setDrafts((d) => ({ ...d }));
      return;
    }
    setErr('');
    update(slot, (d) => ({ ...d, lines: d.lines.map((l, j) => (j === i ? { ...l, qty } : l)) }));
  }
  /** U6: sell this line in another unit (pcs ↔ pack ↔ box); its price follows that unit. */
  function switchUnit(i: number, level: 1 | 2 | 3, pack?: number) {
    const l = draft.lines[i];
    const item = l ? itemById.get(l.itemId) : undefined;
    if (!l || !item || l.freeText || (l.unitLevel === level && l.pack === pack)) return;
    if (l.discountPaise > 0 || l.typedPricePaise !== undefined) {
      setErr(
        `${item.name} has a discount or a typed price. Remove the line and add it in the other unit.`,
      );
      return;
    }
    if (!pickPrice(prices.get(item.id) ?? [], shopId, l.priceKind, level, pack)) {
      setErr(
        pack === undefined
          ? `${item.name} / ${unitOf(item, level)} has no ${l.priceKind} price. Set it in Items Price Desk.`
          : missingPrice(item, level, pack, l.priceKind),
      );
      return;
    }
    setErr('');
    update(slot, (d) => ({
      ...d,
      lines: d.lines.map((x) => {
        if (x !== l) return x;
        const { pack: was, ...rest } = x;
        if (was === pack && x.unitLevel === level) return x;
        return { ...rest, unitLevel: level, ...(pack === undefined ? {} : { pack }) };
      }),
    }));
  }
  function setKind(kind: Kind) {
    update(slot, (d) => {
      const r = switchKind(
        d.lines,
        kind,
        (l, k) => !!pickPrice(prices.get(l.itemId) ?? [], shopId, k, l.unitLevel, l.pack),
      );
      setMsg(
        r.kept
          ? `${kind === 'retail' ? 'Retail' : 'Wholesale'} prices applied. ${r.kept} item(s) have no ${kind} price and kept the old one.`
          : `${kind === 'retail' ? 'Retail' : 'Wholesale'} prices applied.`,
      );
      return { lines: r.lines, kind };
    });
  }
  function repeatLast() {
    const last = readJson<HeldCartLine[]>(lastBillKey(shopId), []).filter(
      (l) => l.itemId && itemById.has(l.itemId),
    );
    if (!last.length) {
      setErr('This device has no sold quick bill yet.');
      return;
    }
    for (const l of last) {
      const p = prices.get(l.itemId) ?? [];
      // The carton sold then; once that size has run out, the one to use up now.
      const item = itemById.get(l.itemId)!;
      const pack =
        l.unitLevel === 1 ? packAgain(item as never, l.pack, sizes?.get(l.itemId)) : undefined;
      const kind = pickPrice(p, shopId, draft.kind, l.unitLevel, pack) ? draft.kind : l.priceKind;
      addLine({
        ...l,
        pack,
        priceKind: kind,
        discountPaise: 0,
      });
    }
    setMsg("Added this device's last sold bill.");
  }
  async function charge() {
    setErr('');
    const bad = draft.lines.findIndex((l, i) => amounts[i] === null || !(Number(l.qty) > 0));
    if (!draft.lines.length) return setErr('Add an item first.');
    if (bad >= 0) return setErr('A line has no price or quantity. Fix or remove it first.');
    if (!(await flushNow())) return; // never charge a copy older than the screen
    const rows = await listHeldCartsForShop('quick');
    const rec = rows.find((r: HeldCartRecord) => r.label === `Quick ${slot}`);
    if (!rec || JSON.stringify(rec.lines) !== JSON.stringify(draft.lines))
      return setErr('The saved bill does not match the screen. Try again.');
    if (!(await setQuickCheckoutFlag(rec.id, true)))
      return setErr('Could not open the bill. Try again.');
    writeJson(
      pendingLastKey(shopId, slot),
      // the last basket repeats at list prices: a typed price or a set total is this sale's only
      draft.lines
        .filter((l) => !l.freeText)
        .map((l) => {
          if (l.typedPricePaise === undefined) return l;
          const plain = { ...l, discountPaise: 0 };
          delete plain.typedPricePaise;
          delete plain.typedTotal;
          return plain;
        }),
    );
    const t0 = startedAt.current[slot];
    if (t0) {
      const list = readJson<Speed[]>(speedKey(shopId), []);
      writeJson(
        speedKey(shopId),
        [{ secs: Math.round((Date.now() - t0) / 1000), lines: draft.lines.length }, ...list].slice(
          0,
          50,
        ),
      );
      delete startedAt.current[slot];
    }
    setLocked((l) => new Set(l).add(slot));
    route(`${appRoute.pos}?resume=${encodeURIComponent(rec.id)}`);
  }
  async function cancelCheckout() {
    if (
      !window.confirm(
        'Cancel checkout only if this sale was NOT finished at the POS. Cancel checkout?',
      )
    )
      return;
    await setQuickCheckoutFlag(`quick:${shopId}:${slot}`, false);
    try {
      localStorage.removeItem(pendingLastKey(shopId, slot));
    } catch {
      // ignore
    }
    setLocked((l) => {
      const n = new Set(l);
      n.delete(slot);
      return n;
    });
    setErr('');
  }
  function chooseSlot(s: Slot) {
    flush();
    setSlot(s);
    writeJson(slotKey(shopId), s);
    setErr('');
  }

  if (ready && !canUse) {
    return (
      <FullScreenPage title="Quick Bill" fallback={appRoute.pos}>
        <p class="notice">
          Quick Bill is for the owner and managers. Use the Sales screen to bill.
        </p>
        <a class="button primary" href={appRoute.pos}>
          Open Sales
        </a>
        {speed && (
          <p class="muted qb-speed" data-testid="qb-speed">
            Last {speed.n} bills: {speed.secs} s and {speed.lines} lines on average
          </p>
        )}
      </FullScreenPage>
    );
  }
  return (
    <FullScreenPage
      title="Quick Bill"
      fallback={appRoute.home}
      class="quick-bill"
      actions={
        <a class="button" href={appRoute.pos}>
          POS
        </a>
      }
    >
      <div class="qb-slots" role="tablist" aria-label="Quick bills">
        {QUICK_SLOTS.map((s) => (
          <button
            key={s}
            type="button"
            role="tab"
            aria-selected={slot === s}
            class={slot === s ? 'chip on' : 'chip'}
            onClick={() => chooseSlot(s)}
          >
            Bill {s}
            {drafts[s].lines.length ? ` (${drafts[s].lines.length})` : ''}
          </button>
        ))}
      </div>
      <div class="qb-row">
        <button type="button" class="chip" onClick={repeatLast}>
          ↻ Repeat this device's last bill
        </button>
        <div class="pick-kind" role="group" aria-label="Bill price type">
          {(['retail', 'wholesale'] as const).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={draft.kind === k}
              onClick={() => setKind(k)}
            >
              {k === 'retail' ? 'Retail' : 'Wholesale'}
            </button>
          ))}
        </div>
      </div>
      <form class="qb-quick" onSubmit={addQuick}>
        <input
          aria-label="Quick add"
          placeholder='Type: "kurkure 12 5dz, sugar 2kg"'
          value={quick}
          onInput={(e) => setQuick((e.currentTarget as HTMLInputElement).value)}
        />
        <button type="submit" class="primary">
          Add
        </button>
        <CameraScanner compact onCode={(code) => void scanCode(code)} />
        <VoiceEntryButton
          compact
          continuous
          name={voiceLang === 'hi-IN' ? 'Speak in Hindi' : 'Speak'}
          lang={voiceLang}
          onText={(t) => setQuick((q) => (q.trim() ? `${q.trim()}, ` : '') + voiceToEntry(t))}
        />
        {speechRecognitionCtor() && (
          <button
            type="button"
            class="qb-lang"
            aria-label={voiceLang === 'hi-IN' ? 'Voice language: Hindi' : 'Voice language: English'}
            onClick={() => setVoiceLang((l) => (l === 'hi-IN' ? 'en-IN' : 'hi-IN'))}
          >
            {voiceLang === 'hi-IN' ? 'हि' : 'EN'}
          </button>
        )}
      </form>
      {choices && (
        <div class="card qb-choose" role="group" aria-label="Choose">
          <p>{choices.why}</p>
          {choices.options.map((o) => (
            <button
              key={o.text}
              type="button"
              class="chip"
              onClick={() => {
                setQuick(o.text);
                recordPick(shopId, choices.from, o.label);
                setMissTick((t) => t + 1);
                setLearn(
                  o.learn && canUse
                    ? { name: o.learn.name, itemId: o.learn.itemId, itemName: o.label }
                    : null,
                );
                addQuick(undefined, o.text);
              }}
            >
              {o.label}
            </button>
          ))}
        </div>
      )}
      {learn && (
        <div class="qb-learn" role="group" aria-label="Remember this name">
          <button type="button" class="chip" onClick={() => void rememberName()}>
            Remember "{learn.name}" = {learn.itemName}
          </button>
          <button
            type="button"
            class="chip"
            aria-label="Do not remember"
            onClick={() => setLearn(null)}
          >
            ×
          </button>
        </div>
      )}
      {note && <p class="muted qb-note">{note}</p>}
      {err && (
        <p role="alert" class="error">
          {err}
        </p>
      )}
      {msg && !err && (
        <p role="status" class="muted">
          {msg}
        </p>
      )}
      {recent.length > 0 && !quick.trim() && (
        <div class="qb-recent" role="group" aria-label="Recent items">
          {recent.map((r) => (
            <button key={r.id} type="button" class="chip" onClick={() => tapTile(r)}>
              {r.name}
            </button>
          ))}
        </div>
      )}
      <div class="qb-tiles">
        {tiles.map((t) => {
          const lvl = defaultSellLevel(t);
          const pack = packFor(t, lvl);
          const p = pickPrice(prices.get(t.id) ?? [], shopId, draft.kind, lvl, pack);
          return (
            <button
              key={t.id}
              type="button"
              class="qb-tile"
              aria-label={`Add ${t.name}`}
              onPointerDown={() => {
                window.clearTimeout(longPress.current.timer);
                longPress.current = {
                  held: false,
                  timer: window.setTimeout(() => {
                    longPress.current.held = true;
                    tapTile(t, true);
                  }, 500),
                };
              }}
              onPointerUp={() => window.clearTimeout(longPress.current.timer)}
              onPointerLeave={() => window.clearTimeout(longPress.current.timer)}
              onClick={() => {
                // A long-press already added at the last quantity: its release click adds nothing.
                if (longPress.current.held) {
                  longPress.current.held = false;
                  return;
                }
                tapTile(t);
              }}
            >
              <strong>{t.name}</strong>
              <small>
                {p
                  ? `${toRupeeString(p.price_paise).replace('₹', '').replace(/\.00$/, '')}/${unitOf(t, lvl, pack)}`
                  : `no ${draft.kind} price`}
              </small>
            </button>
          );
        })}
      </div>
      {misc && (
        <form class="card qb-misc" onSubmit={confirmMisc} aria-label="Typed amount line">
          <p>
            Typed line <strong>{money(misc.pricePaise)}</strong>
          </p>
          <label>
            Name{' '}
            <input
              value={misc.name}
              maxLength={120}
              onInput={(e) =>
                setMisc({ ...misc, name: (e.currentTarget as HTMLInputElement).value })
              }
            />
          </label>
          <div class="row" role="group" aria-label="GST %">
            {GST_CHIPS.map((bp) => (
              <button
                key={bp}
                type="button"
                class={misc.gstBp === bp ? 'chip on' : 'chip'}
                onClick={() => setMisc({ ...misc, gstBp: bp })}
              >
                {bp / 100}%
              </button>
            ))}
          </div>
          <button type="submit" class="primary">
            Add typed line
          </button>{' '}
          <button type="button" onClick={() => setMisc(null)}>
            Cancel
          </button>
        </form>
      )}
      <ul class="qb-lines" aria-label="Bill lines">
        {draft.lines.map((l, i) => {
          const item = itemById.get(l.itemId);
          const name = l.freeText ? l.freeText.name : (item?.name ?? 'Item no longer available');
          const unit = l.freeText ? '' : item ? unitOf(item, l.unitLevel, l.pack) : '';
          const price = priceOf(l);
          const amount = amounts[i];
          return (
            <li key={`${l.itemId}-${i}`}>
              <div>
                <strong>{name}</strong>
                <small>
                  <input
                    class="qb-qty"
                    aria-label={`Quantity for ${name}`}
                    inputMode="decimal"
                    value={String(l.qty)}
                    onChange={(e) => editQty(i, (e.currentTarget as HTMLInputElement).value)}
                  />{' '}
                  {unit} × {price == null ? '—' : toRupeeString(price)}
                  {l.priceKind === 'wholesale' && !l.freeText ? ' · wholesale' : ''}
                  {l.typedPricePaise !== undefined ? ' · typed price' : ''}
                </small>
                {item && !l.freeText && item.unit2 && (
                  <SellUnits
                    chips
                    item={item as never}
                    level={l.unitLevel}
                    pack={l.pack}
                    sizes={sizes?.get(item.id)}
                    label={`Bill unit for ${name}`}
                    onPick={(lv, size) => switchUnit(i, lv, size)}
                  />
                )}
              </div>
              {!l.freeText && l.discountPaise === 0 && !l.typedTotal && (
                <>
                  <button type="button" aria-label={`Less ${name}`} onClick={() => stepLine(i, -1)}>
                    −
                  </button>
                  <button type="button" aria-label={`More ${name}`} onClick={() => stepLine(i, 1)}>
                    +
                  </button>
                </>
              )}
              <span class="qb-amount">{amount == null ? 'no price' : money(amount)}</span>
              <button type="button" aria-label={`Remove ${name}`} onClick={() => removeLine(i)}>
                ×
              </button>
            </li>
          );
        })}
      </ul>
      {undo && (
        <p role="status">
          Removed.{' '}
          <button type="button" onClick={undoRemove}>
            Undo
          </button>
        </p>
      )}
      <div class="qb-total" aria-live="polite">
        <span>
          Subtotal {money(totals.subtotalPaise)}
          {totals.roundOffPaise
            ? ` · round off ${totals.roundOffPaise > 0 ? '+' : '−'}${money(Math.abs(totals.roundOffPaise))}`
            : ''}
        </span>
        <strong data-testid="qb-total">{money(totals.totalPaise)}</strong>
      </div>
      <form class="qb-quick qb-amount-only" onSubmit={addAmount}>
        <input
          aria-label="Amount only (₹)"
          placeholder="Amount only (₹)"
          inputMode="decimal"
          value={amountOnly}
          onInput={(e) => setAmountOnly((e.currentTarget as HTMLInputElement).value)}
        />
        <button type="submit">+ Add amount</button>
      </form>
      <button
        type="button"
        class="primary qb-charge"
        disabled={!draft.lines.length || locked.has(slot)}
        onClick={() => void charge()}
      >
        Charge {money(totals.totalPaise)}
      </button>
      {locked.has(slot) && (
        <p role="status" class="notice">
          This bill is at the POS checkout.{' '}
          <a href={`${appRoute.pos}?resume=${encodeURIComponent(`quick:${shopId}:${slot}`)}`}>
            Open it at the POS
          </a>{' '}
          ·{' '}
          <button type="button" onClick={() => void cancelCheckout()}>
            Cancel checkout
          </button>
        </p>
      )}
      {canUse && (
        <SavedNames
          aliases={aliases}
          itemName={(id) => items.find((i) => i.id === id)?.name ?? 'an item not on this phone'}
          onRemoved={(id) => setAliases((p) => p.filter((x) => x.id !== id))}
          onRefresh={async () => setAliases(await listItemAliases())}
        />
      )}
      {canUse && <MissedPhrases shopId={shopId} tick={missTick} />}
    </FullScreenPage>
  );
}
