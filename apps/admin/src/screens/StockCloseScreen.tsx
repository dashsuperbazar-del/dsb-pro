import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  getDefaultShopId,
  getShopBusinessDate,
  listAllCurrentPrices,
  listItems,
  listStock,
  postStockCloseOutcome,
  type Item,
  type StockCloseLine,
} from '@dsb-pro/adapters';
import { formatQuantity } from '@dsb-pro/core';
import { useAsk, useNewDay } from '../lib/businessDay';
import { countedWith } from '../lib/itemGroups';
import { savedTime } from '../lib/itemView';
import { rupees } from '../lib/money';
import { clearPendingIntent, loadPendingIntent, savePendingIntent } from '../lib/pendingIntent';
import {
  adjustmentQty,
  retailPerSmallest,
  smallestUnit,
  soldQty,
  suggestedAmount,
  type RetailPrice,
} from '../lib/stockClose';
import { PageHead } from '../components/Kit';
import { appRoute } from '../lib/paths';

// MIG 0102 (owner, 19 Dec): until sales billing goes live, a shelf count closes the period. Sold stock is
// posted as one summary sale at the amounts below (out of cash, day book and GST; in profit). Plan:
// docs/STOCK_CLOSE_PLAN.md.
// `system` + `stamp` = the item's stock when it was counted: the figure, and the row's change stamp, which moves with
// every bill, sale or close even when the figure comes back to the same number. If either has changed, that count is
// held back until it is made again or confirmed: an old count against new stock would record a purchase as a sale.
type Entry = {
  counted: string;
  damaged: string;
  amount: string;
  system?: number;
  stamp?: number;
  /** When it was counted, so an old draft is recognised. */
  at?: number;
  /** Shown when the item is corrected or archived before the close is posted. */
  name?: string;
};
type Stock = { qty: number; stamp: number };
type Draft = { entries: Record<string, Entry>; takings: string; notes: string };
const EMPTY: Entry = { counted: '', damaged: '', amount: '' };
type Frozen = { clientId: string; lines: StockCloseLine[]; notes: string };
const pendingKey = (s: string) => `dsb-pending-stock-close:${s}`;
// Counting a shop takes hours: every count is kept on this phone until it is posted.
const draftKey = (s: string) => `dsb-stock-close-draft:${s}`;
const num = (s: string) => (s.trim() === '' ? null : Number(s));
const NO_STOCK: Stock = { qty: 0, stamp: 0 };
const hasMoved = (e: Entry, now: Stock) =>
  num(e.counted) !== null &&
  e.system !== undefined &&
  (e.system !== now.qty || (e.stamp ?? now.stamp) !== now.stamp);
function readDraft(shop: string): Draft | null {
  try {
    return JSON.parse(localStorage.getItem(draftKey(shop)) ?? 'null') as Draft | null;
  } catch {
    return null; // unreadable: start empty
  }
}
function writeDraft(shop: string, d: Draft): void {
  if (!Object.keys(d.entries).length && !d.takings && !d.notes)
    localStorage.removeItem(draftKey(shop));
  else localStorage.setItem(draftKey(shop), JSON.stringify(d));
}
function without(entries: Record<string, Entry>, ids: string[]): Record<string, Entry> {
  const left = { ...entries };
  for (const id of ids) delete left[id];
  return left;
}

export function StockCloseScreen() {
  const [shop, setShop] = useState('');
  const [date, setDate] = useState('');
  useNewDay(shop, date, setDate);
  const [items, setItems] = useState<Item[]>([]);
  const [grouped, setGrouped] = useState(0);
  const [stock, setStock] = useState<Record<string, Stock>>({});
  const [prices, setPrices] = useState<RetailPrice[]>([]);
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [search, setSearch] = useState('');
  const [allItems, setAllItems] = useState(false);
  const [takings, setTakings] = useState('');
  const [notes, setNotes] = useState('');
  const [frozen, setFrozen] = useState<Frozen | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  async function readStock(shopId: string): Promise<Record<string, Stock>> {
    const rows = await listStock(shopId);
    return Object.fromEntries(
      rows.map((r) => [r.item_id, { qty: Number(r.qty_base), stamp: Number(r.updated_at ?? 0) }]),
    );
  }
  async function load(shopId: string) {
    const [i, s, p] = await Promise.all([
      listItems(),
      readStock(shopId),
      listAllCurrentPrices(shopId),
    ]);
    // A billing group and its items are counted together, in Stock Manager: here their bills would be sold twice (0110).
    setItems(i.filter((x) => !x.is_group && !countedWith(x)));
    setGrouped(i.filter((x) => countedWith(x)).length);
    setStock(s);
    setPrices(p as RetailPrice[]);
  }
  const ask = useAsk(setError);
  useEffect(() => {
    void (async () => {
      try {
        const s = await ask(getDefaultShopId);
        setShop(s);
        // Before anything that can fail or be answered: a retried close must find the counts it has to clear.
        const d = readDraft(s);
        if (d) {
          setEntries(d.entries);
          setTakings(d.takings);
          setNotes(d.notes);
        }
        setReady(true);
        const saved = loadPendingIntent<Frozen>(pendingKey(s));
        if (saved.ok && saved.value) {
          setFrozen(saved.value);
          setMsg(
            'An earlier stock close was not confirmed. Press Retry: it is sent once, never twice.',
          );
        }
        setDate(await ask(() => getShopBusinessDate(s)));
        await load(s);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);
  const [ready, setReady] = useState(false);
  const [draftFailed, setDraftFailed] = useState(false);
  const saveDraft = useRef(() => {});
  // Only what was typed here is saved: a second window left open must not write back counts posted from the first.
  const typed = useRef(false);
  saveDraft.current = () => {
    if (!ready || !typed.current) return;
    try {
      writeDraft(shop, { entries, takings, notes });
      typed.current = false;
      setDraftFailed(false);
    } catch {
      setDraftFailed(true);
    }
  };
  useEffect(() => {
    const t = setTimeout(() => saveDraft.current(), 300);
    return () => clearTimeout(t);
  }, [entries, takings, notes, ready]);
  // The last keystrokes too, when the phone hides or closes the app or another screen opens.
  useEffect(() => {
    const now = () => saveDraft.current();
    window.addEventListener('pagehide', now);
    document.addEventListener('visibilitychange', now);
    return () => {
      now();
      window.removeEventListener('pagehide', now);
      document.removeEventListener('visibilitychange', now);
    };
  }, []);

  // Every item with stock or an entry; search only narrows what is shown, never what is posted.
  const allRows = useMemo(() => {
    return items
      .filter((i) => allItems || (stock[i.id]?.qty ?? 0) !== 0 || entries[i.id])
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((item) => {
        const e = entries[item.id] ?? EMPTY;
        const now = stock[item.id] ?? NO_STOCK;
        const r = {
          system: now.qty,
          counted: num(e.counted),
          damaged: num(e.damaged) ?? 0,
        };
        const sold = soldQty(r);
        const suggested = suggestedAmount(sold, retailPerSmallest(item, prices, shop));
        const amount = e.amount.trim() === '' ? suggested : Math.round(Number(e.amount) * 100);
        return {
          item,
          e,
          r,
          sold,
          moved: hasMoved(e, now),
          adj: adjustmentQty(r),
          suggested,
          amount,
          estimated: e.amount.trim() === '',
        };
      });
  }, [items, stock, prices, entries, allItems, shop]);

  const q = search.trim().toLowerCase();
  const rows = q ? allRows.filter((x) => x.item.name.toLowerCase().includes(q)) : allRows;
  const counted = allRows.filter((x) => x.r.counted !== null);
  // Only sold lines carry money (an amount typed before the count changed to "nothing sold" is not sent).
  const total = counted.filter((x) => x.sold > 0).reduce((s, x) => s + (x.amount ?? 0), 0);
  const missingAmount = counted.filter((x) => x.sold > 0 && !(x.amount !== null && x.amount > 0));
  const invalid = counted.filter(
    (x) => !(x.r.counted! >= 0) || !(x.r.damaged >= 0) || (x.amount !== null && !(x.amount >= 0)),
  );
  const moved = counted.filter((x) => x.moved);
  // Damaged goods typed without a count would not be sent, and the next close would record them as sold.
  const damagedOnly = allRows.filter((x) => x.r.counted === null && x.e.damaged.trim() !== '');
  // Counted, and its item corrected or archived since: said, never left out in silence.
  const gone = items.length
    ? Object.entries(entries).filter(([id]) => !items.some((i) => i.id === id))
    : [];
  const oldest = Math.min(...Object.values(entries).map((e) => e.at ?? Infinity));
  const takingsPaise = takings.trim() === '' ? null : Math.round(Number(takings) * 100);

  function set(id: string, k: 'counted' | 'damaged' | 'amount', v: string) {
    typed.current = true;
    const now = stock[id] ?? NO_STOCK;
    setEntries((all) => {
      const e = all[id] ?? EMPTY;
      const next: Entry = { ...e, [k]: v };
      if (k === 'counted') {
        // ₹ typed for the earlier stock figure was for another quantity.
        if (hasMoved(e, now)) next.amount = '';
        const name = items.find((i) => i.id === id)?.name;
        Object.assign(next, { system: now.qty, stamp: now.stamp, at: Date.now(), name });
      }
      return next.counted.trim() || next.damaged.trim() || next.amount.trim()
        ? { ...all, [id]: next }
        : without(all, [id]);
    });
  }
  function clearAll() {
    if (!confirm('Clear every count on this screen? Nothing has been posted.')) return;
    typed.current = true;
    setEntries({});
    setTakings('');
    setNotes('');
  }
  const failed = (e: unknown) => setError(e instanceof Error ? e.message : String(e));

  async function send(req: Frozen) {
    setBusy(true);
    setError('');
    try {
      savePendingIntent(pendingKey(shop), req);
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    setFrozen(req);
    const out = await postStockCloseOutcome({ shopId: shop, ...req });
    setBusy(false);
    if (out.kind === 'unknown') {
      setMsg(`No confirmation yet (${out.message}). Press Retry: it is sent once, never twice.`);
      return;
    }
    const posted = req.lines.map((l) => l.item_id);
    const d = out.kind === 'committed' && readDraft(shop);
    // Counts first, the unconfirmed record after, so a crash between the two cannot bring posted counts back. Straight
    // from the phone's copy, not only from this screen: the answer may come after the screen was left.
    if (d) writeDraft(shop, { entries: without(d.entries, posted), takings: '', notes: '' });
    clearPendingIntent(pendingKey(shop), req.clientId);
    setFrozen(null);
    if (out.kind === 'rejected') {
      setError(
        /DSB_STOCK_CHANGED/.test(out.message)
          ? 'Stock changed while you were counting (a bill or sale was posted). The list is reloaded: the items marked below need counting again.'
          : /insufficient stock/i.test(out.message)
            ? 'Some of this stock is held for online orders. Finish or cancel those orders, then post again.'
            : out.message.replace(/^DSB_[A-Z_]+: /, ''),
      );
      await load(shop).catch(failed);
      return;
    }
    setEntries((all) => without(all, posted));
    setTakings('');
    setNotes('');
    const sales = req.lines.reduce((s, l) => s + l.amount_paise, 0);
    setMsg(
      out.value.saleInvoiceId
        ? `Stock close posted${date ? ` for ${date}` : ''}: stock now matches your count, sales ${rupees(sales)} recorded (not cash, not GST).`
        : `Stock close posted${date ? ` for ${date}` : ''}: stock now matches your count. Nothing was sold.`,
    );
    await load(shop).catch(failed);
  }

  const blocked =
    missingAmount.length > 0 ||
    invalid.length > 0 ||
    moved.length > 0 ||
    damagedOnly.length > 0 ||
    gone.length > 0;
  async function post() {
    if (!counted.length || blocked) return;
    // The list may have been open for hours: stock is read again before anything is recorded as sold.
    setBusy(true);
    setError('');
    const now = await readStock(shop).catch((e: unknown) => {
      failed(e);
      return null;
    });
    setBusy(false);
    if (!now) return;
    setStock(now);
    if (counted.some((x) => hasMoved(x.e, now[x.item.id] ?? NO_STOCK))) return;
    const lines: StockCloseLine[] = counted.map((x) => ({
      item_id: x.item.id,
      expected_base: x.r.system,
      counted_base: x.r.counted!,
      damaged_base: x.r.damaged,
      amount_paise: x.sold > 0 ? x.amount! : 0,
      estimated: x.estimated,
    }));
    if (
      !confirm(
        `Close stock for ${counted.length} item${counted.length === 1 ? '' : 's'} on ${date}?\n` +
          `Sales recorded: ${rupees(total)} (not cash, not GST). Stock becomes your count. This cannot be undone; a mistake is fixed by the next count.`,
      )
    )
      return;
    void send({ clientId: crypto.randomUUID(), lines, notes: notes.trim() });
  }

  return (
    <main class="stock-close">
      <PageHead title="Stock close" back="inventory" />
      <p class="hint">
        Before sales billing starts: count the shelf. Sold = system − counted − damaged, recorded as
        one summary sale for {date || 'today'} at the amounts below (retail price, marked estimated,
        unless you type one). Cash, day book and GST are not touched; profit uses it. Only counted
        items change.
      </p>
      {grouped > 0 && (
        <p class="hint">
          {grouped} item{grouped === 1 ? ' is' : 's are'} billed in a group, or left one, and
          counted in <a href={appRoute.stockManager}>Stock Manager</a>.
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {msg && <p role="status">{msg}</p>}
      {frozen ? (
        <button type="button" class="primary" disabled={busy} onClick={() => void send(frozen)}>
          Retry stock close
        </button>
      ) : (
        <>
          <div class="row">
            <input
              type="search"
              placeholder="Search item"
              value={search}
              onInput={(e) => setSearch(e.currentTarget.value)}
            />
            <label class="inline-check">
              <input
                type="checkbox"
                checked={allItems}
                onChange={(e) => setAllItems(e.currentTarget.checked)}
              />{' '}
              Show items with no stock
            </label>
          </div>
          {Number.isFinite(oldest) && (
            <p class="muted" data-testid="draft-age">
              Counts not posted yet, the oldest from {savedTime(oldest)}.{' '}
              <button type="button" class="kit-btn small" onClick={clearAll}>
                Clear all
              </button>
            </p>
          )}
          <div class="close-list">
            {rows.map((x) => (
              <div class="close-row form2" key={x.item.id} data-item={x.item.name}>
                <strong>{x.item.name}</strong>
                <small>
                  System {formatQuantity(x.r.system)} {smallestUnit(x.item)}
                </small>
                <label class="half">
                  Counted
                  <input
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    aria-label={`Counted ${x.item.name}`}
                    value={x.e.counted}
                    onInput={(e) => set(x.item.id, 'counted', e.currentTarget.value)}
                  />
                </label>
                <label class="half">
                  Damaged
                  <input
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    aria-label={`Damaged ${x.item.name}`}
                    value={x.e.damaged}
                    onInput={(e) => set(x.item.id, 'damaged', e.currentTarget.value)}
                  />
                </label>
                {x.moved && (
                  <p role="alert">
                    {x.e.system === x.r.system
                      ? `Stock moved after you counted (it is ${formatQuantity(x.r.system)} again). `
                      : `Stock was ${formatQuantity(x.e.system!)} when you counted, now ${formatQuantity(x.r.system)}. `}
                    Count again, or{' '}
                    <button
                      type="button"
                      class="kit-btn small"
                      onClick={() => set(x.item.id, 'counted', x.e.counted)}
                    >
                      Keep {x.e.counted}:{' '}
                      {x.sold > 0
                        ? `records ${formatQuantity(x.sold)} as sold`
                        : 'records nothing as sold'}
                    </button>
                  </p>
                )}
                {x.r.counted !== null && !x.moved && (
                  <span class="close-result" data-testid="close-result">
                    {x.sold > 0 && `Sold ${formatQuantity(x.sold)} ${smallestUnit(x.item)} · `}
                    {x.adj < 0 && `Damaged ${formatQuantity(-x.adj)} · `}
                    {x.adj > 0 && `Found ${formatQuantity(x.adj)} (missing purchase?) · `}
                    {x.sold === 0 && x.adj === 0 && 'No change'}
                  </span>
                )}
                {x.sold > 0 && (
                  <label>
                    ₹ sold
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      inputMode="decimal"
                      aria-label={`Amount ${x.item.name}`}
                      placeholder={
                        x.suggested === null ? 'no retail price' : (x.suggested / 100).toFixed(2)
                      }
                      value={x.e.amount}
                      onInput={(e) => set(x.item.id, 'amount', e.currentTarget.value)}
                    />
                    {x.estimated && x.suggested !== null && <small> estimated</small>}
                  </label>
                )}
              </div>
            ))}
          </div>
          <div class="card form2 close-summary">
            <p>
              <strong>{counted.length}</strong> item{counted.length === 1 ? '' : 's'} counted ·
              sales <strong>{rupees(total)}</strong>
              {counted.some((x) => x.sold > 0 && x.estimated) && ' (some estimated)'}
            </p>
            <label>
              Cash-book takings for the period ₹ (optional check)
              <input
                type="number"
                min="0"
                step="0.01"
                value={takings}
                onInput={(e) => {
                  typed.current = true;
                  setTakings(e.currentTarget.value);
                }}
              />
            </label>
            {takingsPaise !== null && takingsPaise > 0 && (
              <p data-testid="takings-gap">
                Recorded sales are {rupees(total - takingsPaise)}{' '}
                {total >= takingsPaise ? 'above' : 'below'} your takings (
                {Math.round(((total - takingsPaise) / takingsPaise) * 100)}%).
                {total > takingsPaise &&
                  ' Mark lost or given-away stock as damaged, or lower the amounts.'}
              </p>
            )}
            <label>
              Note
              <input
                value={notes}
                maxLength={200}
                onInput={(e) => {
                  typed.current = true;
                  setNotes(e.currentTarget.value);
                }}
              />
            </label>
            {draftFailed && (
              <p role="alert">
                This phone could not save your counts. Post before you leave this screen.
              </p>
            )}
            {moved.length > 0 && (
              <p role="alert">
                Stock changed after you counted: {moved.map((x) => x.item.name).join(', ')}. Count
                them again, or confirm the count beside each item.
              </p>
            )}
            {gone.length > 0 && (
              <p role="alert">
                Changed, archived or put in a billing group after you counted:{' '}
                {gone.map(([, e]) => `${e.name ?? 'an item'} (${e.counted || '–'})`).join(', ')}.
                Remove {gone.length === 1 ? 'this count' : 'these counts'}, then count the item as
                it is now.{' '}
                <button
                  type="button"
                  onClick={() => {
                    typed.current = true;
                    setEntries((all) =>
                      without(
                        all,
                        gone.map(([id]) => id),
                      ),
                    );
                  }}
                >
                  Remove
                </button>
              </p>
            )}
            {damagedOnly.length > 0 && (
              <p role="alert">
                Damaged goods are only recorded with a count. Type the count for:{' '}
                {damagedOnly.map((x) => x.item.name).join(', ')}.
              </p>
            )}
            {missingAmount.length > 0 && (
              <p role="alert">
                Type the ₹ sold for: {missingAmount.map((x) => x.item.name).join(', ')} (no retail
                price).
              </p>
            )}
            <button
              type="button"
              class="primary"
              disabled={busy || !shop || !counted.length || blocked}
              onClick={() => void post()}
            >
              Post stock close
            </button>
          </div>
        </>
      )}
    </main>
  );
}
