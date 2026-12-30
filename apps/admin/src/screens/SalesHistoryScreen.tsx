import { errorString, errorSays } from '../lib/friendlyError';
import { SalesOverview } from '../components/SalesOverview';
import { formatQuantity } from '@dsb-pro/core';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useLoad } from '../lib/useLoad';
import { hiddenNote, hideVoided, loadShowVoided, saveShowVoided } from '../lib/voidedVisibility';
import { compareLegacyDsbDayToPro, type LegacyDsbDayComparison } from '@dsb-pro/core';
import {
  getDefaultShopId,
  getSaleReceipt,
  getShopBusinessDate,
  getShopDayReconciliation,
  listCustomers,
  listRecentSales,
  listOpenRemarks,
  listSaleDues,
  voidSale,
  type Customer,
  type SaleInvoice,
  type SaleReceipt,
  type ShopDayReconciliation,
} from '@dsb-pro/adapters';
import { getLocale, t } from '../lib/i18n';
import { SaleReceiptPrint } from '../components/SaleReceiptPrint';
import { loadShopProfile, type ProfileLoad } from '../lib/shopProfile';
import { ShareImageButton } from '../components/ShareImageButton';
import { paidInFull, saleInvoiceDoc, saleTotals } from '../lib/shareImage';
import { BackClose, takeParam } from '../lib/backClose';
import { dayText } from '../lib/dayText';
import { saleMark } from '../lib/docStatus';
import { appRoute } from '../lib/paths';
import { DocCard, STATUS_TEXT } from '../components/Kit';
import { RemarkBox } from '../components/RemarkBox';
import { BillCodeChip } from '../components/BillCodeChip';
import { billCodeMatch } from '../lib/billCode';
import { pendingDocIds } from '../lib/remarkQueue';
import { shopContext } from '../lib/shopContext';
import { rupees } from '../lib/money';
import { HomeRow } from '../components/HomeRow';
import { ScrollTable } from '../components/ScrollTable';
import { SnapshotNote } from '../components/SnapshotNote';
import {
  peekSnapshot,
  putSnapshot,
  refused,
  snapshotRefreshFailed,
  snapshotUserId,
} from '../lib/routeSnapshot';
import { SearchBox } from '../components/SearchBox';

const money = (paise: number) => rupees(paise);
// A deduction: "−₹10.00", and plain "₹0.00" when there is none (never "−₹0.00").
const minus = (paise: number) => (paise > 0 ? `−${rupees(paise)}` : rupees(0));

type PrintMode = 'thermal' | 'a4';
type SalesSnap = {
  sales: SaleInvoice[];
  report: Awaited<ReturnType<typeof getShopDayReconciliation>>;
  date: string;
};

// MIG 0102: stock-close summaries have their own CLOSE- number series (read without a new column).
const isStockClose = (docNo: string) => docNo.startsWith('CLOSE-');
export function SalesHistoryScreen() {
  const [sales, setSales] = useState<SaleInvoice[]>([]);
  const [receipt, setReceipt] = useState<SaleReceipt | null>(null);
  const [printMode, setPrintMode] = useState<PrintMode>('a4');
  const [profile, setProfile] = useState<ProfileLoad | null>(null);
  const [shopId, setShopId] = useState('');
  const [reportDate, setReportDate] = useState('');
  const [dayReport, setReport] = useState<ShopDayReconciliation | null>(null);
  // Totals are only ever shown, or compared with old DSB, under their own day.
  const report = dayReport?.businessDate === reportDate ? dayReport : null;
  const [reportBusy, setReportBusy] = useState(false);
  const [legacy, setLegacy] = useState<{
    result: LegacyDsbDayComparison;
    file: string;
    totals: ShopDayReconciliation;
  } | null>(null);
  // A MATCH or MISMATCH stands only beside the very totals it was made against: a void, a refresh or another day ends it.
  const legacyComparison = legacy && legacy.totals === report ? legacy.result : null;
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [, forceLocale] = useState(0);
  const [viewing, setViewing] = useState<SaleReceipt | null>(null);
  // The last invoice tapped is the one that opens, whichever answer comes first.
  const asked = useRef('');
  const [customers, setCustomers] = useState<Customer[]>([]);
  // What is still due on each invoice; one that is missing is not known, and its card then says no word at all.
  const [dues, setDues] = useState<Map<string, string>>(new Map());
  // An older question answered late never replaces a newer answer.
  const dueAsked = useRef({ last: 0, of: new Map<string, number>() });
  const [dueLost, setDueLost] = useState('');
  function readDues(ids: string[]) {
    const n = ++dueAsked.current.last;
    for (const id of ids) dueAsked.current.of.set(id, n);
    const mine = () => ids.filter((id) => dueAsked.current.of.get(id) === n);
    return listSaleDues(ids).then(
      (m) => {
        const now = mine();
        setDues((old) => new Map([...old, ...now.map((id) => [id, m.get(id) ?? '0'] as const)]));
        return m;
      },
      (e: unknown) => {
        // Not known now: an earlier figure would pass for today's.
        const now = mine();
        setDues((old) => new Map([...old].filter(([id]) => !now.includes(id))));
        if (now.includes(asked.current)) setDueLost(asked.current);
        throw e;
      },
    );
  }
  const loadDues = (ids: string[]) => readDues(ids).catch(() => undefined);
  // 0067: invoices with an open remark ("Pending" badge and filter); null = not known.
  const [pending, setPending] = useState<Set<string> | null>(null);
  const [onlyPending, setOnlyPending] = useState(false);
  const [findText, setFindText] = useState('');
  const [showVoided, setShowVoided] = useState(false);
  const voidedTouched = useRef(false);
  const pendingGen = useRef(0);
  const [me, setMe] = useState<{ userId: string; role: string } | null>(null);

  async function loadReport(shop: string, date: string) {
    setReportBusy(true);
    try {
      const totals = await getShopDayReconciliation(shop, date);
      // Not over another day's totals: the day may have moved on while these were read.
      if (!picked.current || picked.current === date) setReport(totals);
    } finally {
      setReportBusy(false);
    }
  }
  const [snapshotAt, setSnapshotAt] = useState<number | null>(null);
  const [snapshotFailed, setSnapshotFailed] = useState(false);
  // The day the user picked, or the one first read; '' until then: the date shown may be a saved copy's older day, and
  // a retry must not read that day as if it were today.
  const picked = useRef('');
  async function refresh(showSaved = false) {
    // Speed: on open, the last list shows at once (display only); voids wait for the fresh list.
    const userId = await snapshotUserId().catch(() => '');
    const snap = showSaved && userId ? peekSnapshot<SalesSnap>('sales-history', userId) : null;
    if (snap) {
      setSales(snap.value.sales);
      setReport(snap.value.report);
      if (!picked.current) setReportDate(snap.value.date);
      setSnapshotAt(snap.at);
    }
    try {
      await refreshFresh(userId);
    } catch (e) {
      if (snap) setSnapshotFailed(true);
      throw e;
    }
  }
  async function refreshFresh(userId: string) {
    const shop = await getDefaultShopId();
    setShopId(shop);
    const known = picked.current;
    const date = known || (await getShopBusinessDate(shop));
    const [recent, day] = await Promise.all([
      listRecentSales(shop, 100),
      getShopDayReconciliation(shop, date),
    ]);
    setSales(recent);
    // The date moves together with its totals: until they come, a saved copy keeps showing its own day.
    if (!picked.current) setReportDate((picked.current = date));
    // A day picked, and its totals refreshed, while this was on its way stay on the screen.
    const other = picked.current !== date;
    setReport((shown) => (other && shown?.businessDate === picked.current ? shown : day));
    setSnapshotAt(null);
    setSnapshotFailed(false);
    if (userId && !known)
      putSnapshot<SalesSnap>('sales-history', userId, shop, { sales: recent, report: day, date });
    void loadDues(recent.map((s) => s.id));
    const token = ++pendingGen.current;
    void listOpenRemarks(shop).then(
      (r) => token === pendingGen.current && setPending(pendingDocIds(r, 'sale')),
      () => token === pendingGen.current && setPending(null),
    );
  }
  const lost = useLoad(
    async (live) => {
      await refresh(snapshotAt === null);
      // Global search opens an invoice directly: /sales-history?sale=<id>.
      if (!live()) return;
      const saleParam = takeParam('sale');
      if (saleParam) void viewSale(saleParam);
    },
    [],
    (e) => {
      if (!refused(e)) return;
      snapshotRefreshFailed('sales-history', e);
      setSales([]);
      setReport(null);
      setSnapshotAt(null);
    },
  );
  useEffect(() => {
    void listCustomers()
      .then(setCustomers)
      .catch(() => undefined);
    void shopContext
      .get()
      .then((c) => {
        setMe({ userId: c.session.user.id, role: c.membership.role });
        // A tick made before this answered stays (it could not be saved without the user id).
        if (!voidedTouched.current) setShowVoided(loadShowVoided('sales', c.session.user.id));
      })
      .catch(() => undefined);
    const h = () => forceLocale((v) => v + 1);
    window.addEventListener('dsb-locale-change', h);
    return () => window.removeEventListener('dsb-locale-change', h);
  }, []);

  async function viewSale(id: string) {
    asked.current = id;
    setBusy(true);
    setError('');
    setDueLost('');
    // Read again each time: a payment may have been taken on another phone since the list was read.
    void loadDues([id]);
    try {
      const receipt = await getSaleReceipt(id);
      if (asked.current === id) setViewing(receipt);
    } catch (e) {
      if (asked.current === id) setError(errorString(e));
    } finally {
      if (asked.current === id) setBusy(false);
    }
  }
  const customerOf = (id: string | null) => (id ? customers.find((c) => c.id === id) : undefined);
  async function openReceipt(sale: SaleInvoice, mode: PrintMode) {
    setBusy(true);
    setError('');
    try {
      setPrintMode(mode);
      const [r, prof] = await Promise.all([getSaleReceipt(sale.id), loadShopProfile(shopId)]);
      setProfile(prof);
      setReceipt(r);
      setTimeout(() => window.print(), 50);
    } catch (e) {
      setError(errorString(e));
    } finally {
      setBusy(false);
    }
  }
  async function doVoid(sale: SaleInvoice) {
    if (snapshotAt !== null)
      return setError('Still loading the latest invoices. Try again in a moment.');
    if (
      !confirm(
        `Void invoice ${sale.doc_no}? This creates reversing stock movements; history is retained.`,
      )
    )
      return;
    setBusy(true);
    setError('');
    try {
      await voidSale(sale.id, crypto.randomUUID());
      setMessage(`Invoice ${sale.doc_no} voided.`);
      setViewing(null);
      if (receipt?.invoice.id === sale.id) setReceipt(null);
      await refresh();
    } catch (e) {
      setError(errorString(e));
    } finally {
      setBusy(false);
    }
  }
  async function refreshReport() {
    if (!shopId || !reportDate) return;
    setError('');
    setLegacy(null);
    try {
      await loadReport(shopId, reportDate);
    } catch (e) {
      setError(errorString(e));
    }
  }
  async function compareLegacyBackup(ev: Event) {
    setError('');
    setLegacy(null);
    if (!report) {
      setError('Refresh the DSB Pro day totals before comparing a legacy backup.');
      return;
    }
    const input = ev.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    input.value = ''; // the same file can be chosen again once the totals have changed
    if (file.size > 5 * 1024 * 1024) {
      setError('Legacy DSB backup is too large for this comparison screen.');
      return;
    }
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      const result = compareLegacyDsbDayToPro(parsed, reportDate, report);
      setLegacy({ result, file: file.name, totals: report });
    } catch (e) {
      setError(errorSays(e));
    }
  }

  const locale = getLocale();
  // Display only: voided invoices are hidden by default, never deleted.
  const { shown: listed, hidden: hiddenVoided } = hideVoided(
    sales
      .filter((s) => !onlyPending || !!pending?.has(s.id))
      .filter(
        (s) =>
          !findText.trim() ||
          s.doc_no.toLowerCase().includes(findText.trim().toLowerCase()) ||
          customerOf(s.customer_id)?.name.toLowerCase().includes(findText.trim().toLowerCase()) ||
          billCodeMatch(s.bill_code, findText) !== null,
      ),
    (s) => s.status === 'VOID',
    showVoided,
  );
  const partyOf = (s: SaleInvoice) =>
    isStockClose(s.doc_no)
      ? 'Stock close'
      : (customerOf(s.customer_id)?.name ?? (s.customer_id ? 'Customer' : 'Walk-in customer'));
  // A walk-in pays in full; a stock-close summary is not a sale to anyone, so it is neither paid nor owed.
  const dueOf = (s: SaleInvoice) => (isStockClose(s.doc_no) ? undefined : dues.get(s.id));
  const markOf = (s: SaleInvoice) => saleMark(s.status, s.total_paise, dueOf(s));
  const viewDue = viewing ? dueOf(viewing.invoice) : undefined;
  const viewMark = viewing ? markOf(viewing.invoice) : {};
  // Where the owner is looking: on the opened invoice (it covers the page), or above the list.
  const problems = [error, lost].map(
    (m) =>
      m && (
        <p role="alert" class="alert no-print">
          {m}
        </p>
      ),
  );
  return (
    <main class="page wide sales-page">
      <h1 class="no-print">{t('salesHistory', locale)}</h1>
      <SalesOverview shopId={shopId} />
      <SnapshotNote at={snapshotAt} failed={snapshotFailed} />
      {!viewing && problems}
      {message && (
        <p role="status" class="success no-print">
          {message}
        </p>
      )}
      {viewing && (
        <section class="card no-print doc-sheet sale-sheet" aria-label="Invoice detail">
          <BackClose onClose={() => setViewing(null)} />
          <header class="bd-head">
            <div class="row">
              <h2>Invoice {viewing.invoice.doc_no}</h2>
              <button type="button" onClick={() => setViewing(null)}>
                Close detail
              </button>
            </div>
            <p>{partyOf(viewing.invoice)}</p>
            <p>{dayText(viewing.invoice.business_date)}</p>
            <BillCodeChip code={viewing.invoice.bill_code} />
            <p>
              <strong>{money(viewing.invoice.total_paise)}</strong>
              {viewMark.status && (
                <span class={`kit-badge ${viewMark.status}`} data-testid="sale-status">
                  {STATUS_TEXT[viewMark.status]}
                </span>
              )}
            </p>
          </header>
          {problems}
          <h3 class="kit-section bd-items-title">Items</h3>
          <div class="record-list bd-items">
            {viewing.lines.map((l, i) => (
              <div class="purchase-line" key={i}>
                <span>
                  <strong>{l.item_name_snapshot}</strong>
                  <small>
                    {formatQuantity(l.qty)} {l.unit_name_snapshot} × {money(l.unit_price_paise)}
                  </small>
                </span>
                <strong>{money(l.line_total_paise - (l.tax_paise ?? 0))}</strong>
              </div>
            ))}
          </div>
          <dl class="bd-totals sale-totals">
            {saleTotals(viewing).map((row, i) => (
              <div key={i} class={row.strong ? 'strong' : undefined}>
                <dt>{row.left}</dt>
                <dd class="num">{row.right}</dd>
              </div>
            ))}
          </dl>
          {viewing.invoice.status === 'FINALIZED' && !isStockClose(viewing.invoice.doc_no) && (
            <>
              {viewDue === undefined && dueLost === viewing.invoice.id && (
                <p class="alert">What is due could not be read. Open the invoice again.</p>
              )}
              {viewDue !== undefined && (
                <div
                  class={`bd-due${BigInt(viewDue) > 0n ? '' : ' paid'}`}
                  data-testid="sale-receivable"
                >
                  <span>
                    {BigInt(viewDue) > 0n
                      ? 'Receivable'
                      : paidInFull(viewing)
                        ? 'Fully paid'
                        : 'Nothing due'}
                  </span>
                  <strong class="num">{rupees(viewDue)}</strong>
                </div>
              )}
            </>
          )}
          <div class="bill-actions" role="group" aria-label="Invoice actions">
            {viewDue !== undefined && BigInt(viewDue) > 0n && viewing.invoice.customer_id && (
              <a
                class="button-link primary"
                href={`${appRoute.customers}?customer=${viewing.invoice.customer_id}`}
              >
                Record Payment
              </a>
            )}
            <ShareImageButton
              label="📤 WhatsApp"
              build={async () => {
                const c = customerOf(viewing.invoice.customer_id);
                // The customer reads this: the invoice (it may be voided by now) and what is due are asked for now,
                // and the page then shows the same.
                const [prof, sale, now] = await Promise.all([
                  loadShopProfile(shopId),
                  getSaleReceipt(viewing.invoice.id),
                  isStockClose(viewing.invoice.doc_no) ? null : readDues([viewing.invoice.id]),
                ]);
                setViewing((v) => (v?.invoice.id === sale.invoice.id ? sale : v));
                return saleInvoiceDoc(
                  sale,
                  prof.profile,
                  c ? { name: c.name, phone: c.phone } : null,
                  now?.get(viewing.invoice.id),
                );
              }}
            />
            <button
              type="button"
              disabled={busy}
              onClick={() => void openReceipt(viewing.invoice, 'a4')}
            >
              🖨 {t('printA4', locale)}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void openReceipt(viewing.invoice, 'thermal')}
            >
              🧾 {t('printThermal', locale)}
            </button>
            {viewing.invoice.status === 'FINALIZED' && !isStockClose(viewing.invoice.doc_no) && (
              <>
                <a class="button-link" href={appRoute.returns}>
                  ↩ Return
                </a>
                <button
                  type="button"
                  class="bd-delete"
                  disabled={busy}
                  onClick={() => void doVoid(viewing.invoice)}
                >
                  {t('voidSale', locale)}
                </button>
              </>
            )}
          </div>
          {me && shopId && (
            <RemarkBox
              shopId={shopId}
              docKind="sale"
              docId={viewing.invoice.id}
              userId={me.userId}
              role={me.role}
              onLoaded={(list) => {
                const id = viewing.invoice.id;
                const has = list.some((r) => r.status === 'OPEN');
                setPending((old) => {
                  if (!old || old.has(id) === has) return old;
                  const next = new Set(old);
                  if (has) next.add(id);
                  else next.delete(id);
                  return next;
                });
              }}
            />
          )}
        </section>
      )}

      <section class="flat no-print">
        <label class="search-field">
          Find an invoice
          <SearchBox
            aria-label="Find an invoice"
            value={findText}
            placeholder="Customer, invoice no. or bill code"
            onText={setFindText}
          />
        </label>
        <div class="list-checks">
          <label class="inline-check">
            <input
              type="checkbox"
              checked={onlyPending}
              onChange={(e) => setOnlyPending(e.currentTarget.checked)}
            />{' '}
            Pending items only
          </label>
          <label class="inline-check">
            <input
              type="checkbox"
              checked={showVoided}
              onChange={(e) => {
                voidedTouched.current = true;
                setShowVoided(e.currentTarget.checked);
                saveShowVoided('sales', me?.userId ?? '', e.currentTarget.checked);
              }}
            />{' '}
            Show voided
          </label>
        </div>
        <p class="muted" data-testid="sales-list-count">
          Showing {listed.length} of {sales.length} loaded items.{hiddenNote(hiddenVoided)}
        </p>
        <div class="sale-list" data-testid="sales-list">
          {listed.map((s) => {
            const mark = markOf(s);
            return (
              <DocCard
                key={s.id}
                party={partyOf(s)}
                docNo={s.doc_no || s.bill_code || ''}
                date={dayText(s.business_date)}
                amount={money(s.total_paise)}
                status={mark.status}
                paid={mark.paid}
                extra={
                  isStockClose(s.doc_no)
                    ? 'Stock close (not cash, not GST)'
                    : (mark.duePaise || pending?.has(s.id)) && (
                        <>
                          {mark.duePaise && `${rupees(mark.duePaise)} due `}
                          {pending?.has(s.id) && (
                            <span class="kit-badge pending" data-testid="sale-pending">
                              Items pending
                            </span>
                          )}
                        </>
                      )
                }
                onOpen={() => void viewSale(s.id)}
              />
            );
          })}
        </div>
      </section>

      <HomeRow
        name="sales-day-reconciliation"
        title="Day reconciliation"
        label="Day reconciliation"
        userId={me?.userId}
        count={null}
        tone="neutral"
        class="no-print"
        summary={
          report
            ? `${report.invoiceCount} invoices · ${money(report.netSalesTotalPaise)}`
            : 'compare with old DSB at shop close'
        }
      >
        <p class="hint">
          Use this at shop close to compare DSB Pro with legacy DSB for the same business date.
        </p>
        <div class="filter-bar">
          <label>
            Business date
            <input
              aria-label="Reconciliation business date"
              type="date"
              value={reportDate}
              onInput={(e) => setReportDate((picked.current = e.currentTarget.value))}
            />
          </label>
          <button
            type="button"
            disabled={reportBusy || !shopId || !reportDate}
            onClick={() => void refreshReport()}
          >
            {reportBusy ? 'Refreshing…' : 'Refresh totals'}
          </button>
        </div>
        {report && (
          <div data-testid="day-reconciliation-summary">
            <ScrollTable>
              <table>
                <tbody>
                  <tr>
                    <th>Finalized invoices</th>
                    <td>{report.invoiceCount}</td>
                  </tr>
                  <tr>
                    <th>Sales total</th>
                    <td>{money(report.salesTotalPaise)}</td>
                  </tr>
                  <tr>
                    <th>Sale returns</th>
                    <td>
                      {report.saleReturnCount} · {minus(report.saleReturnTotalPaise)}
                    </td>
                  </tr>
                  <tr>
                    <th>Net sales</th>
                    <td>{money(report.netSalesTotalPaise)}</td>
                  </tr>
                  <tr>
                    <th>Cash refunded</th>
                    <td>{minus(report.cashRefundPaise)}</td>
                  </tr>
                  <tr>
                    <th>Discounts</th>
                    <td>{money(report.discountPaise)}</td>
                  </tr>
                  <tr>
                    <th>Extra charges</th>
                    <td>{money(report.extraChargesPaise)}</td>
                  </tr>
                  <tr>
                    <th>Direct sale receipts</th>
                    <td>{money(report.directSaleReceiptsPaise)}</td>
                  </tr>
                  <tr>
                    <th>Credit created on sales</th>
                    <td>{money(report.creditCreatedPaise)}</td>
                  </tr>
                  <tr>
                    <th>Standalone customer receipts</th>
                    <td>{money(report.standaloneCustomerReceiptsPaise)}</td>
                  </tr>
                  <tr>
                    <th>Customer advance created today</th>
                    <td>{money(report.standaloneAdvancePaise)}</td>
                  </tr>
                  <tr>
                    <th>All customer receipts</th>
                    <td>{money(report.allCustomerReceiptsPaise)}</td>
                  </tr>
                  <tr>
                    <th>Voided invoices</th>
                    <td>
                      {report.voidCount} · {money(report.voidedTotalPaise)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </ScrollTable>
            <h3>Payment modes</h3>
            <ScrollTable>
              <table>
                <thead>
                  <tr>
                    <th>Cash</th>
                    <th>UPI</th>
                    <th>Card</th>
                    <th>Bank</th>
                    <th>Other</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>{money(report.paymentModes.cash)}</td>
                    <td>{money(report.paymentModes.upi)}</td>
                    <td>{money(report.paymentModes.card)}</td>
                    <td>{money(report.paymentModes.bank)}</td>
                    <td>{money(report.paymentModes.other)}</td>
                  </tr>
                </tbody>
              </table>
            </ScrollTable>
            <p>
              <strong>Current customer outstanding:</strong>{' '}
              {money(report.currentCustomerOutstandingPaise)} ·{' '}
              <strong>Current customer advance:</strong> {money(report.currentCustomerAdvancePaise)}
            </p>
            <h3>Items sold on {report.businessDate}</h3>
            {report.soldItems.length ? (
              <ScrollTable>
                <table>
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Sold</th>
                      <th>Current stock</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.soldItems.map((i) => (
                      <tr>
                        <td>{i.name}</td>
                        <td>
                          {i.soldQtySmallest} {i.smallestUnit}
                        </td>
                        <td>
                          {i.currentStockSmallest} {i.smallestUnit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollTable>
            ) : (
              <p>No finalized sale items for this date.</p>
            )}
            <hr />
            <h3>Compare with old DSB backup</h3>
            <p class="hint">
              At shop closing, export a fresh JSON backup from old DSB and choose it here. The file
              is read in this browser; it is not uploaded to GitHub.
            </p>
            <input
              aria-label="Choose closing DSB backup JSON"
              type="file"
              accept=".json,application/json"
              onChange={compareLegacyBackup}
            />
            {legacyComparison && (
              <div class="card" aria-label="Legacy DSB comparison result">
                <p>
                  <strong>{legacy!.file}</strong>
                  <br />
                  Old DSB exported at{' '}
                  {new Date(legacyComparison.legacy.exportedAt).toLocaleString()}.
                </p>
                <p role="status" class={legacyComparison.exactMatch ? 'success' : 'alert'}>
                  <strong>
                    {legacyComparison.exactMatch
                      ? 'MATCH — Phase 4 day totals reconcile'
                      : 'MISMATCH — review the rows below'}
                  </strong>
                </p>
                <ScrollTable>
                  <table>
                    <thead>
                      <tr>
                        <th>Check</th>
                        <th>Old DSB</th>
                        <th>DSB Pro</th>
                        <th>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {legacyComparison.rows.map((row) => (
                        <tr>
                          <td>{row.label}</td>
                          <td>
                            {row.legacy === null
                              ? 'Unknown — verify payout'
                              : row.kind === 'paise'
                                ? money(row.legacy)
                                : row.legacy}
                          </td>
                          <td>{row.kind === 'paise' ? money(row.dsbPro) : row.dsbPro}</td>
                          <td>
                            <strong>
                              {row.legacy === null
                                ? 'REVIEW REQUIRED'
                                : row.match
                                  ? 'MATCH'
                                  : 'MISMATCH'}
                            </strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollTable>
                {legacyComparison.legacy.returnCreditPaise > 0 && (
                  <p>
                    Old DSB sale-return credit: {money(legacyComparison.legacy.returnCreditPaise)}.
                    It is compared with DSB Pro returns and netted from cash.
                  </p>
                )}
                {legacyComparison.legacy.warnings.length > 0 && (
                  <details>
                    <summary>
                      Comparison warnings ({legacyComparison.legacy.warnings.length})
                    </summary>
                    <ul>
                      {legacyComparison.legacy.warnings.map((w) => (
                        <li>{w}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            )}
          </div>
        )}
      </HomeRow>

      {receipt && <SaleReceiptPrint receipt={receipt} profile={profile} printMode={printMode} />}
    </main>
  );
}
