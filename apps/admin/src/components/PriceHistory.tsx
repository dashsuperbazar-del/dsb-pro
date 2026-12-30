import { errorSays } from '../lib/friendlyError';
import { formatQuantity } from '@dsb-pro/core';
import { useEffect, useState } from 'preact/hooks';
import { listItemPurchasePrices, type ItemPurchasePrice, type Party } from '@dsb-pro/adapters';
import { chartPoints, pricePoints, priceSummary } from '../lib/priceHistory';
import { rupees } from '../lib/money';
import { dayText } from '../lib/itemView';
import { appRoute } from '../lib/paths';

// I08: recent purchase cost of an item, per base unit, with a small trend line. Read-only.
export function PriceHistory(props: {
  shopId: string;
  itemId: string;
  baseUnit: string;
  parties: Party[];
}) {
  const { shopId, itemId } = props;
  const [rows, setRows] = useState<ItemPurchasePrice[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    setRows(null);
    setError('');
    if (!shopId || !itemId) return;
    listItemPurchasePrices(shopId, itemId).then(
      (r) => alive && setRows(r),
      (e) => alive && setError(errorSays(e)),
    );
    return () => {
      alive = false;
    };
  }, [shopId, itemId]);

  return (
    <PriceHistoryView
      rows={rows}
      failed={error !== ''}
      baseUnit={props.baseUnit}
      names={new Map(props.parties.map((p) => [p.id, p.name]))}
    />
  );
}

/** The same history for a screen that already read the purchases. */
export function PriceHistoryView(props: {
  rows: ItemPurchasePrice[] | null;
  failed: boolean;
  baseUnit: string;
  names: Map<string, string>;
  /** The note on what the prices are stands with the page's own heading. */
  noteAbove?: boolean;
  /** Opens the bill of a purchase; without it the rows are plain text. */
  onOpen?: (href: string) => (e: Event) => void;
}) {
  const { rows, baseUnit, onOpen } = props;
  const [all, setAll] = useState(false);
  if (props.failed) return <p class="muted">Purchase price history is unavailable right now.</p>;
  if (rows === null) return <p class="muted">Loading purchase prices…</p>;
  const points = pricePoints(rows);
  if (!points.length) return <p class="muted">No purchases of this item yet.</p>;
  // Free pieces stay in the list, but they are not a price.
  const paid = points.filter((p) => p.row.lineTotalPaise > 0);
  const summary = priceSummary(paid);
  const pts = chartPoints(paid);
  const name = (id: string | null) =>
    id === null ? 'No supplier' : (props.names.get(id) ?? 'Supplier');
  const newest = [...points].reverse();
  // Bought in two carton sizes: each line says which one, or 480 and 604.80 look like the same carton.
  const packOf = (r: ItemPurchasePrice) =>
    r.unitLevel === 1 && r.unitName !== baseUnit && r.qty > 0
      ? Math.round((r.baseQty / r.qty) * 1e6) / 1e6
      : null;
  const sizes = new Set(rows.map(packOf).filter((n) => n !== null));
  const unitOf = (r: ItemPurchasePrice) => {
    const pack = sizes.size > 1 ? packOf(r) : null;
    return pack === null ? r.unitName : `${r.unitName} of ${pack}`;
  };
  return (
    <section aria-label="Purchase price history" class="price-history">
      {/* One purchase says it all in its own line below. */}
      {summary && paid.length > 1 && (
        <p>
          Last purchase price <strong class="num">{rupees(summary.last)}</strong> per {baseUnit}
          {summary.changeFromPrevious !== null && summary.changeFromPrevious !== 0 && (
            <>
              {' '}
              <strong class={summary.changeFromPrevious > 0 ? 'money-negative' : 'money-positive'}>
                ({summary.changeFromPrevious > 0 ? 'up' : 'down'}{' '}
                {rupees(Math.abs(summary.changeFromPrevious))})
              </strong>
            </>
          )}
          {summary.min !== summary.max && (
            <>
              {' '}
              · range {rupees(summary.min)}–{rupees(summary.max)}
            </>
          )}
        </p>
      )}
      {pts.length > 1 && (
        <svg viewBox="0 0 320 100" role="img" aria-label="Purchase cost trend" class="price-chart">
          <polyline
            points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
            fill="none"
            stroke="currentColor"
            stroke-width="2"
          />
          {pts.map((p) => (
            <circle
              key={`${p.point.row.billId}:${p.point.row.lineNo}`}
              cx={p.x}
              cy={p.y}
              r="3"
              fill="currentColor"
            >
              <title>
                {p.point.date}: {rupees(p.point.perBasePaise)} per {baseUnit}
              </title>
            </circle>
          ))}
        </svg>
      )}
      <ul class="buy-list">
        {newest.slice(0, all ? undefined : 5).map((p) => {
          const href = `${appRoute.purchases}?bill=${encodeURIComponent(p.row.billId)}`;
          return (
            <li key={`${p.row.billId}:${p.row.lineNo}`}>
              <span>
                <strong>{name(p.row.partyId)}</strong>
                <small>
                  {dayText(p.date)}
                  {onOpen && (
                    <>
                      {' · '}
                      <a href={href} onClick={onOpen(href)}>
                        Open bill
                      </a>
                    </>
                  )}
                </small>
              </span>
              <span class="buy-side num">
                <strong>{p.row.lineTotalPaise > 0 ? rupees(p.row.lineTotalPaise) : 'Free'}</strong>
                <small>
                  {formatQuantity(p.row.qty)} {unitOf(p.row)} × {rupees(p.row.unitPricePaise)}
                </small>
                {p.row.unitName !== baseUnit && p.row.lineTotalPaise > 0 && (
                  <small>
                    {rupees(p.perBasePaise)} per {baseUnit}
                  </small>
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {newest.length > 5 && !all && (
        <button type="button" class="kit-btn small" onClick={() => setAll(true)}>
          Show {newest.length - 5} more
        </button>
      )}
      {!props.noteAbove && (
        <p class="hint field">Item prices before any bill discount, extra charges or round-off.</p>
      )}
    </section>
  );
}
