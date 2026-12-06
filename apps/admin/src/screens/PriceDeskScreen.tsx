import '../quickBill.css';
// Price Desk list (owner/manager only — shows cost). Owner decisions 4 Dec 2026: last buy cost, retail, wholesale and
// margin per unit; "Missing sale price (n)" first; each price links to the item price page (✎ when unset). Each save is a new dated
// item_prices row through set_item_price (history kept; a second device's save is kept too, newest wins).
import { listAllCurrentPrices, listItems, listLastPurchaseCosts } from '@dsb-pro/adapters';
import { useEffect, useMemo, useState } from 'preact/hooks';
import { FullScreenPage } from '../components/FullScreenPage';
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

type Filter = 'all' | 'missing' | 'below';

export function PriceDeskScreen() {
  const [role, setRole] = useState('');
  const [ready, setReady] = useState(false);
  const [shopId, setShopId] = useState('');
  const [items, setItems] = useState<DeskItem[] | null>(null);
  const [prices, setPrices] = useState<DeskPrice[]>([]);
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
    } catch (e) {
      setErr(
        navigator.onLine
          ? `Could not load prices: ${e instanceof Error ? e.message : String(e)}`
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
      <input
        type="search"
        placeholder="Search item or SKU"
        aria-label="Search item"
        value={q}
        onInput={(e) => setQ((e.target as HTMLInputElement).value)}
      />
      {items === null && !err ? (
        <p class="muted">Loading…</p>
      ) : (
        <ul class="pd-list">
          {shown.map((r) => (
            <li key={r.item.id} class={r.missing ? 'card pd-row missing' : 'card pd-row'}>
              <a href={`${appRoute.itemPrice}?id=${encodeURIComponent(r.item.id)}`}>
                <strong>{r.item.name}</strong>
              </a>
              {r.missing && <span class="pd-tag">No sale price</span>}
              <p class="muted pd-units">{unitLine(r.item)}</p>
              {r.cells.map((c) => (
                <div key={c.level} class="pd-cell">
                  <span>
                    per <strong>{c.unit}</strong> · cost{' '}
                    {c.costPaise == null ? '—' : rupees(c.costPaise)} · margin {pct(c.marginBp)}
                    {c.belowCost.length > 0 && (
                      <span class="alert"> · below cost ({c.belowCost.join(', ')})</span>
                    )}
                  </span>
                  <a
                    class="pd-price"
                    href={`${appRoute.itemPrice}?id=${encodeURIComponent(r.item.id)}`}
                    aria-label={`Prices per ${c.unit} for ${r.item.name}`}
                  >
                    {c.retail == null && c.wholesale == null ? (
                      <span aria-hidden="true">✎</span>
                    ) : (
                      <>
                        {c.retail == null ? '✎' : rupees(c.retail)}
                        {c.wholesale != null && <small> W {rupees(c.wholesale)}</small>}
                      </>
                    )}
                  </a>
                </div>
              ))}
            </li>
          ))}
        </ul>
      )}
    </FullScreenPage>
  );
}
