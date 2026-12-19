import { useEffect, useMemo, useState } from 'preact/hooks';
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
import { appRoute } from '../lib/paths';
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

// MIG 0102 (owner, 19 Dec): until sales billing goes live, a shelf count closes the period. Sold stock is
// posted as one summary sale at the amounts below (out of cash, day book and GST; in profit). Plan:
// docs/STOCK_CLOSE_PLAN.md.
type Entry = { counted: string; damaged: string; amount: string };
type Frozen = { clientId: string; lines: StockCloseLine[]; notes: string };
const pendingKey = (s: string) => `dsb-pending-stock-close:${s}`;
const num = (s: string) => (s.trim() === '' ? null : Number(s));

export function StockCloseScreen() {
  const [shop, setShop] = useState('');
  const [date, setDate] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [stock, setStock] = useState<Record<string, number>>({});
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

  async function load(shopId: string) {
    const [i, s, p] = await Promise.all([
      listItems(),
      listStock(shopId),
      listAllCurrentPrices(shopId),
    ]);
    setItems(i);
    setStock(Object.fromEntries(s.map((r) => [r.item_id, Number(r.qty_base)])));
    setPrices(p as RetailPrice[]);
  }
  useEffect(() => {
    void (async () => {
      try {
        const s = await getDefaultShopId();
        setShop(s);
        setDate(await getShopBusinessDate(s));
        const saved = loadPendingIntent<Frozen>(pendingKey(s));
        if (saved.ok && saved.value) {
          setFrozen(saved.value);
          setMsg(
            'An earlier stock close was not confirmed. Press Retry: it is sent once, never twice.',
          );
        }
        await load(s);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, []);

  // Every item with stock or an entry; search only narrows what is shown, never what is posted.
  const allRows = useMemo(() => {
    return items
      .filter((i) => allItems || (stock[i.id] ?? 0) !== 0 || entries[i.id])
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((item) => {
        const e = entries[item.id] ?? { counted: '', damaged: '', amount: '' };
        const r = {
          system: stock[item.id] ?? 0,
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
  const takingsPaise = takings.trim() === '' ? null : Math.round(Number(takings) * 100);

  function set(id: string, k: keyof Entry, v: string) {
    setEntries((all) => ({
      ...all,
      [id]: { ...(all[id] ?? { counted: '', damaged: '', amount: '' }), [k]: v },
    }));
  }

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
    clearPendingIntent(pendingKey(shop), req.clientId);
    setFrozen(null);
    if (out.kind === 'rejected') {
      setError(
        /DSB_STOCK_CHANGED/.test(out.message)
          ? 'Stock changed while you were counting (a bill or sale was posted). The list is reloaded: check those items and post again.'
          : /insufficient stock/i.test(out.message)
            ? 'Some of this stock is held for online orders. Finish or cancel those orders, then post again.'
            : out.message.replace(/^DSB_[A-Z_]+: /, ''),
      );
      await load(shop);
      return;
    }
    setEntries({});
    setTakings('');
    setNotes('');
    setMsg(
      out.value.saleInvoiceId
        ? `Stock close posted for ${date}: stock now matches your count, sales ${rupees(total)} recorded (not cash, not GST).`
        : `Stock close posted for ${date}: stock now matches your count. Nothing was sold.`,
    );
    await load(shop);
  }

  function post() {
    if (!counted.length || missingAmount.length || invalid.length) return;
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
      <div class="row">
        <h1>Stock close</h1>
        <a href={appRoute.inventory}>Stock</a>
      </div>
      <p class="hint">
        Before sales billing starts: count the shelf. Sold = system − counted − damaged, recorded as
        one summary sale for {date || 'today'} at the amounts below (retail price, marked estimated,
        unless you type one). Cash, day book and GST are not touched; profit uses it. Only counted
        items change.
      </p>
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
            <label>
              <input
                type="checkbox"
                checked={allItems}
                onChange={(e) => setAllItems(e.currentTarget.checked)}
              />{' '}
              Show items with no stock
            </label>
          </div>
          <div class="record-list close-list">
            {rows.map((x) => (
              <div class="close-row" key={x.item.id} data-item={x.item.name}>
                <strong>{x.item.name}</strong>
                <small>
                  System {formatQuantity(x.r.system)} {smallestUnit(x.item)}
                </small>
                <label>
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
                <label>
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
                {x.r.counted !== null && (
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
          <div class="card close-summary">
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
                onInput={(e) => setTakings(e.currentTarget.value)}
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
                onInput={(e) => setNotes(e.currentTarget.value)}
              />
            </label>
            {missingAmount.length > 0 && (
              <p role="alert">
                Type the ₹ sold for: {missingAmount.map((x) => x.item.name).join(', ')} (no retail
                price).
              </p>
            )}
            <button
              type="button"
              class="primary"
              disabled={
                busy || !shop || !counted.length || missingAmount.length > 0 || invalid.length > 0
              }
              onClick={post}
            >
              Post stock close
            </button>
          </div>
        </>
      )}
    </main>
  );
}
