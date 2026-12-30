import { errorString, errorSays } from '../lib/friendlyError';
import { useEffect, useState } from 'preact/hooks';
import {
  getDefaultShopId,
  getShopBusinessDate,
  listItems,
  listStock,
  postStockCountOutcome,
  type Item,
} from '@dsb-pro/adapters';
import { takeParam } from '../lib/backClose';
import { useAsk, offlineToday, shopToday } from '../lib/businessDay';
import { clearPendingIntent, loadPendingIntent, savePendingIntent } from '../lib/pendingIntent';
import { PageHead } from '../components/Kit';
import { countedWith, realItems } from '../lib/itemGroups';
import { appRoute } from '../lib/paths';

const REASONS = [
  'physical count',
  'damaged',
  'expired',
  'theft / loss',
  'found extra',
  'entry mistake',
];
// Which item of a billing group the bills took is not known (0110): one of them alone is never counted here. What was
// seen to be damaged or lost is taken off: how many go, not how many are left.
const GROUP_REASONS = ['damaged', 'expired', 'theft / loss', 'entry mistake'];

type Frozen = {
  item: string;
  /** What is left or, with off, how many go. */
  counted: string;
  off?: true;
  reason: string;
  date: string;
};

export function StockAdjustScreen() {
  const [shop, setShop] = useState('');
  const [date, setDate] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [qty, setQty] = useState<Record<string, number>>({});
  // ?item=<id> (from the item's sheet) chooses that item.
  const [item, setItem] = useState(() => takeParam('item'));
  const [counted, setCounted] = useState('');
  const [reason, setReason] = useState(REASONS[0]);
  // Kept until the adjustment is confirmed, so a retry never creates a second count document.
  const [clientId, setClientId] = useState<string>(() => crypto.randomUUID());
  // Set from the first send until the server confirms or definitively refuses: the request
  // (item, qty, reason, date, id) is frozen and stored on the device, surviving reloads (V002 VF-005).
  const [frozen, setFrozen] = useState<Frozen | null>(null);
  const [storageBlocked, setStorageBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const pendingKey = (s: string) => `dsb-pending-stock-count:${s}`;

  async function load(shopId = shop) {
    if (!shopId) return;
    const [i, s] = await Promise.all([listItems(), listStock(shopId)]);
    setItems(i);
    setQty(Object.fromEntries(s.map((r) => [r.item_id, Number(r.qty_base)])));
  }
  const ask = useAsk(setMsg);
  useEffect(() => {
    void (async () => {
      const s = await ask(getDefaultShopId);
      setShop(s);
      setDate(await ask(() => getShopBusinessDate(s)));
      const saved = loadPendingIntent<{ req: Frozen; clientId: string }>(pendingKey(s));
      if (!saved.ok) {
        setStorageBlocked(true);
        setMsg(saved.message);
      } else if (saved.value) {
        setFrozen(saved.value.req);
        setClientId(saved.value.clientId);
        setItem(saved.value.req.item);
        setCounted(saved.value.req.counted);
        setReason(saved.value.req.reason);
        setMsg(
          'An earlier stock count was not confirmed. Press Retry to finish it — it is sent once.',
        );
      }
      await load(s);
    })().catch((e) => setMsg(errorString(e)));
  }, []);

  function startOver() {
    setFrozen(null);
    clearPendingIntent(pendingKey(shop), clientId);
    setClientId(crypto.randomUUID());
    // Another window's unconfirmed count may still be stored: bring it up next, same id (VF-009).
    const next = loadPendingIntent<{ req: Frozen; clientId: string }>(pendingKey(shop));
    if (next.ok && next.value) {
      setFrozen(next.value.req);
      setClientId(next.value.clientId);
      setItem(next.value.req.item);
      setCounted(next.value.req.counted);
      setReason(next.value.req.reason);
      return true;
    }
    return false;
  }
  const selected = items.find((i) => i.id === item);
  const group = selected ? countedWith(selected) : null;
  const off = frozen ? frozen.off === true : group !== null;
  const reasons = group ? GROUP_REASONS : REASONS;
  const asked = frozen ? frozen.reason : reasons.includes(reason) ? reason : reasons[0]!;
  async function submit(e: Event) {
    e.preventDefault();
    const isRetry = frozen !== null;
    let req: Frozen = frozen ?? {
      item,
      counted: counted.trim(),
      ...(off ? { off: true as const } : {}),
      reason: asked,
      date,
    };
    if (!shop || !req.date || !req.item || req.counted === '' || busy || storageBlocked) return;
    if (!/^\d+(\.\d{1,6})?$/.test(req.counted)) {
      setMsg('Enter a counted quantity of 0 or more, with at most 6 decimals.');
      return;
    }
    if (off && !Number(req.counted)) {
      setMsg('Enter how many to take off.');
      return;
    }
    setBusy(true);
    setMsg('');
    // This screen never shows the date: left open overnight it must not post yesterday's.
    if (!isRetry) {
      req = { ...req, date: await shopToday(shop, date).catch(() => offlineToday(date)) };
      setDate(req.date);
    }
    // Durable before dispatch, or not sent at all.
    try {
      savePendingIntent(pendingKey(shop), { req, clientId }, { retry: isRetry });
    } catch (err) {
      setMsg(errorSays(err));
      setBusy(false);
      return;
    }
    setFrozen(req);
    try {
      const outcome = await postStockCountOutcome(
        {
          shopId: shop,
          businessDate: req.date,
          lines: [
            {
              item_id: req.item,
              reason: req.reason,
              ...(req.off
                ? { taken_off: Number(req.counted) }
                : { counted_qty: Number(req.counted) }),
            },
          ],
          notes: `Stock adjustment: ${req.reason}`,
          clientId,
        },
        isRetry,
      );
      if (outcome.kind === 'committed') {
        const more = startOver();
        if (!more) setCounted('');
        setMsg(
          (outcome.value.alreadyPosted
            ? 'This count was already posted by an earlier attempt; nothing was applied twice.'
            : 'Stock adjusted through the adjustment ledger.') +
            (more
              ? ' Another count from this device is not confirmed yet — press Retry to finish it.'
              : ''),
        );
        await load().catch(() => undefined);
      } else if (outcome.kind === 'rejected') {
        // The database refused and rolled back (e.g. stock changed since the count): nothing applied.
        const more = startOver();
        setMsg(
          (/recount required/i.test(outcome.message)
            ? 'Stock changed since this count was taken. Nothing was posted — count again.'
            : `Not posted: ${outcome.message}`) +
            (more
              ? ' Another count from this device is not confirmed yet — press Retry to finish it.'
              : ''),
        );
        await load().catch(() => undefined);
      } else {
        setMsg(
          `Not confirmed: ${outcome.message}. Press Retry — it resends this same count safely.`,
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <main>
      <PageHead title="Stock adjust" />
      {msg && <p role="status">{msg}</p>}
      <section class="card">
        <h2>Physical stock count</h2>
        <form class="form2" onSubmit={(e) => void submit(e)}>
          <label>
            Item
            <select
              value={item}
              disabled={Boolean(frozen) || busy}
              onInput={(e) => {
                setItem((e.target as HTMLSelectElement).value);
                setCounted(''); // what is left of one item, how many go of another
              }}
              required
            >
              <option value="">Choose…</option>
              {realItems(items).map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name}
                </option>
              ))}
            </select>
          </label>
          {frozen && frozen.date !== date && (
            <p class="muted">
              This unconfirmed count is dated {frozen.date}; the retry keeps that date.
            </p>
          )}
          {selected && (
            <p aria-label="expected stock">
              {group ? 'About' : 'Expected'} {qty[selected.id] ?? 0} (smallest unit)
              {group && (
                <small class="hint field">
                  Billed as {items.find((i) => i.id === group)?.name ?? 'part of a group'}, so its
                  own stock is a guess. Here only take off what you saw damaged or lost; count the
                  shelf in <a href={`${appRoute.stockManager}?group=${group}`}>Stock Manager</a>.
                </small>
              )}
            </p>
          )}
          <label class="half">
            {off ? 'How many to take off (smallest unit)' : 'Counted (smallest unit)'}
            <input
              inputMode="decimal"
              value={counted}
              disabled={Boolean(frozen) || busy}
              onInput={(e) => setCounted((e.target as HTMLInputElement).value)}
              required
            />
          </label>
          <label class="half">
            Reason
            <select
              value={asked}
              disabled={Boolean(frozen) || busy}
              onInput={(e) => setReason((e.target as HTMLSelectElement).value)}
            >
              {(frozen ? [frozen.reason] : reasons).map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <button class="primary" disabled={busy || !shop || storageBlocked}>
            {busy ? 'Posting…' : frozen ? 'Retry posting this count' : 'Post stock count'}
          </button>
        </form>
        <p class="hint">
          Posting is refused if stock changed after the count snapshot, preventing a stale count
          from overwriting live movements.
        </p>
      </section>
    </main>
  );
}
