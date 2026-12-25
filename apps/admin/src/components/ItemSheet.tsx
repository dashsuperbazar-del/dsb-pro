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
import { currentPricePaise, smallPer } from '../lib/billSalePrices';
import {
  isLow,
  lastCosts,
  savedTime,
  SLOW_MS,
  smallUnit,
  stockLines,
  unitsText,
} from '../lib/itemView';
import { boughtPer, newestPurchase } from '../lib/priceHistory';
import { rupees } from '../lib/money';
import { getDevicePrices } from '../lib/offlineSync';
import { appRoute } from '../lib/paths';
import { levelsOf } from '../lib/priceDesk';
import { profitAt } from '../lib/priceDeskCard';
import { useBackClose } from '../lib/backClose';
import { aboutStock, groupOf, isGroup, membersOf } from '../lib/itemGroups';
import { CartonStock, useItemCartons } from './CartonStock';
import { CartonPriceForm, useCartonPrices } from './CartonPrices';
import { pricedPacks } from '../lib/cartonSizes';
import { DemandChart } from './DemandChart';
import { GroupItems } from './ItemGroupBox';
import { ItemThumb } from './ItemThumb';
import { Sheet, StatGrid } from './Kit';
import { PriceHistoryView } from './PriceHistory';
import { StockTimeline } from './StockTimeline';

export type PriceState = { rows: ItemPrice[]; state: 'loading' | 'failed' | 'saved' | 'ok' };
const canSeeCosts = (role: string) => ['owner', 'manager', 'accountant'].includes(role);
const canEdit = (role: string) => role === 'owner' || role === 'manager';
const pct = (bp: number) => `${(bp / 100).toFixed(1)}%`;

/** A sale price and what it earns over the last cost. The profit is left out when the price or the cost is not known. */
function PriceCell(props: {
  kind: 'retail' | 'wholesale';
  paise: number | null;
  cost: number | null;
  mrp?: number | null;
}) {
  const p = profitAt(props.paise, props.cost);
  return (
    <td class={`num item-${props.kind}`}>
      <small>{props.kind === 'retail' ? 'Retail' : 'Wholesale'} </small>
      {props.paise === null ? (
        <span class="unset">not set</span>
      ) : (
        <strong class={props.paise >= 1_00_000_00 ? 'long' : undefined}>
          {rupees(props.paise)}
        </strong>
      )}
      {p && (
        <small class={`item-profit ${p.paise > 0 ? 'money-positive' : 'money-negative'}`}>
          {' '}
          {p.paise === 0 ? (
            'No profit'
          ) : (
            <>
              {p.paise < 0 ? 'Loss' : 'Profit'} {rupees(Math.abs(p.paise))}
              {p.marginBp != null && ` (${pct(Math.abs(p.marginBp))})`}
            </>
          )}
        </small>
      )}
      {props.mrp != null && <small class="item-mrp"> MRP {rupees(props.mrp)}</small>}
    </td>
  );
}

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
  /** The shop's items, to name a billing group and the items in it (0110). */
  items?: readonly Item[];
  /** After an item was put in the group or taken out. */
  onGroupChanged?: (note: string) => void | Promise<void>;
}) {
  const { item, stock, shopId, role, prices } = props;
  const group = isGroup(item);
  useBackClose(props.onClose);
  const [bought, setBought] = useState<ItemPurchasePrice[] | null>(null);
  const [boughtError, setBoughtError] = useState(false);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [editing, setEditing] = useState(Boolean(props.startEditing));
  // A group is never bought: its cost is that of whichever item was sold.
  const costs = canSeeCosts(role) && !group;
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
  const cost = lastCosts(item, last && { ...last, per: boughtPer(last) });
  const cartons = useItemCartons(shopId, item, stock);
  // The other carton sizes it is sold in, each with a price of its own (0109).
  const packs = pricedPacks(item, cartons.sizes);
  const packPrices = useCartonPrices(shopId, item.id, Boolean(shopId) && packs.length > 0);
  // A carton of another size than the item's own: its cost stands beside the cost of an own carton.
  const otherSize =
    !!last && Math.abs((boughtPer(last) ?? 0) - smallPer(item, last.unitLevel as 1 | 2 | 3)) > 1e-6;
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
          {canEdit(role) &&
            (group || item.group_id
              ? link(
                  `${appRoute.stockManager}?group=${encodeURIComponent(item.group_id ?? item.id)}`,
                  '⚖ Count the shelf',
                )
              : link(`${appRoute.stockAdjust}?item=${id}`, '⚖ Adjust stock'))}
          {canEdit(role) &&
            item.group_id &&
            link(`${appRoute.stockAdjust}?item=${id}`, 'Damaged or expired')}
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
            <div
              class={`kit-stat item-stock-tile${low || (stock ?? 1) <= 0 ? ' item-stock-low' : ''}${
                cartons.split.length ? ' item-stock-split' : ''
              }`}
            >
              <div class="kit-stat-label">Current stock</div>
              <div class="kit-stat-value num" data-testid="item-stock">
                {/* A number stays with its unit when the stock takes two lines. */}
                {shown
                  ? aboutStock(
                      item,
                      cartons.split.length ? (shown.total ?? shown.main) : shown.main,
                    ).replace(/(\d) /g, '$1\u00a0')
                  : '…'}
              </div>
              {shown?.total && !cartons.split.length && (
                <small class="muted num">{shown.total} in all</small>
              )}
              {stock !== null && (
                <CartonStock
                  shopId={shopId}
                  item={item}
                  stock={stock}
                  split={cartons.split}
                  sizes={cartons.sizes}
                  canCorrect={canEdit(role)}
                  onSaved={cartons.reload}
                />
              )}
              {low && <span class="chip warning">Low stock</span>}
              {item.group_id && (
                <small class="muted">
                  Billed as {(props.items && groupOf(props.items, item)?.name) ?? 'part of a group'}
                  : exact once the shelf is counted.
                </small>
              )}
            </div>
            {costs && (
              <div class="kit-stat item-rate-tile">
                <div class="kit-stat-label">Last cost</div>
                <div class="kit-stat-value num" data-testid="item-rate">
                  {boughtError
                    ? '—'
                    : bought === null
                      ? '…'
                      : last
                        ? rupees(Math.round(last.costPaise))
                        : 'Not bought'}
                </div>
                {last && (
                  <small class="muted">
                    per {last.unitName}
                    {otherSize && ` of ${formatQuantity(String(boughtPer(last)))} ${unit}`}
                  </small>
                )}
                {last && Math.abs(last.costPaise - last.unitPricePaise) > 1 && (
                  <small class="item-rate-bill muted">
                    Bill rate {rupees(last.unitPricePaise)}, with its GST and discount
                  </small>
                )}
                {cost
                  .filter((c) => c.level !== last?.unitLevel || otherSize)
                  .map((c) => (
                    <div key={c.level} class="item-rate-other num">
                      <strong>{rupees(c.paise)}</strong>{' '}
                      <small class="muted">
                        per {c.unit}
                        {c.level === last?.unitLevel &&
                          ` of ${formatQuantity(String(smallPer(item, c.level)))} ${unit}`}
                      </small>
                    </div>
                  ))}
              </div>
            )}
          </StatGrid>
          <section class="item-block item-prices" aria-label="Sale prices">
            <h3>
              Sale prices
              {prices.state === 'saved' && <span class="muted"> · saved copy</span>}
            </h3>
            {costs && (
              <p class="hint">
                Profit is the sale price minus the last cost. The sale price is counted with its GST
                inside. The cost counts the GST and discount typed on the item's line, not a
                discount or charge on the whole bill. The % is of the sale price.
              </p>
            )}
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
                          {/* Beside "CTN of 144", its own carton is named by its size too. */}
                          {level === 1 && packPrices.rows && packs.length > 0
                            ? `${name} of ${formatQuantity(String(item.conv1))}`
                            : name}
                        </th>
                        <PriceCell kind="retail" paise={retail} cost={costOf(level)} mrp={mrp} />
                        <PriceCell kind="wholesale" paise={ws} cost={costOf(level)} />
                      </tr>
                    );
                  })}
                  {packPrices.rows &&
                    packs.map((pack) => {
                      const own = costOf(1);
                      const cost =
                        own === null ? null : Math.round((own * pack) / Number(item.conv1));
                      const at = (kind: 'retail' | 'wholesale') =>
                        currentPricePaise(packPrices.rows!, shopId, kind, 1, pack);
                      return (
                        <tr key={`of-${pack}`}>
                          <th scope="row">
                            {item.unit1} of {formatQuantity(String(pack))}
                          </th>
                          <PriceCell kind="retail" paise={at('retail')} cost={cost} />
                          <PriceCell kind="wholesale" paise={at('wholesale')} cost={cost} />
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            )}
            {(role === 'owner' || role === 'manager') &&
              packPrices.rows &&
              prices.state !== 'failed' &&
              prices.state !== 'loading' && (
                <CartonPriceForm
                  shopId={shopId}
                  item={item}
                  packs={packs}
                  prices={[...prices.rows, ...packPrices.rows]}
                  onSaved={packPrices.reload}
                />
              )}
          </section>
        </div>
        {group && props.items && (
          <section class="item-block" aria-label="Items in this group">
            <h3>Items in this group</h3>
            <GroupItems
              group={item}
              items={props.items}
              shopId={shopId}
              canEdit={(role === 'owner' || role === 'manager') && !!props.onGroupChanged}
              onChanged={props.onGroupChanged ?? (() => undefined)}
            />
          </section>
        )}
        {supplierNames.length > 0 && (
          <p class="item-facts">
            Suppliers: <strong>{supplierNames.join(', ')}</strong>
          </p>
        )}
        {costs && (
          <>
            <h3 class="kit-section">Purchase history</h3>
            <p class="hint">Item prices before any bill discount, extra charges or round-off.</p>
            <PriceHistoryView
              noteAbove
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
        {!group && <StockTimeline shopId={shopId} itemId={item.id} baseUnit={unit} />}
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
  items?: readonly Item[];
}) {
  const { item, shopId } = props;
  // A group's stock is that of its items together.
  const parts = isGroup(item) && props.items ? membersOf(props.items, item.id) : null;
  const [live, setLive] = useState<number | 'failed' | null>(null);
  const [prices, setPrices] = useState<PriceState>({ rows: [], state: 'loading' });
  const [today, setToday] = useState('');
  useEffect(() => {
    let on = true;
    if (navigator.onLine)
      listStockOf(shopId, parts ? parts.map((i) => i.id) : [item.id]).then(
        (rows) => on && setLive(rows.reduce((s, r) => s + Number(r.qty_base), 0)),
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
