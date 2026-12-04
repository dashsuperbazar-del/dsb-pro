import '../quickBill.css';
// Quick Bill (owner decisions 4 Dec 2026). A calculator-fast way to BUILD a bill; it never posts a sale.
// Each of Bill 1/2/3 is a held cart tagged 'quick', saved on this device on every change (and when the app is
// hidden). Charge opens the normal POS checkout with that cart, which posts it through the existing sale path.
// Owner/manager only (staff bill through the POS).
import {
  canonicalQuantity,
  createPressGuard,
  parseQuickEntry,
  parseRupeesToPaise,
  pressKeypad,
  searchQuickItems,
  toRupeeString,
  type KeypadKey,
} from '@dsb-pro/core';
import type { HeldCartLine, HeldCartRecord } from '@dsb-pro/sync';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { route } from 'preact-router';
import { FullScreenPage } from '../components/FullScreenPage';
import { appRoute } from '../lib/paths';
import { addQuantity, defaultSellLevel, pickPrice } from '../lib/posPicker';
import {
  QUICK_SLOTS,
  lineAmountPaise,
  multiplyQty,
  quickTotal,
  resolveQuick,
  switchKind,
  type Kind,
  type QbItem,
  type QbPrice,
  type Slot,
  readIncoming,
} from '../lib/quickSale';
import { listCurrentPrices, listItems } from '@dsb-pro/adapters';
import {
  getOfflineItems,
  getOfflinePrices,
  getOfflineRuntimeIdentity,
  listHeldCartsForShop,
  saveQuickCart,
  setQuickCheckoutFlag,
  waitForOfflineRuntime,
} from '../lib/offlineSync';

const KEY_ROWS = ['7', '8', '9', 'C', '4', '5', '6', '⌫', '1', '2', '3', '×', '00', '0', '.', '+'];
const money = (p: number) => toRupeeString(p);
const GST_CHIPS = [0, 500, 1200, 1800, 2800];
type Draft = { lines: HeldCartLine[]; kind: Kind };
const EMPTY: Draft = { lines: [], kind: 'retail' };
const usesKey = (shop: string) => `dsb-pro:qb:uses:${shop}`;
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
const tick = () => {
  try {
    navigator.vibrate?.(10);
  } catch {
    // no vibration on this device
  }
};
const unitOf = (item: QbItem, level: 1 | 2 | 3) =>
  (level === 1 ? item.unit1 : level === 2 ? item.unit2 : item.unit3) ?? item.unit1;

export function QuickBillScreen() {
  const [shopId, setShopId] = useState('');
  const [role, setRole] = useState('');
  const [items, setItems] = useState<QbItem[]>([]);
  const [prices, setPrices] = useState<Map<string, QbPrice[]>>(new Map());
  const [slot, setSlot] = useState<Slot>(1);
  const [drafts, setDrafts] = useState<Record<Slot, Draft>>({ 1: EMPTY, 2: EMPTY, 3: EMPTY });
  const [locked, setLocked] = useState<Set<Slot>>(new Set());
  const [entry, setEntry] = useState('');
  const [quick, setQuick] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [misc, setMisc] = useState<{ pricePaise: number; name: string; gstBp: number } | null>(
    null,
  );
  const [undo, setUndo] = useState<{ slot: Slot; line: HeldCartLine; at: number } | null>(null);
  const [ready, setReady] = useState(false);
  const guard = useRef(createPressGuard(40));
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
  const tiles = useMemo(() => {
    const typed = quick.trim();
    const pool = typed
      ? searchQuickItems(
          items.map((i) => ({ ...i, uses: uses[i.id] ?? 0 })),
          typed.replace(/[\d.₹]+|rs|kg|g\b/gi, '').trim() || typed,
        )
      : [...items].sort(
          (a, b) => (uses[b.id] ?? 0) - (uses[a.id] ?? 0) || a.name.localeCompare(b.name),
        );
    return pool.slice(0, 24);
  }, [items, uses, quick]);
  useEffect(() => {
    const want = [...new Set([...neededIds, ...tiles.map((t) => t.id)])].filter(
      (id) => !prices.has(id),
    );
    if (!want.length) return;
    let alive = true;
    const load = async (id: string): Promise<QbPrice[]> => {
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
    const p = prices.get(l.itemId);
    return p ? (pickPrice(p, shopId, l.priceKind, l.unitLevel)?.price_paise ?? null) : null;
  };
  const amounts = draft.lines.map((l) => lineAmountPaise(l, priceOf(l)));
  const totals = quickTotal(amounts);

  function addLine(line: HeldCartLine) {
    setErr('');
    update(slot, (d) => {
      const at = d.lines.findIndex(
        (l) =>
          !l.freeText &&
          !line.freeText &&
          l.itemId === line.itemId &&
          l.unitLevel === line.unitLevel &&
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
      const lq = readJson<Record<string, string>>(lastQtyKey(shopId), {});
      lq[line.itemId] = String(line.qty);
      writeJson(lastQtyKey(shopId), lq);
    }
  }

  function tapTile(item: QbItem, useLast = false) {
    tick();
    const level = defaultSellLevel(item);
    const p = prices.get(item.id) ?? [];
    if (!pickPrice(p, shopId, draft.kind, level)) {
      setErr(`${item.name} has no ${draft.kind} price. Set it in Price Desk or Inventory first.`);
      return;
    }
    const last = readJson<Record<string, string>>(lastQtyKey(shopId), {})[item.id];
    const qty =
      useLast && last ? last : entry && Number(entry) > 0 ? entry.replace(/\.$/, '') : '1';
    setEntry('');
    addLine({ itemId: item.id, unitLevel: level, qty, priceKind: draft.kind, discountPaise: 0 });
    setMsg(`Added ${item.name} × ${qty}`);
  }

  function addQuick(ev?: Event) {
    ev?.preventDefault();
    const parsed = parseQuickEntry(quick, items);
    if (!parsed) {
      setErr('Type an item and a quantity, e.g. "sugar 500g" or "rice 20rs".');
      return;
    }
    const pr = parsed.item ? (prices.get(parsed.item.id) ?? []) : [];
    const r = resolveQuick(parsed, pr, {
      shopId,
      kind: draft.kind,
      defaultLevel: defaultSellLevel,
    });
    if (!r.ok) {
      setErr(r.reason);
      return;
    }
    addLine(r.line);
    setNote(r.note ?? '');
    setQuick('');
    setMsg(`Added ${parsed.name}`);
  }

  function press(key: string, fn: () => void, at: number) {
    if (!guard.current(key, at)) return;
    tick();
    fn();
  }
  const keyProps = (key: string, fn: () => void) => ({
    onPointerDown: (e: PointerEvent) => {
      e.preventDefault();
      press(key, fn, e.timeStamp);
    },
    // Keyboard / assistive "click" with no pointer (detail 0) still works; a pointer's click is the echo.
    onClick: (e: MouseEvent) => {
      if (e.detail === 0) press(key, fn, e.timeStamp + 1e6);
    },
  });
  const typeKey = (k: KeypadKey) => setEntry((t) => pressKeypad(t, k, 3, 9));
  // Calculator layout: 7 8 9 C / 4 5 6 ⌫ / 1 2 3 × / 00 0 . +
  const OPS: Record<string, { label: string; run: () => void }> = {
    C: { label: 'Clear', run: () => typeKey('clear') },
    '⌫': { label: 'Backspace', run: () => typeKey('back') },
    '×': { label: 'Multiply last line', run: () => timesKey() },
    '+': { label: 'Add typed amount', run: () => plusKey() },
  };
  function timesKey() {
    const last = draft.lines.length - 1;
    if (last < 0 || !entry) {
      setErr('Type a number, then × to multiply the last line.');
      return;
    }
    update(slot, (d) => {
      const l = d.lines[last]!;
      const q = multiplyQty(String(l.qty), entry);
      if (!q) {
        setErr('That quantity is not exact; type it directly.');
        return d;
      }
      return { ...d, lines: d.lines.map((x, i) => (i === last ? { ...x, qty: q } : x)) };
    });
    setEntry('');
  }
  function plusKey() {
    const v = Number(entry);
    if (!entry || !(v > 0)) {
      setErr('Type an amount, then + to add it as a typed line.');
      return;
    }
    let pricePaise: number;
    try {
      pricePaise = parseRupeesToPaise(entry.replace(/\.$/, ''));
    } catch {
      setErr('That amount is not valid.');
      return;
    }
    setMisc({ pricePaise, name: 'Misc', gstBp: 0 });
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
    setEntry('');
  }
  function removeLine(i: number) {
    const line = draft.lines[i];
    if (!line) return;
    update(slot, (d) => ({ ...d, lines: d.lines.filter((_, j) => j !== i) }));
    setUndo({ slot, line, at: i });
  }
  function undoRemove() {
    if (!undo) return;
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
    setErr('');
    update(slot, (d) => ({ ...d, lines: d.lines.map((l, j) => (j === i ? { ...l, qty } : l)) }));
  }
  function setKind(kind: Kind) {
    update(slot, (d) => {
      const r = switchKind(
        d.lines,
        kind,
        (l, k) => !!pickPrice(prices.get(l.itemId) ?? [], shopId, k, l.unitLevel),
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
      const kind = pickPrice(p, shopId, draft.kind, l.unitLevel) ? draft.kind : l.priceKind;
      addLine({ ...l, priceKind: kind, discountPaise: 0 });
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
      draft.lines.filter((l) => !l.freeText),
    );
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
    setEntry('');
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
          placeholder='Quick add: "sugar 500g" or "rice 20rs"'
          value={quick}
          onInput={(e) => setQuick((e.currentTarget as HTMLInputElement).value)}
        />
        <button type="submit" class="primary">
          Add
        </button>
      </form>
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
      <div class="qb-tiles">
        {tiles.map((t) => {
          const lvl = defaultSellLevel(t);
          const p = pickPrice(prices.get(t.id) ?? [], shopId, draft.kind, lvl);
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
                  ? `${toRupeeString(p.price_paise).replace('₹', '').replace(/\.00$/, '')}/${unitOf(t, lvl)}`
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
          const unit = l.freeText ? '' : item ? unitOf(item, l.unitLevel) : '';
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
                </small>
              </div>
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
      <div class="qb-display" aria-label="Typed number">
        {entry || '0'}
      </div>
      <div class="qb-keypad">
        {KEY_ROWS.map((k) => {
          const op = OPS[k];
          return (
            <button
              key={k}
              type="button"
              class={op ? 'key op' : 'key'}
              aria-label={op?.label}
              {...keyProps(k, op ? op.run : () => typeKey(k as KeypadKey))}
            >
              {k}
            </button>
          );
        })}
      </div>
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
    </FullScreenPage>
  );
}
