import { BillExpiry } from '../components/BillExpiry';
import { DocCard, Tabs } from '../components/Kit';
import { billMark } from '../lib/docStatus';
import { dayText } from '../lib/dayText';
import { errorText } from '../lib/friendlyError';
import { formatQuantity } from '@dsb-pro/core';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Item } from '@dsb-pro/adapters';
import { smallPer } from '../lib/billSalePrices';
import { unitChoices } from '../lib/billCards';
import { Fragment } from 'preact';
import { hiddenNote, hideVoided, loadShowVoided, saveShowVoided } from '../lib/voidedVisibility';
import {
  classifyError,
  listParties,
  listPurchaseHistory,
  getPurchaseDetail,
  getPurchaseExtras,
  getPurchaseEditLinks,
  voidPaidPurchaseOutcome,
  listPurchaseSettlements,
  listOpenRemarks,
  settleRemarkOutcome,
  type OpenRemark,
  type Party,
  type PurchaseEditLinks,
  type PurchaseSettlement,
  type PurchaseExtras,
  type PurchaseRecord,
  listItems,
  listAiDrafts,
} from '@dsb-pro/adapters';
import { listPurchaseDrafts, purchaseDraftPrefix } from '../lib/purchaseDraft';
import { BillDocumentPreview } from '../components/BillDocumentPreview';
import { lazyScreen } from '../lib/lazyScreen';

const InventoryScreen = lazyScreen(() => import('../workScreens').then((m) => m.InventoryScreen));
import { shopContext } from '../lib/shopContext';
import { getOfflineRuntimeIdentity, waitForOfflineRuntime } from '../lib/offlineSync';
import { appRoute } from '../lib/paths';
import { roundOffLabel, rupees } from '../lib/money';
import { PAYMENT_LABEL, percentText } from '../lib/billExtras';
import { settlementLabel, voidPaidAccess } from '../lib/purchaseSettlement';
import { filterBills, filterSummaryText, type BillStatusFilter } from '../lib/purchaseListFilter';
import { HomeRow } from '../components/HomeRow';
import '../d5.css';
import { billCodeMatch } from '../lib/billCode';
import { BillCodeChip } from '../components/BillCodeChip';
import {
  CreditVoidPanel,
  VoidReasonNote,
  clearPendingVoid,
  loadPendingVoid,
  voidBlocker,
} from '../components/CreditVoidPanel';
import {
  dropSnapshot,
  peekSnapshot,
  putSnapshot,
  snapshotRefreshFailed,
  snapshotUserId,
} from '../lib/routeSnapshot';
import { SnapshotNote } from '../components/SnapshotNote';
import { RemarkBox } from '../components/RemarkBox';
import { pendingDocIds } from '../lib/remarkQueue';
import { createDetailCache } from '../lib/detailCache';
import { ShareImageButton } from '../components/ShareImageButton';
import { purchaseBillDoc, renderReceiptCanvas } from '../lib/shareImage';
import { loadShopProfile } from '../lib/shopProfile';
import { SearchBox } from '../components/SearchBox';

type PurchaseListSnapshot = { rows: PurchaseRecord[]; parties: Party[] };
type Detail = Awaited<ReturnType<typeof getPurchaseDetail>>;
type ExtrasResult = { ok: true; v: PurchaseExtras } | { ok: false; e: unknown };
type OpenBill = { detail: Detail; extras: ExtrasResult };
const billKey = (shopId: string, id: string) => `${shopId}:${id}`;
// Display-only cache of recently opened bills: reopen and hover-prefetch are instant, every open still
// revalidates from the server, and any void/post/list refresh invalidates it.
const billCache = createDetailCache<OpenBill>(async (key) => {
  const [shopId, id] = key.split(':') as [string, string];
  const [detail, extras] = await Promise.all([
    getPurchaseDetail(shopId, id),
    Promise.resolve()
      .then(() => getPurchaseExtras(shopId, id))
      .then(
        (v): ExtrasResult => ({ ok: true, v }),
        (e: unknown): ExtrasResult => ({ ok: false, e }),
      ),
  ]);
  return { detail, extras };
}, 20);

const isPhoneScreen = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 640px)').matches;

// A quick bill (mig 0094) has no item lines yet: subtotal 0 and its whole total as the 'Items pending' charge.
function isQuickBill(b: {
  status?: string;
  subtotal_paise: string;
  extra_charges_paise: string;
  total_paise: string;
}) {
  return (
    b.status !== 'VOID' &&
    b.subtotal_paise === '0' &&
    b.total_paise !== '0' &&
    b.extra_charges_paise === b.total_paise
  );
}

export function PurchasesScreen({ url }: { url?: string }) {
  const query = new URL(url ?? window.location.href, window.location.origin).searchParams;
  const entering = query.get('new') === '1';
  const draftsParam = query.get('drafts');
  const draftsView = draftsParam === 'saved' || draftsParam === 'ai' ? draftsParam : '';
  const [shop, setShop] = useState('');
  const [parties, setParties] = useState<Party[]>([]);
  // #5: smallest unit name per item, for the per-pcs cost on bill lines (read once, on first bill open).
  const [smallUnits, setSmallUnits] = useState<Map<string, Item> | null>(null);
  const smallUnitOf = (id: string) => smallUnits?.get(id) ?? null;
  const smallUnitsAsked = useRef(false);
  const [rows, setRows] = useState<PurchaseRecord[]>([]);
  const [queryText, setQueryText] = useState('');
  const [supplier, setSupplier] = useState('');
  const [sort, setSort] = useState('date');
  const [showVoided, setShowVoided] = useState(false);
  const [statusFilter, setStatusFilter] = useState<BillStatusFilter | 'pending'>('all');
  // 0067: bills with an open remark ("Pending" badge and filter); null = not known (no badge, filter empty).
  const [pending, setPending] = useState<Set<string> | null>(null);
  // The open remarks themselves, shown on each bill row with a tick to settle them.
  const [openRemarks, setOpenRemarks] = useState<OpenRemark[]>([]);
  const [settling, setSettling] = useState('');
  const [remarkError, setRemarkError] = useState('');
  const pendingGen = useRef(0);
  function loadPending(shopId: string) {
    const token = ++pendingGen.current;
    void Promise.resolve()
      .then(() => listOpenRemarks(shopId))
      .then(
        (r) => {
          if (token !== pendingGen.current) return;
          setPending(pendingDocIds(r, 'purchase'));
          setOpenRemarks(r.filter((x) => x.docKind === 'purchase'));
        },
        () => {
          if (token !== pendingGen.current) return;
          setPending(null);
          setOpenRemarks([]);
        },
      );
  }
  async function settleFromList(r: OpenRemark) {
    setSettling(r.id);
    const out = await settleRemarkOutcome(r.id).catch(
      (e: unknown) => ({ kind: 'unknown', message: errorText(e) }) as const,
    );
    setSettling('');
    if (out.kind === 'committed') setOpenRemarks((v) => v.filter((x) => x.id !== r.id));
    else setRemarkError(`Could not settle the remark: ${out.message}`);
    if (shop) loadPending(shop);
  }
  // Ledger settlement per listed bill (Paid/Partial/Unpaid/Void badge); missing = not known, no badge.
  const [settlements, setSettlements] = useState<Map<string, PurchaseSettlement>>(new Map());
  function loadSettlements(shopId: string, bills: PurchaseRecord[], reset: boolean) {
    void Promise.resolve()
      .then(() => listPurchaseSettlements(shopId, bills))
      .then(
        (m) =>
          setSettlements((old) => {
            const next = reset ? new Map<string, PurchaseSettlement>() : new Map(old);
            for (const [k, v] of m) next.set(k, v);
            return next;
          }),
        () => {},
      );
  }
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [detail, setDetail] = useState<Detail | null>(null);
  // The bill opened from the list: its header shows at once while lines load.
  const [openRow, setOpenRow] = useState<PurchaseRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  // The purchase entry form is mounted only once it is first used (it keeps its draft afterwards).
  const [entryMounted, setEntryMounted] = useState(entering);
  useEffect(() => {
    if (entering) setEntryMounted(true);
  }, [entering]);
  // billextras: payment type, notes, charges, photos and the ledger-derived settlement of the open bill.
  // null while loading or when it could not be read (then no paid/unpaid badge is shown).
  const [extras, setExtras] = useState<PurchaseExtras | null>(null);
  const [extrasError, setExtrasError] = useState('');
  // 0066 edit links of the open bill; null = unknown (or a database without 0066): no "Edit bill" then.
  const [links, setLinks] = useState<PurchaseEditLinks | null>(null);
  const openBillId = detail?.bill.id ?? '';
  const openBillStatus = detail?.bill.status ?? '';
  useEffect(() => {
    let active = true;
    setLinks(null);
    if (!shop || !openBillId) return;
    void Promise.resolve()
      .then(() => getPurchaseEditLinks(shop, openBillId))
      .then(
        (l) => {
          if (active) setLinks(l);
        },
        () => {},
      );
    return () => {
      active = false;
    };
  }, [shop, openBillId, openBillStatus]);
  const [role, setRole] = useState('');
  // Void of a cash/UPI bill: one request id per bill, kept after an unconfirmed answer so a retry can
  // never void twice or act on a different reason.
  const [voidReason, setVoidReason] = useState('');
  // Void sits behind the bill's More menu. It stays on screen while a void is unconfirmed or just answered.
  const [voidOpen, setVoidOpen] = useState(false);
  const [voidBusy, setVoidBusy] = useState(false);
  const [voidNote, setVoidNote] = useState('');
  const [creditVoidNote, setCreditVoidNote] = useState('');
  const voidRequest = useRef<{ billId: string; clientId: string; reason: string } | null>(null);
  const [voidUnconfirmed, setVoidUnconfirmed] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [canPost, setCanPost] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [more, setMore] = useState(false);
  const generation = useRef(0);
  const listGeneration = useRef(0);
  const [snapshotAt, setSnapshotAt] = useState<number | null>(null);
  const [snapshotFailed, setSnapshotFailed] = useState(false);
  const userRef = useRef('');
  // Owner, 19 Dec: drafts get their own space on the bill list, not the foot of New Bill.
  const [draftCount, setDraftCount] = useState<number | null>(0);
  const [aiCount, setAiCount] = useState<number | null>(null);
  useEffect(() => {
    if (entering || !shop || !canPost || !userRef.current) return;
    let live = true;
    try {
      setDraftCount(listPurchaseDrafts(purchaseDraftPrefix(userRef.current, shop)).length);
    } catch {
      // Unreadable storage: no number rather than a false 0; the drafts page shows why.
      setDraftCount(null);
    }
    // AI drafts are owner/manager work and need the server; offline the link stays hidden.
    if (!['owner', 'manager'].includes(role)) {
      setAiCount(null);
      return;
    }
    listAiDrafts(shop, ['scan', 'ai_draft', 'in_review', 'rejected'])
      .then((l) => live && setAiCount(l.length))
      .catch(() => live && setAiCount(null));
    return () => {
      live = false;
    };
  }, [entering, shop, canPost, role]);
  function forgetSaved(active: boolean) {
    billCache.clear();
    dropSnapshot('purchases', userRef.current);
    if (!active) return;
    setRows([]);
    setParties([]);
    setSnapshotAt(null);
  }
  async function refresh(shopId = shop) {
    const token = ++listGeneration.current;
    setLoading(true);
    setError('');
    try {
      const [bills, suppliers] = await Promise.all([listPurchaseHistory(shopId), listParties()]);
      if (token !== listGeneration.current) return;
      billCache.clear();
      setRows(bills);
      setParties(suppliers);
      loadSettlements(shopId, bills, true);
      loadPending(shopId);
      setMore(bills.length === 50);
      setSnapshotAt(null);
      putSnapshot<PurchaseListSnapshot>('purchases', userRef.current, shopId, {
        rows: bills,
        parties: suppliers,
      });
    } catch (e) {
      if (token === listGeneration.current) {
        setError(errorText(e));
        snapshotRefreshFailed('purchases', e, userRef.current);
        setSnapshotFailed(true);
      }
    } finally {
      if (token === listGeneration.current) setLoading(false);
    }
  }
  useEffect(() => {
    let active = true;
    const openFromDevice = () => {
      const identity = getOfflineRuntimeIdentity();
      if (!identity) return;
      setAllowed(['owner', 'manager', 'accountant'].includes(identity.role));
      setCanPost(['owner', 'manager'].includes(identity.role));
      setRole(identity.role);
      setShop(identity.shopId);
    };
    // A cached bill never outlives the screen: sign-out, another user or shop starts empty.
    billCache.clear();
    void (async () => {
      try {
        // Show the last list at once (display only), then refresh it below.
        userRef.current = await snapshotUserId();
        const snap = peekSnapshot<PurchaseListSnapshot>('purchases', userRef.current);
        if (snap && active) {
          setRows(snap.value.rows);
          setParties(snap.value.parties);
          setSnapshotAt(snap.at);
          setLoading(false);
        }
        // Offline (docs/OFFLINE_PURCHASES_PLAN.md): the device's signed-in identity opens bill entry, which
        // saves bills on this device; the bill list shows the saved copy.
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          await waitForOfflineRuntime(10000);
          if (!getOfflineRuntimeIdentity())
            throw new Error('This device has no saved shop data yet. Connect once.');
          if (!active) return;
          openFromDevice();
          setLoading(false);
          return;
        }
        let context;
        // Signal but no answer: bill entry opens the same way; the server's answer still replaces it.
        let answered = false;
        const slow = window.setTimeout(
          () =>
            void waitForOfflineRuntime().then(
              () => active && !answered && openFromDevice(),
              () => undefined,
            ),
          1500,
        );
        try {
          context = await shopContext.get();
        } catch (e) {
          if (['offline', 'server'].includes(classifyError(e))) {
            // Wi-Fi without internet fails at once: bill entry opens all the same.
            await waitForOfflineRuntime(10000).catch(() => undefined);
            if (active) openFromDevice();
            throw e;
          }
          // No session or membership: whatever was saved is no longer this user's to see.
          forgetSaved(active);
          if (active) setAllowed(false);
          throw e;
        } finally {
          answered = true;
          window.clearTimeout(slow);
        }
        const { session: fresh, membership: m, shopId: s } = context;
        userRef.current = fresh.user.id;
        setShowVoided(loadShowVoided('purchases', fresh.user.id));
        if (!['owner', 'manager', 'accountant'].includes(m.role)) {
          forgetSaved(active);
          if (active) setAllowed(false);
          throw new Error('Purchase history is restricted by your role.');
        }
        if (!active) return;
        setAllowed(true);
        setCanPost(['owner', 'manager'].includes(m.role));
        setRole(m.role);
        setShop(s);
        // refresh() reads suppliers together with the bill list; no second supplier read here.
        await refresh(s);
      } catch (e) {
        if (active) {
          setError(errorText(e));
          setLoading(false);
        }
      }
    })();
    return () => {
      active = false;
      generation.current++;
      listGeneration.current++;
    };
  }, []);
  function applyOpen(o: OpenBill) {
    setDetail(o.detail);
    if (!smallUnitsAsked.current) {
      smallUnitsAsked.current = true;
      void Promise.resolve()
        .then(() => listItems())
        .then((items) => setSmallUnits(new Map(items.map((i) => [i.id, i]))))
        .catch(() => {
          smallUnitsAsked.current = false; // try again on the next bill opened
        });
    }
    if (o.extras.ok) {
      setExtras(o.extras.v);
      setExtrasError('');
    } else {
      setExtras(null);
      setExtrasError(`Payment details could not be loaded: ${errorText(o.extras.e)}`);
    }
  }
  // Touch: prefetch only after a ~250 ms hold/pause on a row, never on every scroll touch.
  const holdTimer = useRef<number | undefined>(undefined);
  function cancelHold() {
    window.clearTimeout(holdTimer.current);
    holdTimer.current = undefined;
  }
  function holdPrefetch(id: string) {
    cancelHold();
    holdTimer.current = window.setTimeout(() => prefetch(id), 250);
  }
  useEffect(() => cancelHold, []);
  function prefetch(id: string) {
    if (!shop || billCache.peek(billKey(shop, id))) return;
    billCache.fetch(billKey(shop, id)).catch(() => undefined);
  }
  // Global search opens a bill directly: /purchases?bill=<id>.
  const billParam = query.get('bill') ?? '';
  useEffect(() => {
    if (shop && billParam) void open(billParam);
  }, [shop, billParam]);
  // A bill tapped in the saved list before the shop is known opens as soon as it is (never dropped).
  const pendingOpen = useRef<string | null>(null);
  useEffect(() => {
    const id = pendingOpen.current;
    if (shop && id) {
      pendingOpen.current = null;
      void open(id);
    }
  }, [shop]);
  async function open(id: string, fresh = false) {
    if (!shop) {
      pendingOpen.current = id;
      setOpenRow(rows.find((r) => r.id === id) ?? null);
      setDetailLoading(true);
      return;
    }
    const token = ++generation.current;
    setCreditVoidNote('');
    const key = billKey(shop, id);
    const cached = fresh ? undefined : billCache.peek(key);
    setOpenRow(rows.find((r) => r.id === id) ?? null);
    setDetailError('');
    if (cached) applyOpen(cached);
    else {
      setDetail(null);
      setExtras(null);
      setExtrasError('');
    }
    if (voidRequest.current?.billId !== id) {
      voidRequest.current = null;
      setVoidUnconfirmed(false);
      setVoidReason('');
      setVoidNote('');
    }
    setDetailLoading(true);
    try {
      // Always revalidate: a cached bill is shown only until the server answers.
      // A hover prefetch already in flight is reused; an explicit refresh never is.
      if (cached || fresh) billCache.invalidate(key);
      const o = await billCache.fetch(key);
      if (token !== generation.current) return;
      applyOpen(o);
    } catch (e) {
      if (token === generation.current) setDetailError(errorText(e));
    } finally {
      if (token === generation.current) setDetailLoading(false);
    }
  }
  async function voidPaid(billId: string) {
    if (voidBusy) return;
    const reason = voidReason.trim();
    if (!reason) return;
    if (!voidRequest.current || voidRequest.current.billId !== billId) {
      if (
        !confirm(
          'Void this bill and its payment? Stock comes off and the supplier payment is cancelled. This cannot be undone.',
        )
      )
        return;
      voidRequest.current = { billId, clientId: crypto.randomUUID(), reason };
    }
    const req = voidRequest.current;
    setVoidBusy(true);
    setVoidNote('');
    try {
      const outcome = await voidPaidPurchaseOutcome({
        purchaseId: req.billId,
        reason: req.reason,
        clientId: req.clientId,
      });
      if (outcome.kind === 'unknown') {
        setVoidUnconfirmed(true);
        setVoidNote(
          `Not confirmed: ${outcome.message}. Retry sends the same void request; it never voids twice.`,
        );
        return;
      }
      voidRequest.current = null;
      setVoidUnconfirmed(false);
      if (outcome.kind === 'rejected') {
        setVoidNote(`Not voided: ${outcome.message}`);
        return;
      }
      setVoidReason('');
      setVoidNote(
        outcome.value.paymentVoided
          ? 'Bill and its payment voided.'
          : 'Bill voided (its payment had already been voided).',
      );
      billCache.invalidate(billKey(shop, billId));
      await refresh();
      const note = outcome.value.paymentVoided
        ? 'Bill and its payment voided.'
        : 'Bill voided (its payment had already been voided).';
      await open(billId, true);
      setVoidNote(note);
    } finally {
      setVoidBusy(false);
    }
  }
  const name = (id: string | null) =>
    parties.find((p) => p.id === id)?.name ?? (id ? 'Supplier unavailable' : 'No supplier');
  const billId = detail?.bill.id ?? '';
  useEffect(() => setVoidOpen(false), [billId]);
  const voidShown =
    voidOpen ||
    voidUnconfirmed ||
    !!voidNote ||
    (!!detail && loadPendingVoid(`${userRef.current}:${shop}`, detail.bill.id) !== null);
  const billPhotos = detail
    ? (extras?.images ?? (detail.bill.bill_image_path ? [detail.bill.bill_image_path] : []))
    : [];
  const canVoidHere = !!detail && !!extras && detail.bill.status === 'POSTED';
  // Bring a part of the open bill into view and focus it (buttons in the bill's action row).
  function goTo(id: string) {
    setTimeout(() => {
      const el = document.getElementById(id);
      if (!el) return;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.focus({ preventScroll: true });
    }, 0);
  }
  const filterSummary = filterSummaryText({
    supplierName: supplier ? name(supplier) : null,
    status: statusFilter,
    sort,
    from: fromDate,
    to: toDate,
    showVoided,
  });
  const matching = filterBills(
    rows,
    { status: statusFilter === 'pending' ? 'all' : statusFilter, from: fromDate, to: toDate },
    settlements,
  )
    .filter(
      (b) =>
        (statusFilter !== 'pending' || !!pending?.has(b.id) || isQuickBill(b)) &&
        (!supplier || b.party_id === supplier) &&
        (`${b.bill_no ?? ''} ${name(b.party_id)} ${b.business_date} ${rupees(b.total_paise)}`
          .toLowerCase()
          .includes(queryText.toLowerCase()) ||
          billCodeMatch(b.bill_code, queryText) !== null),
    )
    .sort(
      (a, b) =>
        (sort === 'entered'
          ? b.created_at.localeCompare(a.created_at)
          : b.business_date.localeCompare(a.business_date)) ||
        b.created_at.localeCompare(a.created_at) ||
        a.id.localeCompare(b.id),
    );
  // Display only. Choosing the Voided status filter is an explicit request to see them.
  const voidedShown = showVoided || statusFilter === 'void';
  const { shown: visible, hidden: hiddenVoided } = hideVoided(
    matching,
    (b) => b.status === 'VOID',
    voidedShown,
  );
  // Print/PDF (old DSB): the same receipt picture as "share as image", opened for the browser's print dialog.
  async function printBill() {
    if (!detail) return;
    try {
      const party = parties.find((p) => p.id === detail.bill.party_id) ?? null;
      const prof = await loadShopProfile(shop);
      const canvas = renderReceiptCanvas(
        purchaseBillDoc(
          detail,
          prof.profile,
          party ? { name: party.name, phone: party.phone } : null,
          extras?.lines ?? [],
        ),
      );
      const w = window.open('', '_blank');
      if (!w) throw new Error('Allow pop-ups to print.');
      w.document.title = detail.bill.bill_no || 'Purchase bill';
      const img = w.document.createElement('img');
      img.src = canvas.toDataURL('image/png');
      img.style.maxWidth = '100%';
      img.onload = () => w.print();
      w.document.body.appendChild(img);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  return (
    <main class={`purchase-workspace${entering ? ' bill-sheet' : ''}`}>
      {entering && (
        <a class="kit-close bill-sheet-close" href={appRoute.purchases} aria-label="Close">
          ×
        </a>
      )}
      <div class="row">
        <h1>
          {!entering
            ? 'Bills'
            : draftsView === 'saved'
              ? 'Draft bills'
              : draftsView === 'ai'
                ? 'AI bills'
                : 'New Purchase Bill'}
        </h1>
        <a href={appRoute.inventory}>Stock</a>
      </div>
      <nav class="context-actions" aria-label="Purchase actions">
        {canPost && (
          <a
            class="button-link bills-batch"
            href={appRoute.purchases + '?new=1&batch=1'}
            onClick={() => window.dispatchEvent(new Event('dsb-batch-open'))}
          >
            ⚡ Batch
          </a>
        )}
        {canPost && (
          <a class="button-link primary" href={appRoute.purchases + '?new=1'}>
            + New Bill
          </a>
        )}
        {entering && <a href={appRoute.purchases}>Bill list</a>}
        {!entering && <a href={appRoute.suppliers}>Suppliers & payments</a>}
      </nav>
      {error && <p role="alert">{error}</p>}
      {loading && !rows.length && <p role="status">Loading purchases…</p>}
      {loading && !!rows.length && (
        <p class="muted" role="status">
          Updating the bill list…
        </p>
      )}
      {!entering && <SnapshotNote at={snapshotAt} failed={snapshotFailed} />}
      {allowed && canPost && (entering || entryMounted) && (
        <div hidden={!entering}>
          <InventoryScreen
            purchaseOnly
            purchaseContextActive={entering}
            purchaseSupplierId={query.get('supplier') ?? ''}
            purchaseRepeatId={query.get('repeat') ?? ''}
            purchaseEditId={query.get('edit') ?? ''}
            purchaseBatch={query.get('batch') === '1'}
            purchaseDraftsView={entering ? draftsView : ''}
            onPurchasePosted={() => {
              billCache.clear();
              void refresh();
            }}
          />
        </div>
      )}
      <div hidden={entering}>
        <section class="flat">
          <Tabs
            label="Show bills"
            value={statusFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'unpaid', label: 'Credit' },
              { value: 'partial', label: 'Partial' },
              { value: 'paid', label: 'Paid' },
              { value: 'pending', label: '⚡ Items pending' },
              { value: 'void', label: 'Void' },
            ]}
            onChange={(v) => setStatusFilter(v)}
          />
          <label class="search-field">
            Search party, bill no., amount
            <SearchBox
              aria-label="Search party, bill no., amount"
              value={queryText}
              placeholder="Bill, bill code, supplier, date or amount"
              onText={setQueryText}
            />
          </label>
          <HomeRow
            name="purchase-filter"
            title="Filter"
            userId={userRef.current || undefined}
            count={null}
            tone="neutral"
            summary={filterSummary}
            class="filter-row"
          >
            <div class="grid-form">
              <label>
                Supplier
                <select value={supplier} onChange={(e) => setSupplier(e.currentTarget.value)}>
                  <option value="">All suppliers</option>
                  {parties.map((p) => (
                    <option value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
              <label>
                Sort
                <select value={sort} onChange={(e) => setSort(e.currentTarget.value)}>
                  <option value="date">Bill date</option>
                  <option value="entered">Recently entered</option>
                </select>
              </label>
              <label>
                Status
                <select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.currentTarget.value as BillStatusFilter | 'pending')
                  }
                >
                  <option value="all">All bills</option>
                  <option value="posted">Posted</option>
                  <option value="void">Voided</option>
                  <option value="paid">Paid</option>
                  <option value="partial">Partial</option>
                  <option value="unpaid">Credit</option>
                  <option value="pending">Pending items</option>
                </select>
              </label>
              <label class="inline-check">
                <input
                  type="checkbox"
                  checked={voidedShown}
                  disabled={statusFilter === 'void'}
                  onChange={(e) => {
                    setShowVoided(e.currentTarget.checked);
                    saveShowVoided('purchases', userRef.current, e.currentTarget.checked);
                  }}
                />{' '}
                Show voided
              </label>
              <label>
                From
                <input
                  type="date"
                  value={fromDate}
                  onInput={(e) => setFromDate(e.currentTarget.value)}
                />
              </label>
              <label>
                To
                <input
                  type="date"
                  value={toDate}
                  onInput={(e) => setToDate(e.currentTarget.value)}
                />
              </label>
            </div>
            <p class="hint">
              Filters apply to loaded bills; load older bills to search more history.
            </p>
          </HomeRow>
          {canPost && (
            <nav class="context-actions drafts-links" aria-label="Drafts">
              <a href={appRoute.purchases + '?new=1&drafts=saved'}>
                {draftCount === null ? 'Draft bills' : `Draft bills (${draftCount})`}
              </a>
              {aiCount !== null && (
                <a href={appRoute.purchases + '?new=1&drafts=ai'}>📷 Scan · AI bills ({aiCount})</a>
              )}
            </nav>
          )}
          <p class="muted">
            Showing {visible.length} of {rows.length} loaded bills.{hiddenNote(hiddenVoided)}
          </p>
          <div class="doc-list" data-testid="purchase-list">
            {remarkError && (
              <p class="alert" role="alert">
                {remarkError}
              </p>
            )}
            {visible.map((b) => {
              const mark = billMark(b.status, b.total_paise, settlements.get(b.id));
              return (
                <Fragment key={b.id}>
                  <DocCard
                    party={name(b.party_id)}
                    docNo={b.bill_no || b.bill_code || b.id.slice(0, 8)}
                    date={dayText(b.business_date)}
                    amount={rupees(b.total_paise)}
                    status={mark.status}
                    statusId="list-settlement"
                    paid={mark.paid}
                    extra={
                      (mark.duePaise || isQuickBill(b)) && (
                        <>
                          {mark.duePaise && `${rupees(mark.duePaise)} due `}
                          {isQuickBill(b) && (
                            <span class="kit-badge pending" data-testid="list-pending">
                              ⚡ Items pending
                            </span>
                          )}
                        </>
                      )
                    }
                    aria-current={openRow?.id === b.id ? 'true' : undefined}
                    onOpen={() => void open(b.id)}
                    onPointerEnter={() => prefetch(b.id)}
                    onTouchStart={() => holdPrefetch(b.id)}
                    onTouchMove={cancelHold}
                    onTouchEnd={cancelHold}
                    onTouchCancel={cancelHold}
                    onFocus={() => prefetch(b.id)}
                  />
                  {openRemarks.some((r) => r.docId === b.id) && (
                    <ul class="list-remarks" aria-label={`Open remarks for ${name(b.party_id)}`}>
                      {openRemarks
                        .filter((r) => r.docId === b.id)
                        .map((r) => (
                          <li key={r.id}>
                            <label>
                              <input
                                type="checkbox"
                                disabled={settling === r.id}
                                onChange={() => void settleFromList(r)}
                              />{' '}
                              <span data-testid="list-remark">{r.body}</span>
                            </label>
                          </li>
                        ))}
                    </ul>
                  )}
                </Fragment>
              );
            })}
          </div>
          {!loading && !visible.length && (
            <p>
              No purchases match.
              {hiddenVoided > 0 && ' Voided bills are hidden; tick Show voided to see them.'}
            </p>
          )}
          {more && (
            <button
              disabled={loading}
              onClick={() => {
                const token = listGeneration.current;
                setLoading(true);
                void listPurchaseHistory(shop, rows.length)
                  .then((next) => {
                    if (token !== listGeneration.current) return;
                    setRows((old) => [...old, ...next]);
                    loadSettlements(shop, next, false);
                    setMore(next.length === 50);
                  })
                  .catch((e) => {
                    if (token === listGeneration.current) setError(errorText(e));
                  })
                  .finally(() => {
                    if (token === listGeneration.current) setLoading(false);
                  });
              }}
            >
              Load older bills
            </button>
          )}
        </section>
        {!detail && openRow && (
          <section class="card doc-sheet" aria-label="Purchase detail">
            <div class="row">
              <h2>{openRow.bill_no || 'Purchase bill'}</h2>
              <button
                type="button"
                onClick={() => {
                  generation.current++;
                  setOpenRow(null);
                  setDetailLoading(false);
                }}
              >
                Close detail
              </button>
            </div>
            <p>
              {name(openRow.party_id)} · {dayText(openRow.business_date)}
            </p>
            <p>
              <strong>{rupees(openRow.total_paise)}</strong>
            </p>
            {detailError ? (
              <p role="alert">
                {detailError}{' '}
                <button type="button" onClick={() => void open(openRow.id, true)}>
                  Retry
                </button>
              </p>
            ) : (
              detailLoading && <p role="status">Loading bill items…</p>
            )}
          </section>
        )}
        {detail && (
          <section class="card doc-sheet" aria-label="Purchase detail" aria-busy={detailLoading}>
            {detailLoading && (
              <p class="muted" role="status">
                Refreshing…
              </p>
            )}
            {detailError && (
              <p role="alert" data-testid="detail-stale">
                This bill may be out of date — it could not be refreshed: {detailError}{' '}
                <button type="button" onClick={() => void open(detail.bill.id, true)}>
                  Retry
                </button>
              </p>
            )}
            <header class="bd-head">
              <div class="row">
                <h2>{detail.bill.bill_no || 'Purchase bill'}</h2>
                <button
                  type="button"
                  onClick={() => {
                    generation.current++;
                    setDetail(null);
                    setOpenRow(null);
                    setDetailLoading(false);
                  }}
                >
                  Close detail
                </button>
              </div>
              <p>{name(detail.bill.party_id)}</p>
              <p>{dayText(detail.bill.business_date)}</p>
              <BillCodeChip code={detail.bill.bill_code} />
              <p>
                <strong>{rupees(detail.bill.total_paise)}</strong>
                {extras && (
                  <>
                    {' '}
                    {PAYMENT_LABEL[extras.paymentType]} bill{' '}
                    <span
                      class={`badge settle-${extras.settlement.status}`}
                      data-testid="settlement-badge"
                    >
                      {settlementLabel(extras.settlement)}
                    </span>
                  </>
                )}
              </p>
            </header>
            {extrasError && (
              <p class="muted">
                <span class="badge" data-testid="settlement-badge">
                  Payment status unavailable
                </span>{' '}
                {extrasError}
              </p>
            )}
            <div class="bill-actions" role="group" aria-label="Bill actions">
              {canPost && detail.bill.party_id && detail.bill.status === 'POSTED' && (
                <a
                  class="button-link primary"
                  href={
                    appRoute.suppliers +
                    '?supplier=' +
                    encodeURIComponent(detail.bill.party_id) +
                    '&view=payment&bill=' +
                    encodeURIComponent(detail.bill.id)
                  }
                >
                  Record Payment
                </a>
              )}
              {canPost && detail.bill.status === 'POSTED' && links && !links.replacedById && (
                <a
                  class="button-link"
                  data-testid="edit-bill"
                  href={appRoute.purchases + '?new=1&edit=' + encodeURIComponent(detail.bill.id)}
                >
                  Edit Bill
                </a>
              )}
              {shop && userRef.current && (
                <button type="button" onClick={() => goTo('bill-remarks')}>
                  Remarks
                </button>
              )}
              {billPhotos.length > 0 && (
                <button type="button" onClick={() => goTo('bill-photos')}>
                  Photos ({billPhotos.length})
                </button>
              )}
              <ShareImageButton
                label="📤 WhatsApp"
                build={async () => {
                  const party = parties.find((p) => p.id === detail.bill.party_id) ?? null;
                  const prof = await loadShopProfile(shop);
                  return purchaseBillDoc(
                    detail,
                    prof.profile,
                    party ? { name: party.name, phone: party.phone } : null,
                    extras?.lines ?? [],
                  );
                }}
              />
              <button type="button" class="bd-print" onClick={() => void printBill()}>
                🖨 Print/PDF
              </button>
            </div>
            {canVoidHere && (
              <button
                type="button"
                class="bd-delete"
                onClick={() => {
                  setVoidOpen(true);
                  goTo('bill-void');
                }}
              >
                Delete Bill
              </button>
            )}
            {creditVoidNote && <p role="status">{creditVoidNote}</p>}
            {links?.replacedById && (
              <p data-testid="bill-replaced">
                This bill was corrected and replaced.{' '}
                <button
                  type="button"
                  class="link"
                  onClick={() => void open(links.replacedById as string, true)}
                >
                  Open the corrected bill
                </button>
              </p>
            )}
            {links?.editedFromId && (
              <p data-testid="bill-edited-from">
                Corrected bill.{' '}
                <button
                  type="button"
                  class="link"
                  onClick={() => void open(links.editedFromId as string, true)}
                >
                  Open the original
                </button>
              </p>
            )}
            {detail.bill.status === 'VOID' &&
              clearPendingVoid(`${userRef.current}:${shop}`, detail.bill.id)}
            {detail.bill.status === 'VOID' && (
              <VoidReasonNote shopId={shop} billId={detail.bill.id} />
            )}
            {extras?.notes &&
              (extras.notes.startsWith('AI draft.') ? (
                // Owner, 19 Dec: the AI's reading notes are of no use on a recorded bill; folded away.
                <details class="ai-note" data-testid="bill-notes">
                  <summary>AI note</summary>
                  <p>{extras.notes}</p>
                </details>
              ) : (
                <p data-testid="bill-notes">Notes: {extras.notes}</p>
              ))}
            {shop && userRef.current && (
              <div id="bill-remarks" tabIndex={-1}>
                <RemarkBox
                  shopId={shop}
                  docKind="purchase"
                  docId={detail.bill.id}
                  userId={userRef.current}
                  role={role}
                  onLoaded={(list) => {
                    const id = detail.bill.id;
                    const has = list.some((r) => r.status === 'OPEN');
                    // A void bill is never ADDED to the badges from its own remark list: a bill replaced by an
                    // edit shows its open remarks under the corrected bill (server list), so marking the void
                    // original "Pending" would show them twice. Removing a badge is always safe.
                    if (has && detail.bill.status !== 'POSTED') return;
                    setPending((old) => {
                      if (!old || old.has(id) === has) return old;
                      const next = new Set(old);
                      if (has) next.add(id);
                      else next.delete(id);
                      return next;
                    });
                  }}
                />
              </div>
            )}
            {detail.balance && (
              <HomeRow
                name="purchase-payments"
                title="Payments"
                userId={userRef.current || undefined}
                count={null}
                tone="neutral"
                summary={`Paid ${rupees(detail.balance.allocated_paise)} · Due ${rupees(detail.balance.outstanding_paise)}`}
                defaultOpen={!isPhoneScreen()}
              >
                <p data-testid="bill-balance">
                  Paid {rupees(detail.balance.allocated_paise)} · Returned{' '}
                  {rupees(detail.balance.returned_paise)} · Due{' '}
                  {rupees(detail.balance.outstanding_paise)}
                </p>
              </HomeRow>
            )}
            {detail.balance && detail.bill.status === 'POSTED' && (
              <div
                class={`bd-due${BigInt(detail.balance.outstanding_paise) > 0n ? '' : ' paid'}`}
                data-testid="balance-due"
              >
                <span>
                  {BigInt(detail.balance.outstanding_paise) > 0n ? 'Balance Due' : 'Fully paid'}
                </span>
                <strong class="num">{rupees(detail.balance.outstanding_paise)}</strong>
              </div>
            )}
            {billPhotos.length > 0 && (
              <div id="bill-photos" tabIndex={-1}>
                {billPhotos.map((path, i) => (
                  <BillDocumentPreview
                    key={`${detail.bill.id}:${path}`}
                    path={path}
                    name={`${detail.bill.bill_no || 'Purchase bill'}${i ? `-${i + 1}` : ''}.${path.endsWith('.pdf') ? 'pdf' : 'webp'}`}
                  />
                ))}
              </div>
            )}
            <h3 class="kit-section bd-items-title">Items</h3>
            <div class="record-list bd-items">
              {detail.lines.map((l) => {
                const x = extras?.lines.find((e) => e.lineNo === l.line_no);
                return (
                  <div class="purchase-line" key={l.id}>
                    <span>
                      <strong>{l.item_name_snapshot}</strong>
                      <small>
                        {formatQuantity(l.qty)} {l.unit_name_snapshot}
                        {otherPack(l, smallUnitOf(l.item_id))} × {rupees(l.unit_price_paise)}
                        {smallUnitPrice(
                          l,
                          smallUnitOf(l.item_id),
                          Number(detail.bill.discount_paise) !== 0 ||
                            Number(detail.bill.extra_charges_paise) !== 0,
                        )}
                        {x?.discountBp ? ` − ${percentText(x.discountBp)}% discount` : ''}
                        {x && x.gstBp !== null ? ` + ${percentText(x.gstBp)}% GST` : ''}
                      </small>
                    </span>
                    <strong>{rupees(l.line_total_paise)}</strong>
                  </div>
                );
              })}
            </div>
            {canPost && detail.bill.status === 'POSTED' && <BillExpiry lines={detail.lines} />}
            {!!extras?.charges.length && (
              <p data-testid="bill-charges">
                Extra charges:{' '}
                {extras.charges.map((c) => `${c.label} ${rupees(c.amountPaise)}`).join(' · ')}
              </p>
            )}
            <p class="bd-totals muted">
              Items {rupees(detail.bill.subtotal_paise)} · Discount{' '}
              {rupees(detail.bill.discount_paise)} · Extra {rupees(detail.bill.extra_charges_paise)}
              {roundOffLabel(detail.bill.round_off_paise) &&
                ` · ${roundOffLabel(detail.bill.round_off_paise)}`}
            </p>
            <div id="bill-void" tabIndex={-1} hidden={!voidShown}>
              {extras && detail.bill.status === 'POSTED' && extras.paymentType !== 'credit' && (
                <section class="void-paid" aria-label="Void bill">
                  {voidPaidAccess(role) ? (
                    <>
                      <label>
                        Reason for voiding
                        <input
                          value={voidReason}
                          readOnly={voidUnconfirmed}
                          disabled={voidBusy || detailLoading || !!detailError}
                          placeholder="e.g. entered twice"
                          onInput={(e) => setVoidReason(e.currentTarget.value)}
                        />
                      </label>
                      <button
                        type="button"
                        class="danger"
                        disabled={voidBusy || detailLoading || !!detailError || !voidReason.trim()}
                        onClick={() => void voidPaid(detail.bill.id)}
                      >
                        {voidBusy
                          ? 'Voiding…'
                          : voidUnconfirmed
                            ? 'Retry void (same request)'
                            : 'Void bill and its payment'}
                      </button>
                      <small class="muted">
                        Voids this {PAYMENT_LABEL[extras.paymentType]} bill, its stock and the{' '}
                        {PAYMENT_LABEL[extras.paymentType]} payment of{' '}
                        {rupees(detail.bill.total_paise)} together.
                      </small>
                    </>
                  ) : (
                    <p class="muted" data-testid="void-not-allowed">
                      Only the owner can void a {PAYMENT_LABEL[extras.paymentType]} bill, because it
                      also voids the supplier payment. Ask the owner.
                    </p>
                  )}
                  {voidNote && <p role="status">{voidNote}</p>}
                </section>
              )}
              {extras && detail.bill.status === 'POSTED' && extras.paymentType === 'credit' && (
                <>
                  {canPost ? (
                    <CreditVoidPanel
                      shopId={shop}
                      offlineCapable={canPost}
                      billId={detail.bill.id}
                      label={detail.bill.bill_no || 'this bill'}
                      scope={`${userRef.current}:${shop}`}
                      disabled={detailLoading || !!detailError}
                      blocked={voidBlocker(detail.balance)}
                      onVoided={(note) => {
                        void refresh();
                        void open(detail.bill.id, true).then(() => setCreditVoidNote(note));
                      }}
                    />
                  ) : (
                    <p class="muted" data-testid="void-not-allowed">
                      Only the owner or a manager can void a bill. Ask them.
                    </p>
                  )}
                </>
              )}
            </div>
            <nav class="context-actions" aria-label="Related">
              {canPost && detail.bill.status === 'POSTED' && (
                <a
                  class="button-link"
                  href={appRoute.purchases + '?new=1&repeat=' + encodeURIComponent(detail.bill.id)}
                >
                  Repeat into new draft
                </a>
              )}
              {detail.bill.party_id && canPost && (
                <>
                  <a
                    href={
                      appRoute.purchases +
                      '?new=1&supplier=' +
                      encodeURIComponent(detail.bill.party_id)
                    }
                  >
                    ⚡ New Bill – Same Party
                  </a>
                  <a
                    href={
                      appRoute.suppliers +
                      '?supplier=' +
                      encodeURIComponent(detail.bill.party_id) +
                      '&view=ledger'
                    }
                  >
                    Supplier ledger
                  </a>
                </>
              )}
              {canPost && detail.bill.status === 'POSTED' && (
                <a class="bd-return" href={appRoute.returns}>
                  ↩ Record Purchase Return
                </a>
              )}
            </nav>
          </section>
        )}
      </div>
    </main>
  );
}

/** " of 144 PC": the carton of this line, when it is not the item's own size (0108). */
function otherPack(
  l: { conv1_snapshot: number | null; unit_level: number },
  item: Item | null,
): string {
  const pack = Number(l.conv1_snapshot);
  return item?.unit2 && l.unit_level === 1 && pack > 0 && pack !== Number(item.conv1)
    ? ` of ${pack} ${item.unit2}`
    : '';
}

// #5: "10 Box × ₹87.00 · ₹8.70 per pcs" — cost per smallest unit from the posted line (display only).
// Owner, 19 Dec: from the line total, which already carries the line's discount and GST; only a
// bill-level discount or extra charge is not in it, and only then is that said.
/** The line's cost in every unit of the item other than the one it was bought in ("· ₹53.85 per Kg · ≈₹0.05
 * per Gms"), from the line total (so discount and GST are in it). */
function smallUnitPrice(
  l: { qty: string; base_qty?: string; line_total_paise: string; unit_name_snapshot: string },
  item: Item | null,
  billAdjusted: boolean,
): string {
  const qty = Number(l.qty);
  const base = Number(l.base_qty);
  if (!item || !(qty > 0) || !(base > 0)) return '';
  const perSmall = Number(l.line_total_paise) / base;
  const parts = unitChoices(item)
    .filter((u) => u.name !== l.unit_name_snapshot)
    .map((u) => {
      const per = perSmall * smallPer(item, u.level);
      return `${Number.isInteger(per) ? '' : '≈'}${rupees(Math.round(per))} per ${u.name}`;
    });
  if (!parts.length) {
    // Owner, 21 Dec: a one-unit item ("Matar 30kg", unit Bag) still shows a per-kg/l price worked out
    // from the pack size in its name.
    const size = packSizeFromName(item.name);
    if (!size) return '';
    const per = Number(l.line_total_paise) / (qty * size.qty);
    parts.push(`${Number.isInteger(per) ? '' : '≈'}${rupees(Math.round(per))} per ${size.unit}`);
  }
  return ` · ${parts.join(' · ')}${billAdjusted ? ' (before bill discount/extra)' : ''}`;
}

/** "Vande Bharat Matar 30kg" → 30 Kg; "Oil 500 ml" → 0.5 L. Null when the name gives no size. */
export function packSizeFromName(name: string): { qty: number; unit: 'Kg' | 'L' } | null {
  // "10g x 24", "2 x 500 ml", "1kg + 200g", "70g Pack of 12", "100g 24 pcs": the size of one piece is not the size of the pack, so no price is guessed.
  if (/\d\s*[a-z]*\s*[x×*+/]\s*\d|\bpack of\b|\d\s*(pcs?|pieces?|nos)\b/i.test(name)) return null;
  const m = /(\d+(?:\.\d+)?)\s*(kg|kgs|g|gm|gms|gram|grams|l|ltr|litre|liter|ml)\b/i.exec(name);
  if (!m) return null;
  const n = Number(m[1]);
  const u = m[2].toLowerCase();
  const small = u.startsWith('g') || u === 'ml';
  const qty = small ? n / 1000 : n;
  if (!(qty > 0)) return null;
  return { qty, unit: u.startsWith('k') || u.startsWith('g') ? 'Kg' : 'L' };
}
