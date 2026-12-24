import { useEffect, useState } from 'preact/hooks';
import {
  getDayBookText,
  getSupplierOutstanding,
  listCustomerBalances,
  listLedgerPayments,
  type LedgerDirection,
  type LedgerPayment,
} from '@dsb-pro/adapters';
import { StatGrid, StatTile, Tabs } from './Kit';
import { appRoute } from '../lib/paths';
import { daysBefore, dayText } from '../lib/dayText';
import { errorText } from '../lib/friendlyError';
import { rupees } from '../lib/money';
import { useLoad } from '../lib/useLoad';
import './ledger.css';

type Period = 'today' | 'week' | 'month' | 'all';
const PERIODS: { value: Period; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'week', label: 'This Week' },
  { value: 'month', label: 'This Month' },
  { value: 'all', label: 'All' },
];
const DIRECTIONS: { value: LedgerDirection; label: string }[] = [
  { value: 'out', label: 'Paid Out' },
  { value: 'in', label: 'Received' },
  { value: 'both', label: 'Both' },
];
const since = (period: Period, today: string) =>
  period === 'today'
    ? today
    : period === 'week'
      ? daysBefore(today, 6)
      : period === 'month'
        ? today.slice(0, 8) + '01'
        : null;

/** Money still owed, one side of the shop. Credits are left out: one never hides another party's debt. */
export const owedTotal = (balances: Iterable<string | number>): bigint => {
  let sum = 0n;
  for (const b of balances) if (BigInt(b) > 0n) sum += BigInt(b);
  return sum;
};

/** The payments, day by day. `whole` is false for the last day when there are more rows to come: no total then. */
export function byDay(rows: LedgerPayment[], more: boolean) {
  const days: { day: string; rows: LedgerPayment[]; out: bigint; in: bigint; whole: boolean }[] =
    [];
  for (const r of rows) {
    let d = days[days.length - 1];
    if (d?.day !== r.business_date)
      days.push((d = { day: r.business_date, rows: [], out: 0n, in: 0n, whole: true }));
    d.rows.push(r);
    d[r.direction] += BigInt(r.amount_paise);
  }
  if (more && days.length) days[days.length - 1]!.whole = false;
  return days;
}

/** Old-DSB Daily Ledger: four figures, then the payments of a period. Reads only; it never records anything. */
export function LedgerOverview(props: {
  shopId: string;
  today: string;
  /** Changes whenever the page has read its balances again: the payments are read again with them. */
  rev: number;
  /** The suppliers' page ('out') or the customers' ('in'). */
  side: 'out' | 'in';
  /** Owed on this page's side, which the page has already read. */
  owed: bigint;
  /** False for a cashier: only what customers paid and owe, as the server allows them. */
  full: boolean;
  /** Balance now, per supplier or customer of this page. */
  balances: Map<string, string>;
  onOpen: (id: string) => void;
}) {
  const { shopId, today, rev, side, full } = props;
  const [period, setPeriod] = useState<Period>('today');
  const [direction, setDirection] = useState<LedgerDirection>(side);
  const [day, setDay] = useState<{ of: string; paid: string; received: string } | null>(null);
  const [other, setOther] = useState<bigint | null>(null);
  const [list, setList] = useState<{ of: string; rows: LedgerPayment[]; more: boolean } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [moreError, setMoreError] = useState('');
  const from = since(period, today);
  const key = `${shopId}:${from}:${direction}`;

  const noFigures = useLoad(
    async (live) => {
      if (!full) return;
      const [rows, owed] = await Promise.all([
        getDayBookText(shopId, today, today),
        side === 'out'
          ? listCustomerBalances().then((b) => owedTotal(b.map((r) => r.balance_paise)))
          : getSupplierOutstanding(shopId).then((s) => owedTotal(s.map((r) => r.netLedgerBalance))),
      ]);
      if (!live()) return;
      const t = rows.find((r) => r.business_date === today);
      if (t) setDay({ of: today, paid: t.payments_paise, received: t.receipts_paise });
      setOther(owed);
    },
    [shopId, today, rev, full],
  );
  const noList = useLoad(
    async (live) => {
      const page = await listLedgerPayments({ shopId, from, direction });
      if (live()) setList({ of: key, ...page });
    },
    [key, rev],
  );
  useEffect(() => setMoreError(''), [key]);
  async function showMore() {
    if (!list || busy) return;
    setBusy(true);
    setMoreError('');
    try {
      // Read from the last payment on screen: if it is not there any more, payments were added or voided on another
      // phone, and going on would skip or repeat one. Then the list starts again from the newest.
      const last = list.rows.length - 1;
      const next = await listLedgerPayments({ shopId, from, direction, offset: last });
      const joins = next.rows[0]?.id === list.rows[last]?.id;
      const add = joins ? next : await listLedgerPayments({ shopId, from, direction });
      // The list may have been read again meanwhile (another period, a new payment): its answer stays.
      setList((now) =>
        now !== list
          ? now
          : {
              of: now.of,
              rows: joins ? [...now.rows, ...add.rows.slice(1)] : add.rows,
              more: add.more,
            },
      );
    } catch (e) {
      setMoreError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const shown = list?.of === key ? list : null;
  const figures = day?.of === today ? day : null;
  const money = (v: bigint | string | null | undefined) =>
    v === null || v === undefined ? '…' : rupees(v.toString());
  const suppliers = side === 'out' ? props.owed : other;
  const customers = side === 'in' ? props.owed : other;
  return (
    <section class="ledger-overview" aria-label="Daily ledger">
      <StatGrid>
        {full && (
          <>
            <StatTile
              label="Paid today (purchase)"
              value={money(figures?.paid)}
              tone="success"
              testId="tile-paid-today"
            />
            <StatTile
              label="Received today (sales)"
              value={money(figures?.received)}
              tone="success"
              testId="tile-received-today"
            />
            <StatTile
              label="Purchase outstanding"
              value={money(suppliers)}
              tone={suppliers === 0n ? 'success' : 'danger'}
              testId="tile-owed-suppliers"
            />
          </>
        )}
        <StatTile
          label="Sales receivable"
          value={money(customers)}
          tone={customers === 0n ? 'success' : 'danger'}
          testId="tile-owed-customers"
        />
      </StatGrid>
      {noFigures && <p class="muted ledger-note">{noFigures}</p>}
      <div class="ledger-tabs">
        <Tabs label="Period" value={period} options={PERIODS} onChange={setPeriod} />
        {full && (
          <Tabs label="Payments" value={direction} options={DIRECTIONS} onChange={setDirection} />
        )}
      </div>
      {!shown && <p class="muted ledger-empty">{noList || 'Loading payments…'}</p>}
      {shown && noList && (
        <p class="alert" role="alert">
          These payments may be out of date. {noList}
        </p>
      )}
      {shown && shown.rows.length === 0 && (
        <p class="ledger-empty" data-testid="ledger-no-payments">
          <strong>No payments</strong>
          <span class="muted">No payments recorded for this period</span>
        </p>
      )}
      {shown &&
        byDay(shown.rows, shown.more).map((d) => (
          <div key={d.day} class="ledger-day">
            <h3>
              <span>{dayText(d.day)}</span>
              {d.whole && (
                <span class="num">
                  {d.out > 0n && (
                    <span class="money-negative">Out: {rupees(d.out.toString())}</span>
                  )}
                  {d.out > 0n && d.in > 0n && ' · '}
                  {d.in > 0n && <span class="ledger-in">In: {rupees(d.in.toString())}</span>}
                </span>
              )}
            </h3>
            <ul class="ledger-rows">
              {d.rows.map((p) => (
                <PaymentLine
                  key={p.id}
                  p={p}
                  side={side}
                  balance={props.balances.get((side === 'out' ? p.party_id : p.customer_id) ?? '')}
                  onOpen={props.onOpen}
                />
              ))}
            </ul>
          </div>
        ))}
      {shown?.more && (
        <button type="button" class="kit-btn wide" disabled={busy} onClick={() => void showMore()}>
          {busy ? 'Loading…' : 'Show older payments'}
        </button>
      )}
      {moreError && (
        <p class="alert" role="alert">
          {moreError}
        </p>
      )}
    </section>
  );
}

function PaymentLine({
  p,
  side,
  balance,
  onOpen,
}: {
  p: LedgerPayment;
  side: 'out' | 'in';
  balance: string | undefined;
  onOpen: (id: string) => void;
}) {
  const incoming = p.direction === 'in';
  const id = p.party_id ?? p.customer_id;
  const here = side === 'out' ? !!p.party_id : !!p.customer_id;
  const name =
    p.who ??
    (p.kind === 'walkin'
      ? 'Walk-in'
      : p.kind === 'party'
        ? 'Archived supplier'
        : 'Archived customer');
  const body = (
    <>
      <span class={`ledger-mark ${incoming ? 'in' : 'out'}`} aria-hidden="true">
        {incoming ? '↓' : '↑'}
      </span>
      <span class="ledger-who">
        <strong>{name}</strong>
        <small>
          {/* The day's figures above are net of these. */}
          {incoming === (p.kind === 'party') && 'Refund · '}
          {p.mode.toUpperCase()}
          {p.reference ? ` · ${p.reference}` : ''}
        </small>
      </span>
      <span class="ledger-side">
        <strong class={`num ${incoming ? 'ledger-in' : 'money-negative'}`}>
          {rupees(p.amount_paise)}
        </strong>
        {here && balance !== undefined && (
          <small>
            {BigInt(balance) < 0n ? 'Advance' : side === 'out' ? 'Remaining' : 'Receivable'}{' '}
            {rupees(BigInt(balance) < 0n ? (-BigInt(balance)).toString() : balance)}
          </small>
        )}
      </span>
    </>
  );
  return (
    <li>
      {!id || !p.who ? (
        <span class="ledger-row">{body}</span>
      ) : here ? (
        <button type="button" class="ledger-row" onClick={() => onOpen(id)}>
          {body}
        </button>
      ) : (
        <a
          class="ledger-row"
          href={
            p.party_id
              ? `${appRoute.suppliers}?supplier=${id}`
              : `${appRoute.customers}?customer=${id}`
          }
        >
          {body}
        </a>
      )}
    </li>
  );
}
