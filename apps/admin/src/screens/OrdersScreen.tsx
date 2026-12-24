import { DocCard, Tabs, type DocStatus } from '../components/Kit';
import { useEffect, useRef, useState } from 'preact/hooks';
import { BackClose } from '../lib/backClose';
import { useLoad } from '../lib/useLoad';
import {
  expireDueOnlineOrders,
  fulfilOnlineOrder,
  getDefaultShopId,
  getStorefrontSettings,
  listOnlineOrderLines,
  listOnlineOrders,
  adjustOnlineOrder,
  setOnlineOrderStatus,
  type OnlineOrder,
  type OnlineOrderLine,
  type OrderStatus,
} from '@dsb-pro/adapters';
import { errorText } from '../lib/friendlyError';
import { rupees } from '../lib/money';
import { orderMessage, whatsAppLink, type ShopInfo } from '../lib/orderMessages';

// SF4: online orders for the shop (old DSB admin orders, G07/G08). Open orders oldest first; finished ones below.
// Steps: New -> Confirmed -> Preparing -> Ready -> Hand over (one normal sale, paid in full) or Cancel with a reason.
// Refreshes every 30 s and on demand; expired orders are cancelled by the server, freeing their stock.
const NEXT: Partial<Record<OrderStatus, { to: OrderStatus; label: string }>> = {
  NEW: { to: 'CONFIRMED', label: 'Confirm' },
  CONFIRMED: { to: 'PREPARING', label: 'Start packing' },
  PREPARING: { to: 'READY', label: 'Mark ready' },
};
const LABEL: Record<OrderStatus, string> = {
  NEW: 'New',
  CONFIRMED: 'Confirmed',
  PREPARING: 'Packing',
  READY: 'Ready',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Handed over',
  CANCELLED: 'Cancelled',
};
const COLOUR: Record<OrderStatus, DocStatus> = {
  NEW: 'credit',
  CONFIRMED: 'partial',
  PREPARING: 'partial',
  READY: 'partial',
  OUT_FOR_DELIVERY: 'partial',
  DELIVERED: 'paid',
  CANCELLED: 'void',
};
const HELD: OrderStatus[] = ['NEW', 'CONFIRMED', 'PREPARING', 'READY'];
const minutesLeft = (iso: string) => Math.round((new Date(iso).getTime() - Date.now()) / 60000);
export function OrdersScreen() {
  const [shopId, setShopId] = useState('');
  const [open, setOpen] = useState<OnlineOrder[]>([]);
  const [done, setDone] = useState<OnlineOrder[]>([]);
  // Old-DSB tabs: New / Active / Done / All.
  const [tab, setTab] = useState<'new' | 'active' | 'done' | 'all'>('new');
  const [lines, setLines] = useState<Record<string, OnlineOrderLine[]>>({});
  const [busy, setBusy] = useState('');
  const [viewId, setViewId] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [payMode, setPayMode] = useState<Record<string, string>>({});
  // Order being changed: line number -> new quantity text (only reductions are accepted by the server).
  const [editing, setEditing] = useState<{ id: string; qty: Record<number, string> } | null>(null);
  const [shopInfo, setShopInfo] = useState<ShopInfo>({ name: 'our shop', upiId: null });
  // After a step: the ready-to-send WhatsApp update for that customer (one tap sends it from this phone).
  const [notify, setNotify] = useState<{ order: OnlineOrder; text: string } | null>(null);

  // Lists asked for, and the newest one shown: an older answer that comes late is dropped.
  const reads = useRef({ asked: 0, shown: 0 });
  async function read(shop: string) {
    await expireDueOnlineOrders(shop).catch(() => 0);
    const n = ++reads.current.asked;
    const [o, d] = await Promise.all([listOnlineOrders(shop, true), listOnlineOrders(shop, false)]);
    if (n < reads.current.shown) return;
    reads.current.shown = n;
    setOpen(o);
    setDone(d);
  }
  // Apart from `error`: a later good read must not wipe the reason an order step failed.
  const [stale, setStale] = useState('');
  async function load(shop = shopId) {
    if (!shop) return;
    try {
      await read(shop);
      setStale('');
    } catch (e) {
      setStale(errorText(e));
    }
  }
  const lost = useLoad(async () => {
    const s = await getDefaultShopId();
    setShopId(s);
    void getStorefrontSettings(s)
      .then((c) => c && setShopInfo({ name: c.displayName, upiId: c.upiId ?? null }))
      .catch(() => undefined);
    await read(s);
  }, []);
  useEffect(() => {
    if (!shopId) return;
    const t = setInterval(() => void load(), 30000);
    return () => clearInterval(t);
  }, [shopId]);

  const viewed = [...open, ...done].find((o) => o.id === viewId);
  // The items of the opened order, and again after its quantities were changed.
  const missing = viewed && !lines[viewed.id] ? viewed.id : '';
  useEffect(() => {
    if (viewed && missing) void showLines(viewed);
  }, [missing]);
  async function showLines(o: OnlineOrder) {
    try {
      const l = await listOnlineOrderLines(o.id);
      setLines((m) => ({ ...m, [o.id]: l }));
    } catch (e) {
      setError(`Order ${o.publicRef}: ${errorText(e)}`);
    }
  }
  async function act(
    o: OnlineOrder,
    run: () => Promise<{ expired?: boolean; status?: OrderStatus }>,
    ok: string,
    /** What the customer is told; `o` is the order as it was before this step. */
    tell = (to: OrderStatus) => orderMessage(o, to, shopInfo),
  ) {
    setBusy(o.id);
    setError('');
    setMsg('');
    setNotify(null);
    try {
      const r = await run();
      setMsg(
        r.expired ? `Order ${o.publicRef} had expired and was cancelled; its stock is free.` : ok,
      );
      const to = r.status ?? (r.expired ? 'CANCELLED' : undefined);
      if (to) setNotify({ order: o, text: tell(to) });
    } catch (e) {
      // Named: by now another order may be open.
      setError(`Order ${o.publicRef}: ${errorText(e)}`);
    } finally {
      setBusy('');
      await load();
    }
  }
  function saveChange(o: OnlineOrder) {
    const cur = new Map((lines[o.id] ?? []).map((l) => [l.lineNo, Number(l.qty)]));
    const changes = Object.entries(editing?.qty ?? {})
      .map(([n, v]) => ({ lineNo: Number(n), qty: v.trim() }))
      .filter((c) => c.qty !== '' && Number(c.qty) !== cur.get(c.lineNo));
    if (!changes.length) return setEditing(null);
    const reason = prompt(
      `Why is order ${o.publicRef} changing? (e.g. customer agreed on phone)`,
    )?.trim();
    if (!reason) return;
    void act(
      o,
      async () => {
        const r = await adjustOnlineOrder(o.id, o.revision, changes, reason);
        // The new total at once: until the list is read again, every message and button here would carry the old one.
        const totalPaise = Number(r.totalPaise);
        // Lists asked for before this change are out of date.
        reads.current.shown = ++reads.current.asked;
        setOpen((list) =>
          list.map((x) =>
            x.id === o.id
              ? {
                  ...x,
                  totalPaise,
                  subtotalPaise: totalPaise - x.deliveryFeePaise,
                  revision: r.revision,
                }
              : x,
          ),
        );
        setEditing(null);
        setLines((m) => {
          const n = { ...m };
          delete n[o.id];
          return n;
        });
        return r;
      },
      `Order ${o.publicRef} changed.`,
      // Never the usual words for its status: they carry the total from before the change.
      () => changedMessage(o),
    );
  }
  const changedMessage = (o: OnlineOrder) =>
    `Hello ${o.contactName}, ${shopInfo.name}: we changed your order ${o.publicRef} as discussed. Please check the updated list and total on your order page.`;

  function cancel(o: OnlineOrder) {
    const reason = prompt(`Cancel order ${o.publicRef}? Give a reason:`)?.trim();
    if (!reason) return;
    void act(
      o,
      () => setOnlineOrderStatus(o.id, 'CANCELLED', o.revision, reason),
      `Order ${o.publicRef} cancelled.`,
      (to) => orderMessage(o, to, shopInfo, reason),
    );
  }
  function handOver(o: OnlineOrder) {
    const mode = payMode[o.id] ?? 'cash';
    if (
      !confirm(
        `Hand over ${o.publicRef} and record ${rupees(o.totalPaise)} paid by ${mode}?${mode === 'upi' ? ' Check the money arrived in your UPI app first.' : ''}`,
      )
    )
      return;
    void act(
      o,
      () => fulfilOnlineOrder(o.id, o.revision, [{ mode, amount_paise: o.totalPaise }]),
      `Order ${o.publicRef} handed over and recorded as a sale.`,
    );
  }

  const how = (o: OnlineOrder) =>
    o.fulfilment === 'delivery'
      ? `Delivery${o.deliverySlot ? ` ${o.deliverySlot}` : ''}`
      : 'Pickup';
  const card = (o: OnlineOrder) => (
    <DocCard
      key={o.id}
      data-testid="online-order"
      party={o.contactName}
      docNo={o.publicRef}
      date={how(o)}
      amount={rupees(o.totalPaise)}
      status={COLOUR[o.status]}
      word={LABEL[o.status]}
      extra={
        HELD.includes(o.status) && `${Math.max(0, minutesLeft(o.expiresAt))} min left to hand over`
      }
      onOpen={() => {
        setEditing(null);
        // What was said about another order does not belong on this one.
        setError('');
        setMsg('');
        setNotify(null);
        setViewId(o.id);
      }}
    />
  );
  // Shown where the owner is looking: in the opened order, or above the list.
  const news = (
    <>
      {[error, lost || stale].map(
        (m) =>
          m && (
            <p role="alert" class="alert">
              {m}
            </p>
          ),
      )}
      {msg && <p role="status">{msg}</p>}
      {notify && (
        <p class="card wa-notify" data-testid="wa-notify">
          <a
            class="button primary"
            href={whatsAppLink(notify.order.contactPhone, notify.text)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => setNotify(null)}
          >
            Send WhatsApp update to {notify.order.contactName}
          </a>{' '}
          <button type="button" onClick={() => setNotify(null)}>
            Skip
          </button>
          <br />
          <small class="muted">{notify.text}</small>
        </p>
      )}
    </>
  );
  const sheet = (o: OnlineOrder) => {
    const changing = editing?.id === o.id;
    const off = busy === o.id;
    return (
      <section class="card doc-sheet sale-sheet" aria-label="Order detail">
        <BackClose onClose={() => setViewId('')} />
        <header class="bd-head">
          <div class="row">
            <h2>Order {o.publicRef}</h2>
            <button type="button" onClick={() => setViewId('')}>
              Close detail
            </button>
          </div>
          <p>{o.contactName}</p>
          <p>
            {how(o)}
            {HELD.includes(o.status) && ` · ${Math.max(0, minutesLeft(o.expiresAt))} min left`}
          </p>
          <p>
            <strong>{rupees(o.totalPaise)}</strong>
            <span class={`kit-badge ${COLOUR[o.status]}`} data-testid="order-status">
              {LABEL[o.status]}
            </span>
          </p>
        </header>
        {news}
        <div class="order-contact">
          <p>
            <a href={`tel:${o.contactPhone}`}>📞 {o.contactPhone}</a> ·{' '}
            <a
              href={whatsAppLink(o.contactPhone, orderMessage(o, o.status, shopInfo))}
              target="_blank"
              rel="noopener noreferrer"
            >
              WhatsApp status
            </a>
          </p>
          {o.contactAddress && <p>Address: {o.contactAddress}</p>}
          {o.customerNote && <p>Note: {o.customerNote}</p>}
          {o.cancelReason && <p class="muted">Cancelled: {o.cancelReason}</p>}
        </div>
        <h3 class="kit-section bd-items-title">Items</h3>
        <div class="record-list bd-items">
          {!lines[o.id] && !error && <p class="muted">Loading the items…</p>}
          {(lines[o.id] ?? [])
            .filter((l) => Number(l.qty) > 0)
            .map((l) => (
              <div class="purchase-line" key={l.lineNo}>
                <span>
                  <strong>{l.itemName}</strong>
                  <small>
                    {changing ? (
                      <input
                        class="qty-edit"
                        inputMode="decimal"
                        aria-label={`New quantity for ${l.itemName}`}
                        value={editing.qty[l.lineNo] ?? String(Number(l.qty))}
                        onInput={(e) => {
                          const v = (e.currentTarget as HTMLInputElement).value;
                          setEditing((x) => x && { ...x, qty: { ...x.qty, [l.lineNo]: v } });
                        }}
                      />
                    ) : (
                      String(Number(l.qty))
                    )}{' '}
                    {l.unitName} × {rupees(l.unitPricePaise)}
                  </small>
                </span>
                <strong>{rupees(l.lineTotalPaise)}</strong>
              </div>
            ))}
          {changing && (
            <p class="hint">
              Lower a quantity or set 0 to remove the line. Prices stay as ordered; the held stock
              is released.
            </p>
          )}
        </div>
        <dl class="bd-totals sale-totals">
          {o.deliveryFeePaise > 0 && (
            <div>
              <dt>Delivery fee</dt>
              <dd class="num">{rupees(o.deliveryFeePaise)}</dd>
            </div>
          )}
          <div class="strong">
            <dt>Total</dt>
            <dd class="num">{rupees(o.totalPaise)}</dd>
          </div>
        </dl>
        <div class="bill-actions" role="group" aria-label="Order actions">
          {changing ? (
            <>
              <button type="button" class="primary" disabled={off} onClick={() => saveChange(o)}>
                Save changes
              </button>
              <button type="button" onClick={() => setEditing(null)}>
                Keep as is
              </button>
            </>
          ) : (
            <>
              {(o.status === 'READY' || o.status === 'OUT_FOR_DELIVERY') && (
                <>
                  <select
                    aria-label={`Payment for ${o.publicRef}`}
                    value={payMode[o.id] ?? 'cash'}
                    onChange={(e) =>
                      setPayMode((m) => ({
                        ...m,
                        [o.id]: (e.currentTarget as HTMLSelectElement).value,
                      }))
                    }
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                  </select>
                  <button type="button" class="primary" disabled={off} onClick={() => handOver(o)}>
                    Hand over and record sale
                  </button>
                </>
              )}
              {NEXT[o.status] && (
                <button
                  type="button"
                  class="primary"
                  disabled={off}
                  onClick={() =>
                    void act(
                      o,
                      () => setOnlineOrderStatus(o.id, NEXT[o.status]!.to, o.revision),
                      `Order ${o.publicRef}: ${LABEL[NEXT[o.status]!.to]}.`,
                    )
                  }
                >
                  {NEXT[o.status]!.label}
                </button>
              )}
              {o.status === 'READY' && o.fulfilment === 'delivery' && (
                <button
                  type="button"
                  disabled={off}
                  onClick={() =>
                    void act(
                      o,
                      () => setOnlineOrderStatus(o.id, 'OUT_FOR_DELIVERY', o.revision),
                      `Order ${o.publicRef}: out for delivery.`,
                    )
                  }
                >
                  Out for delivery
                </button>
              )}
              {HELD.includes(o.status) && lines[o.id] && (
                <button
                  type="button"
                  disabled={off}
                  onClick={() => setEditing({ id: o.id, qty: {} })}
                >
                  Change quantities
                </button>
              )}
              {(HELD.includes(o.status) || o.status === 'OUT_FOR_DELIVERY') && (
                <button type="button" class="bd-delete" disabled={off} onClick={() => cancel(o)}>
                  Cancel order
                </button>
              )}
            </>
          )}
        </div>
      </section>
    );
  };

  return (
    <main class="page wide" data-testid="orders-screen">
      <div class="orders-head">
        <h1>Online Orders</h1>
        <button
          type="button"
          class="kit-btn small"
          aria-label="Refresh"
          onClick={() => void load()}
        >
          ↻
        </button>
      </div>
      <Tabs
        label="Show orders"
        value={tab}
        options={[
          {
            value: 'new',
            label: `New${open.filter((o) => o.status === 'NEW').length ? ` (${open.filter((o) => o.status === 'NEW').length})` : ''}`,
          },
          { value: 'active', label: 'Active' },
          { value: 'done', label: 'Done' },
          { value: 'all', label: 'All' },
        ]}
        onChange={setTab}
      />
      {viewed ? sheet(viewed) : news}
      {(() => {
        const shown =
          tab === 'new'
            ? open.filter((o) => o.status === 'NEW')
            : tab === 'active'
              ? open.filter((o) => o.status !== 'NEW')
              : tab === 'done'
                ? done
                : [...open, ...done];
        return shown.length ? (
          shown.map(card)
        ) : (
          <div class="orders-empty">
            <strong>No orders</strong>
            <p class="muted">Customer orders from the shop appear here</p>
          </div>
        );
      })()}
    </main>
  );
}
