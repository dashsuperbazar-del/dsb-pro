import { errorSays } from '../lib/friendlyError';
import '../quickBill.css';
// Price Desk list (owner/manager only — shows cost). Owner decisions 4 Dec 2026: last buy cost, retail, wholesale and
// margin per unit; "Missing sale price (n)" first; each price links to the item price page (✎ when unset). Each save is a new dated
// item_prices row through set_item_price (history kept; a second device's save is kept too, newest wins).
import {
  listAllCurrentPrices,
  listItems,
  listLastPurchaseCosts,
  listStock,
} from '@dsb-pro/adapters';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { FullScreenPage } from '../components/FullScreenPage';
import { ItemThumb } from '../components/ItemThumb';
import { getOfflineRuntimeIdentity, waitForOfflineRuntime } from '../lib/offlineSync';
import { appRoute } from '../lib/paths';
import { rupees } from '../lib/money';
import {
  deskRows,
  unitLine,
  pct,
  withPurchaseCosts,
  type DeskItem,
  type DeskPrice,
} from '../lib/priceDesk';
import { stockWords, useCartonSizes } from '../lib/cartonSizes';
import { profitAt } from '../lib/priceDeskCard';
import { withGroupStock } from '../lib/itemGroups';
import { SearchBox } from '../components/SearchBox';

type Filter = 'all' | 'missing' | 'below';

export function PriceDeskScreen() {
  const [role, setRole] = useState('');
  const [ready, setReady] = useState(false);
  const [shopId, setShopId] = useState('');
  const [items, setItems] = useState<DeskItem[] | null>(null);
  const [prices, setPrices] = useState<DeskPrice[]>([]);
  const [stock, setStock] = useState<Map<string, number> | null>(null);
  const cartons = useCartonSizes(stock ? shopId : '', stock);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('missing');

  async function load(shop = shopId) {
    setErr('');
    try {
      const [it, pr, buys] = await Promise.all([
        listItems(),
        listAllCurrentPrices(shop),
        listLastPurchaseCosts(shop),
      ]);
      setItems(it);
      setPrices(withPurchaseCosts(pr, buys));
      // Stock is extra detail: a failed read leaves the prices usable.
      listStock(shop)
        .then((rows) =>
          setStock(withGroupStock(it, new Map(rows.map((r) => [r.item_id, Number(r.qty_base)])))),
        )
        .catch(() => setStock(null));
    } catch (e) {
      setErr(
        navigator.onLine
          ? `Could not load prices: ${errorSays(e)}`
          : 'Price Desk needs the internet. Connect and try again.',
      );
    }
  }
  useEffect(() => {
    void waitForOfflineRuntime().then(() => {
      const id = getOfflineRuntimeIdentity();
      setRole(id?.role ?? '');
      setReady(true);
      setShopId(id?.shopId ?? '');
      if (id && (id.role === 'owner' || id.role === 'manager')) void load(id.shopId);
    });
  }, []);

  const rows = useMemo(() => deskRows(items ?? [], prices), [items, prices]);
  const missingN = rows.filter((r) => r.missing).length;
  const belowN = rows.filter((r) => r.cells.some((c) => c.belowCost.length)).length;
  useEffect(() => {
    if (items && filter === 'missing' && missingN === 0) setFilter('all');
  }, [items, missingN]);
  const needle = q.trim().toLowerCase();
  const shown = rows
    .filter(
      (r) =>
        filter === 'all' ||
        (filter === 'missing' ? r.missing : r.cells.some((c) => c.belowCost.length)),
    )
    .filter(
      (r) =>
        !needle ||
        r.item.name.toLowerCase().includes(needle) ||
        (r.item.sku ?? '').toLowerCase() === needle,
    )
    .slice(0, 150);

  if (ready && role !== 'owner' && role !== 'manager')
    return (
      <FullScreenPage title="Items Price Desk" fallback={appRoute.home}>
        <p>Only the owner or a manager can open the Price Desk.</p>
      </FullScreenPage>
    );

  return (
    <FullScreenPage title="Items Price Desk" fallback={appRoute.home} class="price-desk">
      {err && <p role="alert">{err}</p>}
      <div class="calc-chips">
        <button
          type="button"
          class={filter === 'missing' ? 'chip on' : 'chip'}
          onClick={() => setFilter('missing')}
        >
          Missing sale price ({missingN})
        </button>
        <button
          type="button"
          class={filter === 'below' ? 'chip on' : 'chip'}
          onClick={() => setFilter('below')}
        >
          Below cost ({belowN})
        </button>
        <button
          type="button"
          class={filter === 'all' ? 'chip on' : 'chip'}
          onClick={() => setFilter('all')}
        >
          All ({rows.length})
        </button>
      </div>
      <SearchBox
        placeholder="Search item or SKU"
        aria-label="Search item"
        value={q}
        onText={setQ}
      />
      {items === null && !err ? (
        <p class="muted">Loading…</p>
      ) : (
        <ul class="pd-list">
          {shown.map((r) => (
            <li key={r.item.id} class={r.missing ? 'card pd-row missing' : 'card pd-row'}>
              <div class="pd-head">
                <ItemThumb path={r.item.image_path} name={r.item.name} />
                <a href={`${appRoute.itemPrice}?id=${encodeURIComponent(r.item.id)}`}>
                  <strong>{r.item.name}</strong>
                </a>
                <a
                  class="pd-edit"
                  href={`${appRoute.itemPrice}?id=${encodeURIComponent(r.item.id)}`}
                  aria-label={`Edit prices for ${r.item.name}`}
                >
                  ✎
                </a>
              </div>
              {r.missing && <span class="pd-tag">No sale price</span>}
              <p class="muted pd-units">
                {unitLine(r.item)}
                {stock && (
                  <>
                    {' · '}
                    <span class="pd-stock">
                      Stock {stockWords(r.item, stock.get(r.item.id) ?? 0, cartons?.get(r.item.id))}
                    </span>
                  </>
                )}
              </p>
              {r.cells.map((c) => {
                const rp = profitAt(c.retail, c.costPaise);
                const wp = profitAt(c.wholesale, c.costPaise);
                return (
                  <a
                    key={c.level}
                    class="pd-cell pd-price"
                    href={`${appRoute.itemPrice}?id=${encodeURIComponent(r.item.id)}`}
                    aria-label={`Prices per ${c.unit} for ${r.item.name}`}
                  >
                    <span class="pd-unit">
                      Per <strong>{c.unit}</strong> · Buy cost{' '}
                      {c.costPaise == null ? '—' : rupees(c.costPaise)}
                    </span>
                    <span class="pd-line">
                      Retail <b>{c.retail == null ? 'not set' : rupees(c.retail)}</b>
                      {rp && (
                        <small class={rp.paise < 0 ? 'alert' : ''}>
                          {' '}
                          profit {rupees(rp.paise)} · {pct(rp.marginBp)} margin
                        </small>
                      )}
                    </span>
                    <span class="pd-line">
                      Wholesale <b>{c.wholesale == null ? 'not set' : rupees(c.wholesale)}</b>
                      {wp && (
                        <small class={wp.paise < 0 ? 'alert' : ''}>
                          {' '}
                          profit {rupees(wp.paise)} · {pct(wp.marginBp)} margin
                        </small>
                      )}
                    </span>
                    {c.belowCost.length > 0 && (
                      <span class="alert">Below cost: {c.belowCost.join(', ')}</span>
                    )}
                  </a>
                );
              })}
            </li>
          ))}
        </ul>
      )}
    </FullScreenPage>
  );
}
