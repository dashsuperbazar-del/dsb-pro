import { useEffect, useState } from 'preact/hooks';
import {
  getAgingReportV2,
  getDayBook,
  getDefaultShopId,
  getPurchaseRegister,
  getShopBusinessDate,
  getSupplierOutstanding,
  getSupplierPaymentsDue,
  listResetPoints,
  listParties,
  listPurchaseHistory,
  listPurchaseSettlements,
  type PurchaseRecord,
  type PurchaseSettlement,
  type SupplierOutstandingRow,
  type SupplierPaymentDue,
} from '@dsb-pro/adapters';
import { dayText } from '../lib/dayText';
import { billMark, topParties } from '../lib/docStatus';
import { appRoute } from '../lib/paths';
import { rupees } from '../lib/money';
import { unpaidDays } from '../lib/partyNames';
import { HomeSearch } from './HomeSearch';
import { DocCard, SectionTitle, StatGrid, StatTile } from './Kit';

/** Old-DSB home (L2): six tiles, recent bills, top outstanding. Display only; every figure comes from the
 * same server reports the other screens use. Each block fails on its own and simply stays hidden. */
type Data = {
  outstanding: bigint | null;
  parties: number | null;
  monthBills: number | null;
  todayBills: number | null;
  todaySales: number | null;
  monthSales: number | null;
  recent: PurchaseRecord[];
  paid: Map<string, PurchaseSettlement>;
  byParty: [string, number][];
  due: SupplierPaymentDue[];
  names: Map<string, string>;
  top: SupplierOutstandingRow[];
  age: Map<string, number>;
  today: string;
};
const EMPTY: Data = {
  outstanding: null,
  parties: null,
  monthBills: null,
  todayBills: null,
  todaySales: null,
  monthSales: null,
  recent: [],
  paid: new Map(),
  byParty: [],
  due: [],
  names: new Map(),
  top: [],
  age: new Map(),
  today: '',
};

const lateText = (days: number) =>
  days === 0 ? 'due today' : `${days} day${days === 1 ? '' : 's'} late`;

export function HomeOverview(props: {
  rev: number;
  /** Results are showing: the rest of Home steps aside. */
  onSearch: (active: boolean) => void;
}) {
  const { rev } = props;
  const [searching, setSearching] = useState(false);
  const [d, setD] = useState<Data>(EMPTY);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [dueOpen, setDueOpen] = useState(false);
  // Owner only (the server refuses others): old data that can still be recovered after a reset.
  const [recover, setRecover] = useState<number | null>(null);
  useEffect(() => {
    listResetPoints()
      .then((p) => setRecover(p.length ? Math.max(...p.map((x) => x.daysLeft)) : null))
      .catch(() => setRecover(null));
  }, [rev]);
  useEffect(() => {
    let live = true;
    const put = (p: Partial<Data>) => live && setD((v) => ({ ...v, ...p }));
    void (async () => {
      const shop = await getDefaultShopId();
      const today = await getShopBusinessDate(shop);
      put({ today });
      const monthStart = today.slice(0, 8) + '01';
      await Promise.allSettled([
        getSupplierOutstanding(shop).then((rows) => {
          const owed = rows.filter((r) => BigInt(r.netLedgerBalance) > 0n);
          put({
            outstanding: owed.reduce((a, r) => a + BigInt(r.netLedgerBalance), 0n),
            top: owed
              .sort((a, b) => (BigInt(b.netLedgerBalance) > BigInt(a.netLedgerBalance) ? 1 : -1))
              .slice(0, 8),
          });
        }),
        listParties().then((p) =>
          put({ parties: p.length, names: new Map(p.map((x) => [x.id, x.name])) }),
        ),
        getDayBook(shop, monthStart, today).then((rows) => {
          const t = rows.find((r) => r.business_date === today);
          put({
            monthBills: rows.reduce((a, r) => a + Number(r.purchases_paise), 0),
            monthSales: rows.reduce((a, r) => a + Number(r.sales_paise), 0),
            todayBills: Number(t?.purchases_paise ?? 0),
            todaySales: Number(t?.sales_paise ?? 0),
          });
        }),
        listPurchaseHistory(shop, 0).then(async (b) => {
          const recent = b.slice(0, 5);
          put({ recent });
          put({ paid: await listPurchaseSettlements(shop, recent) });
        }),
        getPurchaseRegister(shop, monthStart, today).then((r) =>
          put({ byParty: topParties(r, 5) }),
        ),
        getSupplierPaymentsDue(shop, today).then((due) => put({ due })),
        getAgingReportV2('supplier', shop, today).then((r) => {
          const age = new Map<string, number>();
          for (const a of r.accounts) {
            const x = unpaidDays(a.details ?? [])?.oldest ?? null;
            if (x !== null) age.set(a.accountId, x);
          }
          put({ age });
        }),
      ]);
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [rev]);

  const money = (v: number | bigint | null) => (v === null ? '…' : rupees(v.toString()));
  return (
    <section class="home-overview" aria-label="Shop overview">
      <HomeSearch
        onActive={(on) => {
          setSearching(on);
          props.onSearch(on);
        }}
      />
      <div class="home-body" hidden={searching}>
        {/* Below the search box: it arrives late, and above it the box moved away under the finger (owner, 22 Dec). */}
        {recover !== null && (
          <a class="home-recover" href={appRoute.settings} data-testid="home-recover">
            ↺ Recover old data ({recover} day{recover === 1 ? '' : 's'} left) ›
          </a>
        )}
        <StatGrid>
          <StatTile
            label="Total outstanding"
            value={money(d.outstanding)}
            tone="danger"
            testId="tile-outstanding"
          />
          <StatTile label="This month bills" value={money(d.monthBills)} tone="brand" />
          <StatTile label="Total parties" value={d.parties ?? '…'} />
          <StatTile label="Bills today" value={money(d.todayBills)} />
          <StatTile label="Sales today" value={money(d.todaySales)} tone="success" />
          <StatTile label="This month sales" value={money(d.monthSales)} tone="success" />
        </StatGrid>
        <div class="home-actions">
          <a class="kit-btn primary" href={appRoute.purchases + '?new=1'}>
            📦 New Bill
          </a>
          <a class="kit-btn" href={appRoute.pos}>
            ⚡ Walk-in
          </a>
          <button
            type="button"
            class="kit-btn"
            aria-expanded={toolsOpen}
            onClick={() => setToolsOpen((o) => !o)}
          >
            🛠 Tools ▾
          </button>
        </div>
        {toolsOpen && (
          <nav class="home-tools" aria-label="Tools">
            <a class="kit-btn small primary" href={appRoute.inventory}>
              📦 Stock
            </a>
            <a class="kit-btn small" href={appRoute.quickBill}>
              ⚡ Quick Bill
            </a>
            <a class="kit-btn small" href={appRoute.calculator}>
              🧮 Calculator
            </a>
            <a class="kit-btn small" href={appRoute.priceDesk}>
              🏷 Items Price Desk
            </a>
            <a class="kit-btn small" href={appRoute.search}>
              🔍 Search
            </a>
            <a class="kit-btn small" href={appRoute.onlineShop}>
              🛒 Shop Listing
            </a>
            <a class="kit-btn small" href={appRoute.expenses}>
              💸 Add Expense
            </a>
            <a class="kit-btn small" href={appRoute.purchases + '?new=1'}>
              🧾 Batch Bills
            </a>
            <a class="kit-btn small" href={appRoute.returns}>
              ↩ Returns
            </a>
            <a class="kit-btn small" href={appRoute.stockAdjust}>
              ⚖ Stock Count
            </a>
            <a class="kit-btn small" href={appRoute.reports}>
              📊 Reports
            </a>
            <a class="kit-btn small" href={appRoute.sync}>
              🔄 Sync
            </a>
            <a class="kit-btn small" href={appRoute.settings}>
              ⚙ Settings
            </a>
            <a class="kit-btn small" href={appRoute.more}>
              ☰ All tools
            </a>
          </nav>
        )}
        {d.due.length > 0 && (
          <div class="home-due">
            <button type="button" aria-expanded={dueOpen} onClick={() => setDueOpen((o) => !o)}>
              <span>🔔 Payment due ({d.due.length})</span>
              <span>{dueOpen ? '▲ Hide' : '▼ Show'}</span>
            </button>
            {dueOpen && (
              <ul>
                {d.due.map((r) => (
                  <li key={r.scheduleId}>
                    <a href={`${appRoute.suppliers}?supplier=${r.partyId}&view=payment`}>
                      {r.partyName} · {lateText(r.daysOverdue)}
                    </a>
                    <strong class="num">
                      {r.remainingPaise === null ? 'No amount set' : rupees(r.remainingPaise)}
                    </strong>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <a class="kit-btn wide" href={appRoute.daybook}>
          📒 Day Book — Today's Summary
        </a>
        <a class="kit-btn wide" href={appRoute.profit}>
          📈 Profit Report
        </a>
        {d.recent.length > 0 && (
          <>
            <SectionTitle>Recent bills</SectionTitle>
            {d.recent.map((b) => {
              const mark = billMark(b.status, b.total_paise, d.paid.get(b.id));
              return (
                <DocCard
                  key={b.id}
                  party={(b.party_id && d.names.get(b.party_id)) || 'No supplier'}
                  docNo={b.bill_code || b.bill_no || 'Bill'}
                  date={dayText(b.business_date)}
                  amount={rupees(b.total_paise)}
                  status={mark.status}
                  paid={mark.paid}
                  extra={mark.duePaise && `${rupees(mark.duePaise)} due`}
                  onOpen={() => (window.location.href = `${appRoute.purchases}?bill=${b.id}`)}
                />
              );
            })}
          </>
        )}
        {d.top.length > 0 && (
          <>
            <SectionTitle>Top outstanding</SectionTitle>
            <ul class="home-owed">
              {d.top.map((r) => {
                const age = d.age.get(r.partyId);
                return (
                  <li key={r.partyId}>
                    <span class="home-owed-avatar" aria-hidden="true">
                      {r.partyName.slice(0, 1).toUpperCase()}
                    </span>
                    <span class="home-owed-name">
                      <strong>{r.partyName}</strong>
                      {age !== undefined && age > 0 && (
                        <span
                          class={`kit-badge ${age > 120 ? 'credit' : age > 60 ? 'partial' : 'void'}`}
                        >
                          {age}d unpaid
                        </span>
                      )}
                    </span>
                    <span class="home-owed-side">
                      <strong class="num money-negative">{rupees(r.netLedgerBalance)}</strong>
                      <a
                        class="kit-btn small primary"
                        href={`${appRoute.suppliers}?supplier=${r.partyId}&view=payment`}
                      >
                        Pay
                      </a>
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {d.byParty.length > 0 && (
          <>
            {/* Bills only: goods sent back are on the party's own page. */}
            <SectionTitle>Bills this month by party</SectionTitle>
            <ul class="home-month" data-testid="month-by-party">
              {d.byParty.map(([name, paise]) => (
                <li key={name}>
                  <span>{name}</span>
                  <strong class="num">{rupees(paise)}</strong>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
