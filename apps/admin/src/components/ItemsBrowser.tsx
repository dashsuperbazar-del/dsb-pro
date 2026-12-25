import './items.css';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import {
  listLastPurchases,
  listRetailPrices,
  type Item,
  type ItemPrice,
  type LastPurchase,
} from '@dsb-pro/adapters';
import { currentPricePaise } from '../lib/billSalePrices';
import { sizeStock, type CartonSizes } from '../lib/cartonSizes';
import {
  dayText,
  isLow,
  lastCosts,
  searchItems,
  smallLevel,
  smallUnit,
  stockLines,
  unitsText,
} from '../lib/itemView';
import { aboutStock, groupedState, groupOf, isGroup, membersOf } from '../lib/itemGroups';
import { rupees } from '../lib/money';
import { Tabs } from './Kit';

const PAGE = 40;
const FETCH_AFTER_MS = 200;

/** Reads one figure per shown row, once each, a moment after typing stops. A failed read leaves it out. */
function useRowData<T>(
  ids: string,
  enabled: boolean,
  read: (ids: string[]) => Promise<Map<string, T>>,
  /** An item whose value changed on this screen: it is read again. */
  changed?: { id: string; n: number },
): Map<string, T | null> {
  const [data, setData] = useState<Map<string, T | null>>(new Map());
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (changed?.id) asked.current.delete(changed.id);
  }, [changed?.n]);
  useEffect(() => {
    if (!enabled || !ids) return;
    const timer = setTimeout(() => {
      const missing = ids.split(',').filter((id) => !asked.current.has(id));
      if (!missing.length) return;
      missing.forEach((id) => asked.current.add(id));
      read(missing).then(
        (rows) =>
          setData((m) => {
            const next = new Map(m);
            for (const id of missing) next.set(id, rows.get(id) ?? null);
            return next;
          }),
        () => missing.forEach((id) => asked.current.delete(id)),
      );
    }, FETCH_AFTER_MS);
    return () => clearTimeout(timer);
  }, [ids, enabled, changed?.n]);
  return data;
}

/**
 * The Items list as old DSB showed it: name with units and GST, last cost and date, stock in both units. It keeps
 * its own search text, so typing redraws this list only.
 */
export function ItemsBrowser(props: {
  items: Item[];
  /** item id → on-hand in the smallest unit; null while unknown. */
  stock: Map<string, number> | null;
  /** Items in more than one carton size (0108). */
  cartons?: CartonSizes | null;
  shopId: string;
  canSeeCosts: boolean;
  onOpen: (id: string) => void;
  priceChanged?: { id: string; n: number };
  /** "+ Add item" form. */
  addForm: ComponentChildren;
}) {
  const { items, stock, shopId } = props;
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'all' | 'low'>('all');
  const [count, setCount] = useState(PAGE);
  const [lowOpen, setLowOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const qtyOf = (id: string) => stock?.get(id) ?? 0;
  const low = useMemo(
    () => (stock ? items.filter((i) => isLow(i, stock.get(i.id) ?? 0)) : []),
    [items, stock],
  );
  const matches = useMemo(
    () => searchItems(tab === 'low' ? low : items, query),
    [items, low, tab, query],
  );
  const rows = matches.slice(0, count);
  const ids = rows.map((i) => i.id).join(',');
  const prices = useRowData<ItemPrice[]>(
    ids,
    shopId !== '',
    async (ask) => {
      const out = new Map<string, ItemPrice[]>();
      for (const p of await listRetailPrices(ask))
        out.set(p.item_id, [...(out.get(p.item_id) ?? []), p]);
      return out;
    },
    props.priceChanged,
  );
  const bought = useRowData<LastPurchase>(ids, shopId !== '' && props.canSeeCosts, (ask) =>
    listLastPurchases(shopId, ask),
  );
  const show = (fn: () => void) => {
    fn();
    setCount(PAGE);
  };
  return (
    <section class="items-browser" aria-label="Stock items">
      <div class="items-head">
        {props.addForm}
        <div class="search-box items-search">
          <input
            ref={input}
            type="search"
            aria-label="Find stock item"
            placeholder="Search items…"
            autoComplete="off"
            value={query}
            onInput={(e) => {
              const v = e.currentTarget.value;
              show(() => setQuery(v));
            }}
          />
          {query && (
            <button
              type="button"
              class="search-clear"
              aria-label="Clear search"
              onClick={() => {
                show(() => setQuery(''));
                input.current?.focus();
              }}
            >
              ×
            </button>
          )}
        </div>
        <Tabs
          label="Show items"
          value={tab}
          options={[
            { value: 'all', label: 'All Items' },
            { value: 'low', label: 'Low Stock' },
          ]}
          onChange={(v) => show(() => setTab(v))}
        />
      </div>
      {low.length > 0 && tab === 'all' && !query && (
        <div class="low-banner">
          <button type="button" aria-expanded={lowOpen} onClick={() => setLowOpen((v) => !v)}>
            <span>⚠ Low Stock ({low.length} items)</span>
            <span>{lowOpen ? '▲ Hide' : '▼ Show'}</span>
          </button>
          {lowOpen && (
            <ul>
              {low.slice(0, 30).map((i) => (
                <li key={i.id}>
                  <button type="button" onClick={() => props.onOpen(i.id)}>
                    <span>{i.name}</span>
                    <strong class="num">{stockLines(i, qtyOf(i.id)).main}</strong>
                  </button>
                </li>
              ))}
              {low.length > 30 && <li class="muted">Open the Low Stock tab for all of them.</li>}
            </ul>
          )}
        </div>
      )}
      <div class="item-rows">
        {rows.map((i) => {
          const level = smallLevel(i);
          const unit = smallUnit(i);
          const retail = prices.get(i.id)
            ? currentPricePaise(prices.get(i.id)!, shopId, 'retail', level)
            : null;
          const last = bought.get(i.id);
          const cost = lastCosts(i, last);
          const big = cost[0];
          const small = cost.length > 1 ? cost[cost.length - 1] : null;
          const qty = qtyOf(i.id);
          const s = stock ? stockLines(i, qty) : null;
          const split = stock ? sizeStock(i, qty, props.cartons?.get(i.id)) : [];
          return (
            <button type="button" class="item-row" key={i.id} onClick={() => props.onOpen(i.id)}>
              <span class="item-main">
                <strong>{i.name}</strong>
                <small>{unitsText(i)}</small>
                {isGroup(i) && <small class="chip">Group of {membersOf(items, i.id).length}</small>}
                {i.group_id && <small>Part of {groupOf(items, i)?.name ?? 'a group'}</small>}
                {retail !== null && (
                  <small class="item-sale">
                    Sale {rupees(retail)} / {unit}
                  </small>
                )}
                {last && (
                  <small>
                    {dayText(last.businessDate)} · {last.partyName ?? 'No supplier'}
                  </small>
                )}
              </span>
              {big && (
                <span class="item-cost-col num">
                  <strong>{rupees(big.paise)}</strong>
                  <small>{big.unit} cost</small>
                  {small && (
                    <>
                      <b>{rupees(small.paise)}</b>
                      <small>{small.unit} cost</small>
                    </>
                  )}
                </span>
              )}
              <span class="item-qty num">
                <strong class={groupedState(i, stock) ? 'low' : ''}>
                  {s ? aboutStock(i, split.length ? (s.total ?? s.main) : s.main) : '…'}
                </strong>
                {split.length
                  ? split.map((x) => <small key={x.pack}>{x.text}</small>)
                  : s?.total && <small>{s.total}</small>}
                {s && isLow(i, qty) && <span class="chip warning">Low stock</span>}
              </span>
            </button>
          );
        })}
      </div>
      {matches.length === 0 && items.length > 0 && (
        <p class="empty-state">{query ? `No item matches “${query}”.` : 'No low-stock items.'}</p>
      )}
      {matches.length > rows.length && (
        <button type="button" class="kit-btn wide" onClick={() => setCount((n) => n + PAGE)}>
          Show more ({matches.length - rows.length} left)
        </button>
      )}
      <p class="muted">
        {query || tab === 'low'
          ? `${matches.length} of ${items.length} items`
          : `${items.length} items`}
      </p>
    </section>
  );
}
