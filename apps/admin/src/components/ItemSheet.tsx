import './items.css';
import { useEffect, useMemo, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { route } from 'preact-router';
import {
  getShopBusinessDate,
  listCurrentPrices,
  listStockOf,
  listItemPurchasePrices,
  listParties,
  type Item,
  type ItemPrice,
  type ItemPurchasePrice,
} from '@dsb-pro/adapters';
import { formatQuantity } from '@dsb-pro/core';
import { currentPricePaise } from '../lib/billSalePrices';
import {
  isLow,
  lastCosts,
  newestPurchase,
  savedTime,
  SLOW_MS,
  smallUnit,
  stockLines,
  unitsText,
} from '../lib/itemView';
import { rupees } from '../lib/money';
import { getDevicePrices } from '../lib/offlineSync';
import { appRoute } from '../lib/paths';
import { levelsOf } from '../lib/priceDesk';
import { profitAt } from '../lib/priceDeskCard';
import { useBackClose } from '../lib/backClose';
import { DemandChart } from './DemandChart';
import { ItemThumb } from './ItemThumb';
import { Sheet, StatGrid } from './Kit';
import { PriceHistoryView } from './PriceHistory';
import { StockTimeline } from './StockTimeline';

export type PriceState = { rows: ItemPrice[]; state: 'loading' | 'failed' | 'saved' | 'ok' };
const canSeeCosts = (role: string) => ['owner', 'manager', 'accountant'].includes(role);
const canEdit = (role: string) => role === 'owner' || role === 'manager';
const pct = (bp: number) => `${(bp / 100).toFixed(1)}%`;

/** One item, as old DSB showed it: a sheet over the page you are on. Back or × returns to that page. */
export function ItemSheet(props: {
  item: Item;
  /** On-hand in the smallest unit; null while unknown. */
  stock: number | null;
  shopId: string;
  role: string;
  today: string;
  prices: PriceState;
  onClose: () => void;
  /** Results of actions taken inside the sheet. */
  notices?: ComponentChildren;
  /** The item's edit forms (Items page). Without them, Edit opens the Items page on this item. */
  edit?: ComponentChildren;
  startEditing?: boolean;
}) {
  const { item, stock, shopId, role, prices } = props;
  useBackClose(props.onClose);
  const [bought, setBought] = useState<ItemPurchasePrice[] | null>(null);
  const [boughtError, setBoughtError] = useState(false);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [editing, setEditing] = useState(Boolean(props.startEditing));
  const costs = canSeeCosts(role);
  useEffect(() => {
    if (!costs || !shopId) return;
    let live = true;
    setBought(null);
    setBoughtError(false);
    listItemPurchasePrices(shopId, item.id, 30).then(
      (r) => live && setBought(r),
      () => live && setBoughtError(true),
    );
    listParties().then(
      (p) => live && setNames(new Map(p.map((x) => [x.id, x.name]))),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [item.id, shopId, costs]);
  const last = useMemo(() => newestPurchase(bought ?? []), [bought]);
  const cost = lastCosts(item, last);
  const costOf = (level: number) => cost.find((c) => c.level === level)?.paise ?? null;
  const unit = smallUnit(item);
  const shown = stock === null ? null : stockLines(item, stock);
  const low = stock !== null && isLow(item, stock);
  // Leaving through a button replaces the sheet's history entry, so Back returns straight to this page.
  const go = (href: string) => (e: Event) => {
    e.preventDefault();
    e.stopPropagation(); // the router would also follow the link, as a second history step
    route(href, true);
  };
  const link = (href: string, text: string, cls = 'kit-btn small') => (
    <a class={cls} href={href} onClick={go(href)}>
      {text}
    </a>
  );
  const id = encodeURIComponent(item.id);
  const supplierNames = [
    ...new Set((bought ?? []).map((r) => (r.partyId && names.get(r.partyId)) || '')),
  ].filter(Boolean);
  const margins = (['retail', 'wholesale'] as const).flatMap((kind) => {
    for (const [level] of [...levelsOf(item)].reverse()) {
      const p = profitAt(currentPricePaise(prices.rows, shopId, kind, level), costOf(level));
      if (p?.marginBp != null) return [{ kind, bp: p.marginBp }];
    }
    return [];
  });
  return (
    <Sheet open title={item.name} onClose={props.onClose}>
      <div class="item-sheet">
        <div class="item-sheet-head">
          {item.image_path && <ItemThumb path={item.image_path} name={item.name} />}
          <p class="muted">
            {unitsText(item)}
            {item.sku ? ` · ${item.sku}` : ''}
          </p>
        </div>
        {props.notices}
        <div class="item-sheet-actions">
          {canEdit(role) && link(`${appRoute.itemPrice}?id=${id}`, '₹ Change prices')}
          {canEdit(role) && link(`${appRoute.stockAdjust}?item=${id}`, '⚖ Adjust stock')}
          {props.edit ? (
            <button
              type="button"
              class={`kit-btn small${editing ? ' primary' : ''}`}
              aria-expanded={editing}
              onClick={() => setEditing((v) => !v)}
            >
              ✎ Edit item
            </button>
          ) : (
            canEdit(role) && link(`${appRoute.inventory}?item=${id}&edit=1`, '✎ Edit item')
          )}
        </div>
        {props.edit && (
          <div class="item-edit" hidden={!editing}>
            {props.edit}
          </div>
        )}
        <div aria-label="item peek" role="group">
          <span class="sr-only">
            {item.name} · Stock {stock === null ? '…' : formatQuantity(stock)} {unit}
          </span>
          <StatGrid>
            <div class="kit-stat">
              <div class="kit-stat-label">Current stock</div>
              <div
                class={`kit-stat-value num ${low || (stock ?? 0) <= 0 ? 'danger' : 'brand'}`}
                data-testid="item-stock"
              >
                {shown ? shown.main : '…'}
              </div>
              {shown?.total && <small class="muted num">{shown.total} in all</small>}
              {low && <span class="chip warning">Low stock</span>}
            </div>
            {costs && (
              <div class="kit-stat">
                <div class="kit-stat-label">Purchase rate</div>
                <div class="kit-stat-value num" data-testid="item-rate">
                  {boughtError
                    ? '—'
                    : bought === null
                      ? '…'
                      : last
                        ? rupees(last.unitPricePaise)
                        : 'Not bought'}
                </div>
                {last && <small class="muted">per {last.unitName}</small>}
              </div>
            )}
          </StatGrid>
          <section class="item-block" aria-label="Sale prices">
            <h3>
              Sale prices
              {prices.state === 'saved' && <span class="muted"> · saved copy</span>}
            </h3>
            {prices.state === 'loading' ? (
              <p class="muted">Loading…</p>
            ) : prices.state === 'failed' ? (
              <p class="muted">Unavailable. Check the connection.</p>
            ) : (
              <table>
                <tbody>
                  {[...levelsOf(item)].reverse().map(([level, name]) => {
                    const retail = currentPricePaise(prices.rows, shopId, 'retail', level);
                    const ws = currentPricePaise(prices.rows, shopId, 'wholesale', level);
                    const mrps = prices.rows.filter(
                      (p) => p.kind === 'mrp' && p.unit_level === level,
                    );
                    const mrp = (
                      mrps.find((p) => p.shop_id === shopId) ?? mrps.find((p) => p.shop_id === null)
                    )?.price_paise;
                    return (
                      <tr key={level}>
                        <th scope="row">
                          {name}
                          {mrp != null && <small class="muted"> MRP {rupees(mrp)}</small>}
                        </th>
                        <td class="item-retail num">
                          <small>Retail </small>
                          {retail === null ? <span class="unset">not set</span> : rupees(retail)}
                        </td>
                        <td class="num">
                          <small>Wholesale </small>
                          {ws === null ? <span class="unset">not set</span> : rupees(ws)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
        </div>
        {cost.length > 0 && (
          <section class="item-block" aria-label="Last cost">
            <h3>Last cost</h3>
            {[...cost].reverse().map((c, n) => (
              <div key={c.level} class={n === 0 ? 'item-cost-main num' : 'item-cost num'}>
                {rupees(c.paise)} <small>/ {c.unit}</small>
              </div>
            ))}
          </section>
        )}
        {(margins.length > 0 || supplierNames.length > 0) && (
          <p class="item-facts">
            {margins.map((m) => (
              <span key={m.kind}>
                {m.kind === 'retail' ? 'Retail' : 'Wholesale'} margin:{' '}
                <strong class={m.bp > 0 ? 'money-positive' : 'money-negative'}>{pct(m.bp)}</strong>
                {' · '}
              </span>
            ))}
            {supplierNames.length > 0 && <>Suppliers: {supplierNames.join(', ')}</>}
          </p>
        )}
        {costs && (
          <>
            <h3 class="kit-section">Purchase history</h3>
            <PriceHistoryView
              rows={bought}
              failed={boughtError}
              baseUnit={unit}
              names={names}
              onOpen={go}
            />
          </>
        )}
        <h3 class="kit-section">Sales</h3>
        {props.today && (
          <DemandChart
            shopId={shopId}
            itemId={item.id}
            baseUnit={unit}
            today={props.today}
            canReadReturns={canSeeCosts(role) || role === 'cashier'}
          />
        )}
        <StockTimeline shopId={shopId} itemId={item.id} baseUnit={unit} />
      </div>
    </Sheet>
  );
}

/** The same sheet for screens that do not hold the item's prices themselves (search results). */
export function ItemPopup(props: {
  item: Item;
  /** The figure already known (this phone's copy); the server's own replaces it. */
  stock: number | null;
  /** When that copy was saved, said when the server cannot be asked. */
  savedAt?: number;
  shopId: string;
  role: string;
  onClose: () => void;
}) {
  const { item, shopId } = props;
  const [live, setLive] = useState<number | 'failed' | null>(null);
  const [prices, setPrices] = useState<PriceState>({ rows: [], state: 'loading' });
  const [today, setToday] = useState('');
  useEffect(() => {
    let on = true;
    if (navigator.onLine)
      listStockOf(shopId, [item.id]).then(
        (rows) => on && setLive(rows.length ? Number(rows[0].qty_base) : 0),
        () => on && setLive('failed'),
      );
    else setLive('failed');
    // Said at once without signal, and after a few seconds on a weak line; an answer that still comes replaces it.
    const noPrices = () =>
      on && setPrices((p) => (p.state === 'loading' ? { rows: [], state: 'failed' } : p));
    const slow = setTimeout(() => {
      setLive((v) => v ?? 'failed');
      noPrices();
    }, SLOW_MS);
    // This shop's prices saved on the phone at once (said so), then the server's own.
    void (async () => {
      const saved = (await getDevicePrices([item.id]).catch(() => [])) as unknown as ItemPrice[];
      if (on && saved.length) setPrices({ rows: saved, state: 'saved' });
      else if (!navigator.onLine) noPrices();
      const rows = await listCurrentPrices(item.id).catch(() => null);
      if (!on) return;
      if (rows) setPrices({ rows, state: 'ok' });
      else noPrices();
    })();
    getShopBusinessDate(shopId).then(
      (d) => on && setToday(d),
      () => undefined,
    );
    return () => {
      on = false;
      clearTimeout(slow);
    };
  }, [item.id, shopId]);
  return (
    <ItemSheet
      {...props}
      stock={typeof live === 'number' ? live : props.stock}
      prices={prices}
      today={today}
      notices={
        live === 'failed' &&
        props.savedAt && (
          <p class="muted" data-testid="sheet-saved-note">
            {props.stock === null
              ? 'No answer from the server: the stock is not known yet.'
              : `No answer from the server: stock as saved on this phone at ${savedTime(props.savedAt)}.`}
          </p>
        )
      }
    />
  );
}
