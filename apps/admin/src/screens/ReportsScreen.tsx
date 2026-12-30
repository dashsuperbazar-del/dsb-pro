import { errorString, errorSays } from '../lib/friendlyError';
import { ReorderPanel } from '../components/ReorderPanel';
import { Gstr1Panel } from '../components/Gstr1Panel';
import { formatQuantity } from '@dsb-pro/core';
import { useState } from 'preact/hooks';
import { useLoad } from '../lib/useLoad';
import {
  checkInvariants,
  exportTenant,
  getDayBook,
  getDefaultShopId,
  getCurrentMembership,
  getGstSummary,
  getShopBusinessDate,
  getPartyLedger,
  getStockValuation,
  listParties,
  getLowStockReport,
  getItemSalesReport,
  getPurchaseRegister,
  getAgingReportV2,
  labelPartyLedger,
  labelPurchaseRegister,
  labelSupplierAging,
  getProfitReport,
  type ProfitReport,
  type DayBookRow,
  type GstRow,
  type Party,
  type PartyLedgerRow,
  type StockValueRow,
  type LowStockRow,
  type ItemSalesRow,
  type PurchaseRegisterRow,
  type AgingReportV2,
} from '@dsb-pro/adapters';
import { ScrollTable } from '../components/ScrollTable';
import { TaskTabs } from '../components/TaskTabs';
import { ProfitReportView } from '../components/ProfitReportView';
import { appRoute } from '../lib/paths';
import { rupees } from '../lib/money';
import { exportOfflineBillingSnapshot } from '../lib/offlineSync';
import { buildBusinessExportArchive } from '@dsb-pro/core';
import { PageHead } from '../components/Kit';

const rupee = (p: number) => rupees(p);
const tone = (p: number) => (p < 0 ? 'money-negative' : '');
function download(name: string, content: string | Uint8Array, type: string) {
  const part: BlobPart =
    typeof content === 'string' ? content : (content.slice().buffer as ArrayBuffer);
  const blob = new Blob([part], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function ReportsScreen() {
  const [view, setView] = useState<
    'money' | 'sales' | 'profit' | 'purchases' | 'stock' | 'outstanding' | 'recovery'
  >(() =>
    new URLSearchParams(window.location.search).get('tab') === 'profit' ? 'profit' : 'money',
  );
  const [profit, setProfit] = useState<ProfitReport | null>(null);
  const [profitBusy, setProfitBusy] = useState(false);
  const [shop, setShop] = useState('');
  const [businessDate, setBusinessDate] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [day, setDay] = useState<DayBookRow[]>([]);
  const [stock, setStock] = useState<StockValueRow[]>([]);
  const [gst, setGst] = useState<GstRow[]>([]);
  const [lowStock, setLowStock] = useState<LowStockRow[]>([]);
  const [itemSales, setItemSales] = useState<ItemSalesRow[]>([]);
  // billextras (0064): the register also returns round_off_paise (0 before the upgrade is applied).
  const [purchaseRegister, setPurchaseRegister] = useState<
    (PurchaseRegisterRow & { round_off_paise?: number })[]
  >([]);
  const [customerAging, setCustomerAging] = useState<AgingReportV2 | null>(null);
  const [supplierAging, setSupplierAging] = useState<AgingReportV2 | null>(null);
  const [parties, setParties] = useState<Party[]>([]);
  const [partyId, setPartyId] = useState('');
  const [partyLedger, setPartyLedger] = useState<PartyLedgerRow[]>([]);
  const [msg, setMsg] = useState('');
  const [canCount, setCanCount] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  const lost = useLoad(async () => {
    const s = await getDefaultShopId();
    setShop(s);
    const m = await getCurrentMembership();
    setCanCount(m?.role === 'owner' || m?.role === 'manager');
    setIsOwner(m?.role === 'owner');
    const [ps, d] = await Promise.all([listParties(), getShopBusinessDate(s)]);
    setParties(ps);
    setBusinessDate(d);
    setFrom((picked) => picked || d.slice(0, 8) + '01');
    setTo((picked) => picked || d);
  }, []);
  async function load() {
    if (!shop) return;
    setMsg('Loading…');
    try {
      const [d, s, g, i, ls, is, pr, ca, sa] = await Promise.all([
        getDayBook(shop, from, to),
        getStockValuation(shop),
        getGstSummary(shop, from, to),
        checkInvariants(),
        getLowStockReport(shop),
        getItemSalesReport(shop, from, to),
        getPurchaseRegister(shop, from, to),
        getAgingReportV2('customer', shop, to),
        getAgingReportV2('supplier', shop, to),
      ]);
      // Bill codes in place of raw ids (display only; never throws, unlabelled on any failure).
      const [prLabelled, saLabelled] = await Promise.all([
        labelPurchaseRegister(pr),
        labelSupplierAging(sa),
      ]);
      setDay(d);
      setStock(s);
      setGst(g);
      setLowStock(ls);
      setItemSales(is);
      setPurchaseRegister(prLabelled);
      setCustomerAging(ca);
      setSupplierAging(saLabelled);
      if (partyId) setPartyLedger(await labelPartyLedger(await getPartyLedger(partyId, from, to)));
      setMsg(i.ok ? 'Invariant check: PASS' : 'Invariant check: FAIL — stop and investigate');
    } catch (e) {
      setMsg(errorString(e));
    }
  }

  // Profit is heavier than the other reports (it walks the whole purchase and sales history for FIFO), so it
  // loads only from its own tab, and a failure there never blanks the other reports.
  async function loadProfit() {
    if (!shop || profitBusy) return;
    setProfitBusy(true);
    setMsg('Loading profit…');
    try {
      setProfit(await getProfitReport(shop, from, to));
      setMsg('');
    } catch (e) {
      setProfit(null);
      setMsg(errorSays(e));
    } finally {
      setProfitBusy(false);
    }
  }

  async function saveBackup() {
    if (!shop || !businessDate) return;
    try {
      const data = await exportTenant(shop);
      const archive = buildBusinessExportArchive(data);
      download('dsb-pro-full-device-backup-' + businessDate + '.zip', archive, 'application/zip');
      setMsg(
        'Full device backup saved as one ZIP: portable JSON, every exported table as CSV, and one PDF per invoice. Keep an encrypted copy off-device too.',
      );
    } catch (e) {
      setMsg(errorString(e));
    }
  }
  async function saveOfflineSnapshot() {
    try {
      const data = await exportOfflineBillingSnapshot();
      download(
        'dsb-pro-offline-billing-' + (businessDate || 'snapshot') + '.json',
        JSON.stringify(data, null, 2),
        'application/json',
      );
      setMsg(
        'Offline billing-continuity snapshot saved. It includes the local catalog, stock, queued sales and conflicts—not full accounting history.',
      );
    } catch (e) {
      setMsg(errorString(e));
    }
  }

  return (
    <main class="wide">
      <PageHead title="Reports & recovery" />
      <p class="muted">Choose a category and date range, then Refresh to load server figures.</p>
      <TaskTabs
        label="Report categories"
        value={view}
        onChange={setView}
        options={[
          { value: 'money', label: 'Money' },
          { value: 'sales', label: 'Sales' },
          { value: 'profit', label: 'Profit' },
          { value: 'purchases', label: 'Purchases' },
          { value: 'stock', label: 'Stock' },
          { value: 'outstanding', label: 'Outstanding' },
          { value: 'recovery', label: 'Recovery' },
        ]}
      />
      <div class="filter-bar">
        <label>
          From
          <input
            type="date"
            value={from}
            onInput={(e) => setFrom((e.target as HTMLInputElement).value)}
          />
        </label>
        <label>
          To
          <input
            type="date"
            value={to}
            onInput={(e) => setTo((e.target as HTMLInputElement).value)}
          />
        </label>
        <button
          class="primary"
          disabled={!shop || !from || !to || profitBusy}
          onClick={() => (view === 'profit' ? void loadProfit() : void load())}
        >
          Refresh
        </button>
        <button hidden={view !== 'recovery'} onClick={() => void saveBackup()}>
          Save full device backup ZIP
        </button>
        <button hidden={view !== 'recovery'} onClick={() => void saveOfflineSnapshot()}>
          Save offline billing snapshot
        </button>
      </div>
      {lost && (
        <p role="alert" class="alert">
          {lost}
        </p>
      )}
      {msg && (
        <p role="status" class={msg.includes('FAIL') ? 'alert' : ''}>
          {msg}
        </p>
      )}
      <section class="card" hidden={view !== 'money'}>
        <h2>Daily entry</h2>
        <p>
          Expenses and stock adjustments have their own screens:{' '}
          <a href={appRoute.expenses}>Expenses</a>
          {canCount && (
            <>
              {' '}
              · <a href={appRoute.stockAdjust}>Stock adjust</a>
            </>
          )}
        </p>
      </section>
      <section class="card" hidden={view !== 'recovery'}>
        <h2>Opening balances</h2>
        <p>
          <a href={appRoute.openings}>Opening balances</a> — owner only: what each customer and
          supplier stood at on your cutover date.
        </p>
      </section>
      <section class="card" hidden={view !== 'outstanding'}>
        <h2>Party ledger</h2>
        <div class="row">
          <select
            value={partyId}
            onInput={(e) => setPartyId((e.target as HTMLSelectElement).value)}
          >
            <option value="">Choose supplier…</option>
            {parties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button onClick={() => void load()}>Load ledger</button>
        </div>
        <ScrollTable>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Document</th>
                <th class="num">Debit</th>
                <th class="num">Credit</th>
                <th class="num">Balance</th>
              </tr>
            </thead>
            <tbody>
              {partyLedger.map((r) => (
                <tr>
                  <td class="date">{r.business_date}</td>
                  <td>{r.entry_type}</td>
                  <td>{r.document}</td>
                  <td class="num">{rupee(r.debit_paise)}</td>
                  <td class="num">{rupee(r.credit_paise)}</td>
                  <td class={`num ${tone(r.running_balance_paise)}`}>
                    {rupee(r.running_balance_paise)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      </section>
      <section class="card" hidden={view !== 'money'}>
        <h2>Day book</h2>
        {day.length > 0 && (
          <div class="kpi-grid" role="group" aria-label="Day book totals for the range">
            {(
              [
                ['Sales', 'sales_paise'],
                ['Purchases', 'purchases_paise'],
                ['Receipts', 'receipts_paise'],
                ['Payments', 'payments_paise'],
                ['Expenses', 'expenses_paise'],
                ['Net money flow', 'net_cashflow_paise'],
              ] as const
            ).map(([label, key]) => (
              <div class="kpi" key={key}>
                <span class="kpi-label">{label}</span>
                <strong
                  class={`kpi-value money ${tone(day.reduce((n, r) => n + Number(r[key]), 0))}`}
                >
                  {rupee(day.reduce((n, r) => n + Number(r[key]), 0))}
                </strong>
              </div>
            ))}
          </div>
        )}
        <ScrollTable>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th class="num">Sales</th>
                <th class="num">Purchases</th>
                <th class="num">Receipts</th>
                <th class="num">Payments</th>
                <th class="num">Expenses</th>
                <th class="num">Net money flow</th>
              </tr>
            </thead>
            <tbody>
              {day.map((r) => (
                <tr>
                  <td class="date">{r.business_date}</td>
                  <td class="num">{rupee(r.sales_paise)}</td>
                  <td class="num">{rupee(r.purchases_paise)}</td>
                  <td class="num">{rupee(r.receipts_paise)}</td>
                  <td class="num">{rupee(r.payments_paise)}</td>
                  <td class="num">{rupee(r.expenses_paise)}</td>
                  <td class={`num ${tone(r.net_cashflow_paise)}`}>{rupee(r.net_cashflow_paise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      </section>
      <section class="card" hidden={view !== 'stock'}>
        <h2>Stock valuation</h2>
        <ScrollTable>
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th class="num">Qty base</th>
                <th class="num">Last cost</th>
                <th class="num">Value</th>
              </tr>
            </thead>
            <tbody>
              {stock.map((r) => (
                <tr>
                  <td>{r.item_name}</td>
                  <td class="num">{formatQuantity(r.qty_base)}</td>
                  <td class="num">{rupee(r.cost_paise)}</td>
                  <td class="num">{rupee(r.value_paise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      </section>
      <section class="card" hidden={view !== 'sales'}>
        <h2>GST summary</h2>
        <p class="hint">
          Derived from immutable tax-rate snapshots. This is a bookkeeping summary, not filing
          advice.
        </p>
        <ScrollTable>
          <table>
            <thead>
              <tr>
                <th>Rate</th>
                <th class="num">Taxable sales</th>
                <th class="num">Gross sales</th>
                <th class="num">Taxable purchases</th>
                <th class="num">Gross purchases</th>
              </tr>
            </thead>
            <tbody>
              {gst.map((r) => (
                <tr>
                  <td>{(r.tax_rate_bp / 100).toFixed(2)}%</td>
                  <td class="num">{rupee(r.taxable_sales_paise)}</td>
                  <td class="num">{rupee(r.gross_sales_paise)}</td>
                  <td class="num">{rupee(r.taxable_purchases_paise)}</td>
                  <td class="num">{rupee(r.gross_purchases_paise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      </section>
      {view === 'sales' && shop && businessDate && (
        <Gstr1Panel shop={shop} businessDate={businessDate} isOwner={isOwner} />
      )}
      {view === 'stock' && shop && businessDate && (
        <ReorderPanel shop={shop} businessDate={businessDate} />
      )}
      <section class="card" hidden={view !== 'stock'}>
        <h2>Low stock / reorder</h2>
        <p class="hint">
          Items at or below their configured minimum stock, right now — not limited to the date
          range above.
        </p>
        {!lowStock.length ? (
          <p class="muted">Nothing is at or below its minimum stock.</p>
        ) : (
          <ScrollTable>
            <table>
              <thead>
                <tr>
                  <th>Item</th>
                  <th class="num">On hand</th>
                  <th class="num">Min stock</th>
                  <th class="num">Shortfall</th>
                </tr>
              </thead>
              <tbody>
                {lowStock.map((r) => (
                  <tr>
                    <td>{r.item_name}</td>
                    <td class="num">
                      {formatQuantity(r.on_hand)} {r.unit_name}
                    </td>
                    <td class="num">
                      {formatQuantity(r.min_stock)} {r.unit_name}
                    </td>
                    <td class="num">
                      {formatQuantity(r.shortfall)} {r.unit_name}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollTable>
        )}
      </section>
      <section class="card" hidden={view !== 'sales'}>
        <h2>Item-wise sales</h2>
        <ScrollTable>
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th class="num">Sold</th>
                <th class="num">Returned</th>
                <th class="num">Net qty</th>
                <th class="num">Gross sales</th>
                <th class="num">Net sales</th>
              </tr>
            </thead>
            <tbody>
              {itemSales.map((r) => (
                <tr>
                  <td>{r.item_name}</td>
                  <td class="num">{formatQuantity(r.qty_sold)}</td>
                  <td class="num">{formatQuantity(r.qty_returned)}</td>
                  <td class="num">{formatQuantity(r.net_qty)}</td>
                  <td class="num">{rupee(r.gross_sales_paise)}</td>
                  <td class="num">{rupee(r.net_sales_paise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      </section>
      <section class="card" hidden={view !== 'profit'}>
        <h2>Profit</h2>
        {profit ? (
          <ProfitReportView report={profit} />
        ) : (
          <p class="muted">Choose the dates above, then press Refresh to calculate profit.</p>
        )}
      </section>
      <section class="card" hidden={view !== 'purchases'}>
        <h2>Purchase register</h2>
        <ScrollTable>
          <table>
            <thead>
              <tr>
                <th>Bill</th>
                <th>Date</th>
                <th>Supplier</th>
                <th class="num">Subtotal</th>
                <th class="num">Discount</th>
                <th class="num">Extra</th>
                <th class="num">Round off</th>
                <th class="num">Total</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {purchaseRegister.map((r) => (
                <tr>
                  <td>{r.doc_no}</td>
                  <td class="date">{r.business_date}</td>
                  <td>{r.party_name ?? '—'}</td>
                  <td class="num">{rupee(r.subtotal_paise)}</td>
                  <td class="num">{rupee(r.discount_paise)}</td>
                  <td class="num">{rupee(r.extra_charges_paise)}</td>
                  <td class="num">{rupee(r.round_off_paise ?? 0)}</td>
                  <td class="num">{rupee(r.total_paise)}</td>
                  <td>{r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollTable>
      </section>
      <AgingSection
        hidden={view !== 'outstanding'}
        title="Customer outstanding (as of the To date)"
        report={customerAging}
        outLabel="Refunds not linked"
        inLabel="Advances received"
      />
      <AgingSection
        hidden={view !== 'outstanding'}
        title="Supplier outstanding (as of the To date)"
        report={supplierAging}
        outLabel="Advances paid"
        inLabel="Received from supplier"
      />
    </main>
  );
}

function AgingSection(props: {
  hidden: boolean;
  title: string;
  report: AgingReportV2 | null;
  outLabel: string;
  inLabel: string;
}) {
  const r = props.report;
  return (
    <section class="card" hidden={props.hidden}>
      <h2>{props.title}</h2>
      {r && (
        <p class="muted">
          As of {r.asOf}; {r.signConvention}. Ages count days since the bill date ("0 days" = billed
          that day). Voided entries are removed from every date. Advances and credits are shown
          separately and are not inside the age columns: Net balance = Open bills − Bill credits −{' '}
          {r.kind === 'customer'
            ? 'Advances received + Refunds not linked'
            : 'Advances paid + Received from supplier'}
          .
        </p>
      )}
      {!r || !r.accounts.length ? (
        <p class="muted">No balances.</p>
      ) : (
        <ScrollTable>
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th class="num">0 days</th>
                <th class="num">1–30</th>
                <th class="num">31–60</th>
                <th class="num">61–90</th>
                <th class="num">Over 90</th>
                <th class="num">Open bills</th>
                <th class="num">Bill credits</th>
                <th class="num">{props.outLabel}</th>
                <th class="num">{props.inLabel}</th>
                <th class="num">Net balance</th>
              </tr>
            </thead>
            <tbody>
              {r.accounts.map((a) => (
                <tr key={a.accountId}>
                  <td>
                    {a.name}
                    {a.legacyInferredAllocation ? ' ⚠ old allocation dates estimated' : ''}
                  </td>
                  <td class="num">{rupees(a.days0Paise)}</td>
                  <td class="num">{rupees(a.days1to30Paise)}</td>
                  <td class="num">{rupees(a.days31to60Paise)}</td>
                  <td class="num">{rupees(a.days61to90Paise)}</td>
                  <td class="num">{rupees(a.daysOver90Paise)}</td>
                  <td class="num">{rupees(a.grossOpenPaise)}</td>
                  <td class="num">{rupees(a.documentCreditsPaise)}</td>
                  <td class="num">{rupees(a.unassignedOutPaise)}</td>
                  <td class="num">{rupees(a.unassignedInPaise)}</td>
                  <td class="num">{rupees(a.netLedgerBalancePaise)}</td>
                </tr>
              ))}
              <tr>
                <td>
                  <strong>Total</strong>
                </td>
                <td colSpan={5}></td>
                <td class="num">{rupees(r.totals.grossOpenPaise)}</td>
                <td class="num">{rupees(r.totals.documentCreditsPaise)}</td>
                <td class="num">{rupees(r.totals.unassignedOutPaise)}</td>
                <td class="num">{rupees(r.totals.unassignedInPaise)}</td>
                <td class="num">{rupees(r.totals.netLedgerBalancePaise)}</td>
              </tr>
            </tbody>
          </table>
        </ScrollTable>
      )}
    </section>
  );
}
