import { useEffect, useState } from 'preact/hooks';
import { daySummaryText } from '../lib/daySummary';
import {
  DAY_ROWS,
  getDayBook,
  getDayEntries,
  getDefaultShopId,
  getExpensesByCategory,
  getProfitReport,
  getShopBusinessDate,
  type DayBookRow,
  type DayEntries,
  type DayEntry,
  type ProfitReport,
} from '@dsb-pro/adapters';
import { appRoute } from '../lib/paths';
import { rupees } from '../lib/money';
import { useLoad } from '../lib/useLoad';
import { PageHead, StatTile } from '../components/Kit';

/** Old-DSB Day Book and Profit Report pages (rebuild R12). Read-only: the same server reports as Reports. */

/** One of the day's lists (old DSB): each record with its amount, opening where it can be changed. */
function DayList({
  title,
  rows,
  none,
  noName,
  tone,
  href,
}: {
  title: string;
  rows: DayEntry[];
  none: string;
  noName: string;
  tone: 'danger' | 'success' | 'warning';
  href: (e: DayEntry) => string;
}) {
  return (
    <section class="flat" aria-label={title}>
      <h2 class="kit-section">{title}</h2>
      {rows.length === 0 && <p class="muted">{none}</p>}
      {rows.map((e) => (
        <a key={e.id} class="kit-doc" href={href(e)}>
          <span class="kit-doc-main">
            <span class="kit-doc-party">{e.who ?? noName}</span>
            <span class="kit-doc-meta">
              {[e.kind === 'return' ? 'Return' : e.kind === 'refund' ? 'Refund' : '', e.note]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
          <span class={`kit-doc-amount num db-${tone}`}>{rupees(e.paise)}</span>
        </a>
      ))}
    </section>
  );
}

const sum = (rows: DayBookRow[], k: keyof DayBookRow) =>
  rows.reduce((a, r) => a + Number(r[k] ?? 0), 0);

export function DayBookScreen() {
  const [shop, setShop] = useState('');
  const [date, setDate] = useState('');
  const [rows, setRows] = useState<DayBookRow[] | null>(null);
  const noShop = useLoad(async () => {
    const s = await getDefaultShopId();
    const today = await getShopBusinessDate(s);
    setShop(s);
    setDate((picked) => picked || today);
  }, []);
  const noDay = useLoad(
    async (live) => {
      if (!shop || !date) return;
      setRows(null);
      const r = await getDayBook(shop, date, date);
      if (live()) setRows(r);
    },
    [shop, date],
  );
  // Read apart from the totals: a list that cannot be read must not hide them.
  const [day, setDay] = useState<DayEntries | null>(null);
  const noList = useLoad(
    async (live) => {
      if (!shop || !date) return;
      setDay(null);
      const d = await getDayEntries(shop, date);
      if (live()) setDay(d);
    },
    [shop, date],
  );
  const v = (k: keyof DayBookRow) => (rows ? rupees(String(sum(rows, k))) : '…');
  return (
    <main class="page daybook-page">
      <PageHead
        title="Day Book"
        sub={
          date
            ? new Date(date + 'T00:00').toLocaleDateString('en-IN', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              })
            : ''
        }
      >
        <input
          type="date"
          aria-label="Day"
          value={date}
          onInput={(e) => e.currentTarget.value && setDate(e.currentTarget.value)}
        />
      </PageHead>
      {(noShop || noDay) && <p role="alert">{noShop || noDay}</p>}
      <div class="db-grid">
        <StatTile label="Purchased" value={v('purchases_paise')} tone="danger" />
        <StatTile label="Sold" value={v('sales_paise')} tone="success" />
        <StatTile label="Paid Out" value={v('payments_paise')} tone="danger" />
        <StatTile label="Received" value={v('receipts_paise')} tone="success" />
        <StatTile label="Expenses" value={v('expenses_paise')} />
        <StatTile
          label="Net Cash"
          value={v('net_cashflow_paise')}
          tone={rows && sum(rows, 'net_cashflow_paise') < 0 ? 'danger' : 'brand'}
        />
      </div>
      {noList && !noDay && <p role="alert">{noList}</p>}
      {day && (
        <div data-testid="day-lists">
          {day.cut && (
            <p class="muted">
              Only the newest {DAY_ROWS} of a list are shown. The totals above count everything.
            </p>
          )}
          <DayList
            title="Purchase bills"
            rows={day.bills}
            none="No purchase bills"
            noName="No supplier"
            tone="danger"
            href={(e) =>
              e.kind === 'return'
                ? appRoute.returns
                : `${appRoute.purchases}?bill=${encodeURIComponent(e.id)}`
            }
          />
          <DayList
            title="Sale invoices"
            rows={day.sales}
            none="No sales"
            noName="Walk-in"
            tone="success"
            href={(e) =>
              e.kind === 'return'
                ? appRoute.returns
                : `${appRoute.salesHistory}?sale=${encodeURIComponent(e.id)}`
            }
          />
          <DayList
            title="Payments out (to suppliers)"
            rows={day.paid}
            none="No payments to suppliers"
            noName="Archived supplier"
            tone="danger"
            href={() => appRoute.suppliers}
          />
          <DayList
            title="Payments in (from customers)"
            rows={day.received}
            none="No payments received"
            noName="Walk-in"
            tone="success"
            href={() => appRoute.customers}
          />
          <DayList
            title="Expenses"
            rows={day.expenses}
            none="No expenses"
            noName="Expense"
            tone="warning"
            href={() => appRoute.expenses}
          />
        </div>
      )}
      <a class="kit-btn wide" href={appRoute.expenses}>
        + Add Expense
      </a>
      {rows && (
        <a
          class="kit-btn wide"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="day-summary-share"
          href={`https://wa.me/?text=${encodeURIComponent(
            daySummaryText(
              'Day Book',
              new Date(date + 'T00:00').toLocaleDateString('en-IN', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              }),
              {
                sold: v('sales_paise'),
                purchased: v('purchases_paise'),
                received: v('receipts_paise'),
                paidOut: v('payments_paise'),
                expenses: v('expenses_paise'),
                netCash: v('net_cashflow_paise'),
              },
            ),
          )}`}
        >
          Share summary on WhatsApp
        </a>
      )}
      <a class="kit-btn wide" href={appRoute.reports}>
        Full reports
      </a>
    </main>
  );
}

type Period = 'this_month' | 'last_month' | 'this_year' | 'all';
function range(today: string, p: Period): [string, string] {
  const [y, m] = today.split('-').map(Number);
  const pad = (n: number) => String(n).padStart(2, '0');
  if (p === 'this_month') return [`${y}-${pad(m)}-01`, today];
  if (p === 'last_month') {
    const ly = m === 1 ? y - 1 : y;
    const lm = m === 1 ? 12 : m - 1;
    const last = new Date(ly, lm, 0).getDate();
    return [`${ly}-${pad(lm)}-01`, `${ly}-${pad(lm)}-${pad(last)}`];
  }
  if (p === 'this_year') return [`${y}-01-01`, today];
  return ['2000-01-01', today];
}

export function ProfitScreen() {
  const [shop, setShop] = useState('');
  const [today, setToday] = useState('');
  const [period, setPeriod] = useState<Period>('this_month');
  const [report, setReport] = useState<ProfitReport | null>(null);
  const [byCategory, setByCategory] = useState<[string, string][] | null>(null);
  const noShop = useLoad(async () => {
    const s = await getDefaultShopId();
    const d = await getShopBusinessDate(s);
    setShop(s);
    setToday(d);
  }, []);
  // Emptied once per question, not on each retry: a part that was read stays while the other is asked again.
  useEffect(() => {
    setReport(null);
    setByCategory(null);
  }, [shop, today, period]);
  const noDay = useLoad(
    async (live) => {
      if (!shop || !today) return;
      const [from, to] = range(today, period);
      await Promise.all([
        getProfitReport(shop, from, to).then((r) => live() && setReport(r)),
        getExpensesByCategory(shop, from, to).then((r) => live() && setByCategory(r)),
      ]);
    },
    [shop, today, period],
  );
  const s = report?.summary;
  const m = (x: string | number | undefined | null) =>
    x === undefined || x === null ? '…' : rupees(String(x));
  // The tile and the breakdown under it are the same rows, so they always agree.
  const expenses = byCategory && byCategory.reduce((n, [, paise]) => n + Number(paise), 0);
  const net = s && expenses !== null ? Number(s.profitAfterLossPaise) - expenses : null;
  // Of the sales whose cost is known, as the server's own margin: the others are left out of the profit too.
  const costed = Number(s?.costedRevenuePaise ?? 0);
  return (
    <main class="page daybook-page">
      <PageHead title="Profit Report">
        <select
          aria-label="Period"
          data-no-search
          value={period}
          onChange={(e) => setPeriod(e.currentTarget.value as Period)}
        >
          <option value="this_month">This Month</option>
          <option value="last_month">Last Month</option>
          <option value="this_year">This Year</option>
          <option value="all">All Time</option>
        </select>
      </PageHead>
      {(noShop || noDay) && <p role="alert">{noShop || noDay}</p>}
      <div class="db-grid">
        <StatTile label="Revenue" value={m(s?.netRevenuePaise)} tone="brand" />
        <StatTile label="COGS (FIFO)" value={m(s?.costOfGoodsPaise)} tone="danger" />
        <StatTile label="Gross Profit" value={m(s?.grossProfitPaise)} tone="success" />
        <StatTile label="Expenses" value={m(expenses)} />
        {s && (s.stockLossPaise !== '0' || Number(s.stockLossUnknownQty) !== 0) && (
          <StatTile label="Stock loss" value={m(s.stockLossPaise)} tone="danger" />
        )}
      </div>
      <div class="kit-stat db-net">
        <div class="kit-stat-label">Net Profit</div>
        <div class={`db-net-value num${net !== null && net < 0 ? ' danger' : ''}`}>{m(net)}</div>
        {net !== null && costed > 0 && (
          <small class="muted">
            Net margin: {((net / costed) * 100).toFixed(1).replace('-', '−')}%
            {s!.unknownCostItemCount > 0 && ' of the sales whose cost is known'}
          </small>
        )}
        {s && s.unknownCostItemCount > 0 && (
          <small class="muted">
            {s.unknownCostItemCount} item(s) sold without a purchase cost are left out of profit.
          </small>
        )}
      </div>
      {byCategory && (
        <section class="flat db-rows" aria-label="Expenses breakdown">
          <h2 class="kit-section">Expenses breakdown</h2>
          {byCategory.length === 0 && <p class="muted">No expenses</p>}
          {byCategory.map(([category, paise]) => (
            <p key={category}>
              <span>{category}</span>
              <strong class="num db-warning">{rupees(paise)}</strong>
            </p>
          ))}
        </section>
      )}
      {report && (
        <section class="flat db-rows" aria-label="Top selling items">
          <h2 class="kit-section">Top selling items</h2>
          {report.items.length === 0 && <p class="muted">No sales</p>}
          {report.items.slice(0, 10).map((i) => (
            <p key={i.itemId}>
              <span>{i.name}</span>
              <strong class="num db-brand">{rupees(i.netRevenuePaise)}</strong>
            </p>
          ))}
        </section>
      )}
      <a class="kit-btn wide" href={appRoute.reports + '?tab=profit'}>
        Item-wise profit
      </a>
    </main>
  );
}
