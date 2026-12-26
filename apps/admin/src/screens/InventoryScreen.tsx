import { confirmNewPartyName, partyNamed, partyOffer } from '../lib/partyNames';
import { errorText } from '../lib/friendlyError';
import { purchaseBillTotals } from '@dsb-pro/core';
import { CameraScanner } from '../components/CameraScanner';
import { ItemsBrowser } from '../components/ItemsBrowser';
import { ItemSheet } from '../components/ItemSheet';
import { loadItemLookup } from '../lib/itemLookup';
import { UnitFields } from '../components/UnitFields';
import { ItemFixForm } from '../components/ItemFixForm';
import { ItemGroupBox } from '../components/ItemGroupBox';
import { isGroup, realItems, withGroupStock } from '../lib/itemGroups';
import { learnedUnits } from '../lib/unitLearning';
import { learnedPresets } from '../lib/unitExample';
import {
  describeItemUnits,
  ITEM_FIELD_LABELS,
  ITEM_UNITS_HINT,
  mappedItemMessage,
  newItemInput,
  newItemProblem,
  type NewItemFields,
} from '../lib/newItem';
import { PurchaseBillCards } from '../components/PurchaseBillCards';
import { savedAgo } from '../lib/savedAge';
import { UsualItems, type UsualLoad } from '../components/UsualItems';
import {
  cardsFromUsual,
  itemsOnBill,
  sameUnitAsLast,
  usualItems,
  type UsualItem,
} from '../lib/usualItems';
import {
  asksUnit,
  billFromCards,
  summarizeBill,
  cardDrafts,
  cardFromLine,
  cardsFromDraft,
  emptyCard,
  isBlankCard,
  lineUnitName,
  type BillCard,
} from '../lib/billCards';
import { useCartonSizes } from '../lib/cartonSizes';
import { SnapshotNote } from '../components/SnapshotNote';
import {
  peekSnapshot,
  putSnapshot,
  snapshotRefreshFailed,
  snapshotUserId,
} from '../lib/routeSnapshot';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  getShopBusinessDate,
  addItemBarcode,
  createItem,
  createParty,
  findItemByBarcode,
  onAuthStateChange,
  getPurchaseDetail,
  listPurchaseHistory,
  listSupplierPurchaseLines,
  type PurchaseRecord,
  importLegacyDsbMaster,
  listCurrentPrices,
  listItems,
  listParties,
  listStock,
  postPurchaseOutcome,
  postPurchaseV2Outcome,
  editPurchaseBillOutcome,
  getPurchaseBillVersion,
  plainEditRefusal,
  getPurchaseExtras,
  replaceItemImage,
  setItemPrice,
  PriceRefusedError,
  setItemMinStock,
  archiveMaster,
  getSupplierOutstanding,
  listArchivedItems,
  restoreItem,
  setItemTaxRate,
  type Item,
  type ItemPrice,
  type Party,
  type StockRow,
  type BillDocument,
  listSupplierBillsForDuplicateCheck,
  findSupplierBillDuplicates,
  postQuickPurchaseOutcome,
  QUICK_BILL_CHARGE,
  listAiDrafts,
  rejectAiDraft,
  updateItem,
  type ItemChanges,
  type ItemEdit,
  billDocumentPath,
} from '@dsb-pro/adapters';
import {
  buildLegacyDsbImportPlan,
  parseRupeesToPaise,
  type LegacyDsbImportPlan,
  type PurchasePaymentType,
} from '@dsb-pro/core';
import {
  NOTES_MAX,
  PAYMENT_LABEL,
  billTotals,
  chargeRowsFromExtra,
  chargeRowsFromPaise,
  emptyCharge,
  evaluateCharges,
  isV2Pending,
  parsePercentBp,
  pendingImages,
  percentText,
  postButtonText,
  pendingPurchaseSummary,
  retryPurchaseText,
  roundOffText,
  type ChargeRow,
  type PendingPurchase,
  type PendingPurchaseV2,
} from '../lib/billExtras';
import { repeatPurchase, rankedPurchaseParties } from '../lib/purchaseWorkflow';
import { takeParam } from '../lib/backClose';
import { readCatalogForScreen, markCatalogDirty, catalogDirtySince } from '../lib/catalogRead';
import { AiDraftsPanel } from '../components/AiDraftsPanel';
import {
  DuplicateBillSheet,
  type DuplicateAnswer,
  type EnteredBill,
  type SavedBill,
} from '../components/DuplicateBillSheet';
import { BatchPurchaseEntry } from '../components/BatchPurchaseEntry';
import { paperTotalCheck } from '../lib/quickBill';
import { shopContext } from '../lib/shopContext';
import {
  cacheOfflineSuppliers,
  findOfflineBarcode,
  getOfflineItems,
  getOfflineRuntimeIdentity,
  getOfflineStock,
  getOfflineSuppliers,
  getOfflineSuppliersSavedAt,
  getSyncedOfflineCatalog,
  listOfflineItems,
  queueItemOffline,
  queueBillChangeOffline,
  queuePurchaseOffline,
  runSyncNow,
  serverTime,
  type OfflineItemRecord,
  waitForOfflineRuntime,
  countUnsentWork,
  cartonPricesNow,
  saveSalePrices,
} from '../lib/offlineSync';
import { OfflinePurchasesPanel, queuedKnownBills } from '../components/OfflinePurchasesPanel';
import { paiseToDecimal, rupees } from '../lib/money';
import { dayText } from '../lib/dayText';
import {
  forgetPendingPrice,
  listPendingPrices,
  currentPriceFor,
  sendPendingPrice,
  unsureStatus,
  waitForPrice,
  type PendingPrice,
} from '../lib/pendingPrices';
import { compressItemImage } from '../lib/compressImage';
import { BillDocumentPreview } from '../components/BillDocumentPreview';
import { BillAttachmentEditor } from '../components/BillAttachmentEditor';
import { removeLocalDocument } from '../lib/billDocumentStore';
import { TaskTabs } from '../components/TaskTabs';
import { appRoute } from '../lib/paths';
import { route } from 'preact-router';
import { MISSING_PHOTOS } from '../lib/aiDraftPhoto';
import { openBillAfterPost, rememberOpenBillAfterPost } from '../lib/openBillPref';
import {
  editPaymentType,
  billNumber,
  comparedUnit,
  findDuplicateBills,
  mergeKnownBills,
  paymentNotKept,
  type DuplicateMatch,
  type KnownBill,
} from '../lib/duplicateBill';
import { useDirtyGuard } from '../lib/dirtyGuard';
import {
  ageText,
  currentPricePaise,
  isPermanentPriceError,
  priceChangedQuestion,
  listPricePlans,
  loadPricePlan,
  planKey,
  PLAN_MAX_AGE_MS,
  removePricePlan,
  salePricePlan,
  savePricePlan,
  updatePricePlan,
  writePriceList,
  type PlannedPriceWrite,
  type PriceLoad,
  type SizedPrice,
  type StoredPlan,
} from '../lib/billSalePrices';
import {
  clearPendingIntent,
  loadPendingIntent,
  savePendingIntent,
  type IntentLoad,
} from '../lib/pendingIntent';
import { offlineToday, shopToday as askToday, useNewDay } from '../lib/businessDay';

import {
  purchaseDraftPrefix,
  scanPurchaseDrafts,
  savePurchaseDraft,
  removePurchaseDraft,
  removePurchaseDrafts,
  staleDrafts,
  clearPurchaseDrafts,
  reopenPurchaseDraft,
  restorePurchaseDraft,
  hasTypedPurchaseInput,
  draftDocuments,
  draftVersion,
  unreferencedDocumentIds,
  type PurchaseDraft,
  type SavedPurchaseDraft,
} from '../lib/purchaseDraft';

const paise = (rupees: string) => parseRupeesToPaise(rupees || '0');

type InventorySnapshot = { items: Item[]; parties: Party[]; stock: StockRow[] };

// A sale price of a bill that was not written. failed: bill saved, write failed (Retry). check: found on
// this device after a reload, bill state unknown (check, then Retry). late: the bill confirmed more than a
// day after the price was entered (not written by itself; Retry). expired / refused: Discard only.
// An unsure "Set price" on screen. nowPaise: the server's current price when last checked; changed: that
// price is not the one the user saw before the change, so Retry needs an explicit "Replace".
type UnsurePrice = PendingPrice & { nowPaise?: number | null; changed?: boolean };
type PriceRetry = {
  key: string;
  shop: string;
  savedAt: number;
  write: PlannedPriceWrite;
  state: 'failed' | 'check' | 'late' | 'expired' | 'refused';
  message: string;
};
const OFFLINE_POST =
  "You're offline. Post saves this bill on this device and it syncs when you're back online. A new item is saved on this device and syncs before the bill. A bill edit opened while online is saved on this device and applied only if the bill is unchanged. Sale prices need a connection.";
const NEW_ITEM_OFFLINE =
  "You're offline. Only the owner or a manager can create a new item while offline; pick an existing item, or post this bill when you're back online.";
/** A new item saved on this device (not synced): usable on a bill, never in stock until it syncs. */
function queuedItemAsItem(r: OfflineItemRecord): Item {
  return {
    id: r.itemId,
    name: r.fields.name,
    sku: r.fields.sku ?? null,
    unit1: r.fields.unit1,
    unit2: r.fields.unit2 ?? null,
    unit3: r.fields.unit3 ?? null,
    conv1: r.fields.conv1 ?? null,
    conv2: r.fields.conv2 ?? null,
    tax_rate_bp: r.fields.taxRateBp ?? 0,
    min_stock: 0,
    image_path: null,
  };
}
const RETRYABLE = new Set<PriceRetry['state']>(['failed', 'check', 'late']);
const entryId = (key: string, clientId: string) => `${key}|${clientId}`;
/** An item's sale prices, those of its other carton sizes among them. */
const allSalePrices = async (shopId: string, itemId: string): Promise<SizedPrice[]> => {
  const [own, sizes] = await Promise.all([
    listCurrentPrices(itemId),
    cartonPricesNow(shopId, itemId),
  ]);
  return [...(own ?? []), ...sizes];
};
const sendSalePrices = (shopId: string, writes: PlannedPriceWrite[]) =>
  writePriceList(writes, (w) => saveSalePrices(shopId, w));
const sameEntry = (a: PriceRetry, b: PriceRetry) =>
  a.key === b.key && a.write.clientId === b.write.clientId;

export function InventoryScreen({
  purchaseOnly = false,
  purchaseContextActive = true,
  purchaseSupplierId = '',
  purchaseRepeatId = '',
  purchaseEditId = '',
  purchaseBatch: batchProp = false,
  purchaseDraftsView = '',
  onPurchasePosted,
}: {
  purchaseOnly?: boolean;
  purchaseContextActive?: boolean;
  purchaseSupplierId?: string;
  purchaseRepeatId?: string;
  /** 0066: open this posted bill in the entry card; saving corrects it (edit_purchase_bill). */
  purchaseEditId?: string;
  /** ⚡ Batch on the bill list: open batch entry straight away (old DSB had its own batch screen). */
  purchaseBatch?: boolean;
  /** Bills page → Draft bills / AI bills: the sheet shows only that drafts list; resuming opens the bill. */
  purchaseDraftsView?: '' | 'saved' | 'ai';
  onPurchasePosted?: () => void;
} = {}) {
  // Batch screen until a saved draft is resumed (it then opens in the normal bill form).
  const [batchLeft, setBatchLeft] = useState(false);
  useEffect(() => setBatchLeft(false), [batchProp]);
  useEffect(() => {
    const open = () => setBatchLeft(false);
    window.addEventListener('dsb-batch-open', open);
    return () => window.removeEventListener('dsb-batch-open', open);
  }, []);
  type View = 'items' | 'purchase' | 'suppliers' | 'advanced';
  const initial = new URLSearchParams(window.location.search).get('view');
  const [view, setView] = useState<View>(
    purchaseOnly
      ? 'purchase'
      : initial === 'purchase' || initial === 'suppliers' || initial === 'advanced'
        ? initial
        : 'items',
  );
  const [items, setItems] = useState<Item[]>([]);
  const [parties, setParties] = useState<Party[]>([]);
  const [stock, setStock] = useState<StockRow[]>([]);
  const [stockKnown, setStockKnown] = useState(false);
  const [membershipRole, setMembershipRole] = useState('');
  const [shopId, setShopId] = useState('');
  const [tenantId, setTenantId] = useState('');
  const [draftPrefix, setDraftPrefix] = useState('');
  const draftUser = useRef('');
  const [accountChanged, setAccountChanged] = useState(false);
  useEffect(
    () =>
      onAuthStateChange((session) => {
        if (draftUser.current && session?.user.id !== draftUser.current) {
          refreshGeneration.current++;
          setDraftPrefix('');
          setSavedDrafts([]);
          setAccountChanged(true);
        }
      }),
    [],
  );
  const draftWriter = useRef(crypto.randomUUID());
  const barcodeInput = useRef<HTMLInputElement>(null);
  const [savedDrafts, setSavedDrafts] = useState<SavedPurchaseDraft[]>([]);
  const [draftError, setDraftError] = useState('');
  const [unreadableDrafts, setUnreadableDrafts] = useState<string[]>([]);
  const [draftStatus, setDraftStatus] = useState('');
  const [draftTouched, setDraftTouched] = useState(false);
  // Bill photos/PDFs in order (≤10); the first is also the bill's document.
  const [billDocuments, setBillDocuments] = useState<BillDocument[]>([]);
  const [documentBusy, setDocumentBusy] = useState(false);
  const [documentSaveError, setDocumentSaveError] = useState('');
  // An upload, a picked file or a cancelled picker never takes away the notice that a page is missing.
  const keepMissing = (message: string) =>
    documentSaveError.startsWith(MISSING_PHOTOS)
      ? [documentSaveError.split('\n')[0], message].filter(Boolean).join('\n')
      : message;
  const [businessDate, setBusinessDate] = useState('');
  // The shop's own date, never changed by the purchase form or a resumed draft (limits batch entry dates).
  const [shopToday, setShopToday] = useState('');
  const [canSeePurchasePrices, setCanSeePurchasePrices] = useState(false);
  // Bill card "Sale prices" box: only roles that set_item_price accepts (MANAGE_MASTER_DATA).
  const [canSetSalePrices, setCanSetSalePrices] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  // Party chips mark suppliers with money owed (old DSB red dot). Display only; failures leave no dots.
  const [owedParties, setOwedParties] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!purchaseOnly || !shopId || !canSeePurchasePrices) return;
    let live = true;
    Promise.resolve()
      .then(() => getSupplierOutstanding(shopId))
      .then((rows) => {
        if (live)
          setOwedParties(
            new Set(rows.filter((r) => BigInt(r.netLedgerBalance) > 0n).map((r) => r.partyId)),
          );
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [purchaseOnly, shopId, canSeePurchasePrices]);
  const [saleUser, setSaleUser] = useState('');
  const saleEnabled = canSetSalePrices && !!saleUser;
  const [saleLoads, setSaleLoads] = useState<Record<string, PriceLoad>>({});
  const saleLoadsAsked = useRef(new Set<string>());
  const [salePriceGen, setSalePriceGen] = useState(0);
  const saleGenSeen = useRef(0);
  // This page's own key for its stored plans (a second window never touches them).
  const saleWindowId = useRef(crypto.randomUUID());
  // Sale prices of a posted bill that were not written; each can be retried with its own client id.
  const [priceRetries, setPriceRetries] = useState<PriceRetry[]>([]);
  const [priceRetryBusy, setPriceRetryBusy] = useState('');
  // Bills this page has sent: bill client id → its stored plan key (null = no prices to write).
  const ownPlans = useRef(new Map<string, string | null>());
  // Alerts discarded on this page (plan key | write id): never stored again by a write still running.
  const discarded = useRef(new Set<string>());
  // P06: the paper bill's total (paise) when this purchase started as a quick bill; checked before posting.
  const [purchaseExpectedTotal, setPurchaseExpectedTotal] = useState<string | undefined>(undefined);
  // ?item=<id> (from the item's price page) opens that item's details, where it can be archived.
  const [selected, setSelected] = useState(() => (purchaseOnly ? '' : takeParam('item')));
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  // &edit=1 (Edit item in a search result's sheet) opens with the edit forms showing. On the purchase form `edit` is
  // the bill being corrected: it must stay in the address, or a reload would open a blank new bill instead.
  const [startEditing, setStartEditing] = useState(
    () => !purchaseOnly && takeParam('edit') === '1',
  );
  const openItemSheet = (id: string) => {
    setStartEditing(false);
    // The last item's result must not appear inside this one's sheet.
    setMessage('');
    setError('');
    setSelected(id);
  };
  const [pricesLoading, setPricesLoading] = useState(false);
  const [pricesFailed, setPricesFailed] = useState(false);
  const [prices, setPrices] = useState<ItemPrice[]>([]);
  // Bill entry cards (old DSB layout): every item of the bill is editable at once. The posted lines are
  // derived from the cards by lib/billCards with the old add-line rules; a total is never silently rounded.
  const [purchaseCards, setPurchaseCards] = useState<BillCard[]>(() => [emptyCard()]);
  const [purchaseSupplier, setPurchaseSupplier] = useState('');
  const [purchaseBillNo, setPurchaseBillNo] = useState('');
  const [purchaseDiscount, setPurchaseDiscount] = useState('');
  // Named extra charges (old DSB "Extra Charges (Bill Level)", + Add Charge).
  const [purchaseCharges, setPurchaseCharges] = useState<ChargeRow[]>([]);
  const [purchasePaymentType, setPurchasePaymentType] = useState<PurchasePaymentType>('credit');
  const [purchaseNotes, setPurchaseNotes] = useState('');
  // Quick bill (mig 0094): the paper bill's total only; it posts to the supplier's ledger now, items later.
  const [quickTotal, setQuickTotal] = useState('');
  // Editing a quick bill: its locked total, checked like a paper total while items are added.
  const quickExpected = useRef<string | undefined>(undefined);
  // The discount a posted bill came with (edit, repeat): the server cannot tell which part of it is paise
  // rounding from typed line totals (billTotals), so the screen says to check it when lines change.
  const savedDiscount = useRef('');
  // Purchases are online-only (no outbox): Post waits for a connection; the draft keeps everything.
  const [online, setOnline] = useState(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  );
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  const [recentBills, setRecentBills] = useState<PurchaseRecord[]>([]);
  const [recentDetail, setRecentDetail] = useState<Awaited<
    ReturnType<typeof getPurchaseDetail>
  > | null>(null);
  // Latest rendered values, read after an await (repeat/tap-to-add) to drop a stale answer.
  const copyContextRef = useRef({ shopId, purchaseSupplier, recentDetail, purchaseCards });
  copyContextRef.current = { shopId, purchaseSupplier, recentDetail, purchaseCards };
  const contextApplied = useRef('');
  const contextNeedsReset = useRef(false);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  // Where the bill form's supplier list came from: the server, or the copy saved on this device.
  const [suppliersFrom, setSuppliersFrom] = useState<'' | 'server' | 'device'>('');
  // When the device supplier list in use was saved (null = unknown: saved by an older app version).
  const [suppliersSavedAt, setSuppliersSavedAt] = useState<string | null>(null);
  // The online supplier list has been saved on this device (what an offline bill form will use).
  const [suppliersSaved, setSuppliersSaved] = useState(false);
  // New items made on this device (offline). QUEUED ones join the bill-card list (not stock); a refused or
  // matched device item leaves it. A bill that uses a QUEUED item is always saved on the device (it syncs
  // after its item), even when online; a matched item is sent under the server's id.
  const [offlineItems, setOfflineItems] = useState<OfflineItemRecord[]>([]);
  useEffect(() => {
    if (!purchaseOnly) return;
    let live = true;
    const load = () =>
      void listOfflineItems()
        .then((rows) => {
          if (live) setOfflineItems(rows);
        })
        .catch(() => undefined);
    load();
    window.addEventListener('dsb-offline-items', load);
    window.addEventListener('dsb-sync-state', load);
    return () => {
      live = false;
      window.removeEventListener('dsb-offline-items', load);
      window.removeEventListener('dsb-sync-state', load);
    };
  }, [purchaseOnly, tenantId]);
  const queuedItemIds = useMemo(
    () => new Set(offlineItems.filter((r) => r.status === 'QUEUED').map((r) => r.itemId)),
    [offlineItems],
  );
  const mappedItemIds = useMemo(
    () =>
      new Map(
        offlineItems
          .filter((r) => r.status === 'SYNCED' && r.serverItemId && r.serverItemId !== r.itemId)
          .map((r) => [r.itemId, r.serverItemId!] as const),
      ),
    [offlineItems],
  );
  useEffect(() => {
    if (!purchaseOnly || !catalogLoaded) return;
    const gone = new Set(
      offlineItems
        .filter(
          (r) => r.status === 'REJECTED' || (r.status === 'SYNCED' && r.serverItemId !== r.itemId),
        )
        .map((r) => r.itemId),
    );
    setItems((now) => {
      const missing = offlineItems
        .filter((r) => r.status === 'QUEUED' && !now.some((i) => i.id === r.itemId))
        .map(queuedItemAsItem);
      const kept = now.filter((i) => !gone.has(i.id));
      if (!missing.length && kept.length === now.length) return now;
      return [...kept, ...missing].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    });
  }, [purchaseOnly, catalogLoaded, offlineItems, items]);
  const [snapshotAt, setSnapshotAt] = useState<number | null>(null);
  const [snapshotFailed, setSnapshotFailed] = useState(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  // An item created moments ago can still be missing from this phone's copy: the server is asked before it is called
  // unavailable.
  async function itemsWith(ids: string[]): Promise<Item[]> {
    const have = itemsRef.current;
    if (ids.every((id) => have.some((i) => i.id === id)) || navigator.onLine === false) return have;
    const all = await listItems().catch(() => null);
    if (!all) return have;
    serverAuthoritative.current = true;
    itemsRef.current = all;
    setItems(all);
    return all;
  }
  const partiesRef = useRef(parties);
  partiesRef.current = parties;
  const [contextBusy, setContextBusy] = useState(false);
  const [purchaseContextReady, setPurchaseContextReady] = useState(!purchaseOnly);
  const [purchaseClientId, setPurchaseClientId] = useState<string>(() => crypto.randomUUID());
  // AI Entries: the AI's reading notes for the bill being checked (kept in its own saved snapshot, never posted).
  const aiNoteForBill = savedDrafts.find(
    (d) => d.draft.clientId === purchaseClientId && d.draft.aiNote,
  )?.draft.aiNote;
  // The supplier name written on that bill: shown (and one tap to add) while no supplier is chosen.
  const supplierOnBill = savedDrafts.find(
    (d) => d.draft.clientId === purchaseClientId && d.draft.supplierText,
  )?.draft.supplierText;
  // The total written on that bill, compared with the items: a misread line shows up here, not in the ledger.
  const printedTotal = savedDrafts.find(
    (d) => d.draft.clientId === purchaseClientId && d.draft.printedTotalPaise !== undefined,
  )?.draft.printedTotalPaise;
  const [addingSupplier, setAddingSupplier] = useState(false);
  const addingSupplierRef = useRef(false);
  const purchaseClientRef = useRef(purchaseClientId);
  purchaseClientRef.current = purchaseClientId;
  // A quick bill total belongs to its entry. Left in the form it would be posted as the next bill's.
  useLayoutEffect(() => setQuickTotal(''), [purchaseClientId]);
  // After a failure whose outcome is unknown (offline/server), the bill may already be posted. The
  // form stays frozen so a retry resends the SAME request id and payload; the server returns the
  // stored bill if it was committed (and refuses a changed payload).
  const [purchaseLocked, setPurchaseLocked] = useState(false);
  const purchaseLockedRef = useRef(purchaseLocked);
  // A purchase waiting for confirmation needs the normal form (its Retry button): batch steps aside.
  const purchaseBatch = batchProp && !batchLeft && !purchaseLocked;
  purchaseLockedRef.current = purchaseLocked;
  useEffect(() => {
    if (purchaseLocked) setView('purchase');
  }, [purchaseLocked]);
  const lockedPurchase = useRef<PendingPurchase | null>(null);
  // Survives a reload: stored BEFORE the first send (V002 VF-005), so an unconfirmed purchase is
  // retried as the same request, never re-entered. Unreadable storage blocks new purchases.
  // v1 entries (stored by the previous version) and v2 entries live under different names, so an older
  // app version never finds a v2 request and resends it through post_purchase without its charges, GST
  // and payment. This version reads both, v1 first.
  // Bill edits (0066) live under a third name that older versions never read (they would post it as new).
  const pendingKey = (shop: string, v2: boolean, edit = false) =>
    edit
      ? `dsb-pending-purchase-edit:${shop}`
      : v2
        ? `dsb-pending-purchase-v2:${shop}`
        : `dsb-pending-purchase:${shop}`;
  const isEditPending = (request: PendingPurchase) =>
    isV2Pending(request) && Boolean(request.editOf);
  const pendingKeyFor = (request: PendingPurchase) =>
    pendingKey(request.shopId, isV2Pending(request), isEditPending(request));
  const allPendingKeys = (shop: string) => [
    pendingKey(shop, false),
    pendingKey(shop, true),
    pendingKey(shop, true, true),
  ];
  const loadPending = (shop: string): IntentLoad<PendingPurchase> => {
    let last: IntentLoad<PendingPurchase> = { ok: true, value: null };
    for (const key of allPendingKeys(shop)) {
      last = loadPendingIntent<PendingPurchase>(key);
      if (!last.ok || last.value) return last;
    }
    return last;
  };
  // The posted bill this form corrects ('' = a new bill). Never autosaved as a draft: a restored draft would
  // post as a new bill next to the original.
  const [purchaseEditOf, setPurchaseEditOf] = useState('');
  const [purchaseEditLabel, setPurchaseEditLabel] = useState('');
  // A stored edit request (e.g. after a reload) is an edit even when this form did not open it.
  const lockedEditOf =
    purchaseLocked && lockedPurchase.current && isV2Pending(lockedPurchase.current)
      ? (lockedPurchase.current.editOf ?? '')
      : '';
  const [purchaseStorageBlocked, setPurchaseStorageBlocked] = useState('');
  useEffect(() => {
    if (!shopId) return;
    const saved = loadPending(shopId);
    if (!saved.ok) {
      setPurchaseStorageBlocked(saved.message);
    } else if (saved.value) {
      lockedPurchase.current = saved.value;
      setPurchaseLocked(true);
    }
  }, [shopId]);
  const [purchaseBusy, setPurchaseBusy] = useState(false);
  const purchaseBusyRef = useRef(purchaseBusy);
  purchaseBusyRef.current = purchaseBusy;
  // Old-draft discard never offers the draft of this window's purchase or of a purchase awaiting
  // confirmation (its pending request id), so an unconfirmed bill's editable copy is never removed.
  function discardableDrafts() {
    const ids = shopId
      ? allPendingKeys(shopId).map((key) => {
          const p = loadPendingIntent<PendingPurchase>(key);
          return p.ok ? p.value?.clientId : undefined;
        })
      : [];
    return staleDrafts(
      savedDrafts.filter(
        (s) =>
          s.draft.clientId !== purchaseClientId &&
          !ids.includes(s.draft.clientId) &&
          // A quick bill is the only record of a paper bill not yet entered; never swept with old drafts.
          !s.draft.expectedTotalPaise,
      ),
      Date.now(),
      30,
    );
  }
  const [legacyPlan, setLegacyPlan] = useState<LegacyDsbImportPlan | null>(null);
  const [legacyFileName, setLegacyFileName] = useState('');
  const [legacyClientId, setLegacyClientId] = useState(() => crypto.randomUUID());
  const [legacyBusy, setLegacyBusy] = useState(false);
  const [message, setMessage] = useState('');
  // "Set price" writes recorded on this device whose answer this screen never saw (left mid-request).
  const [unsurePrices, setUnsurePrices] = useState<UnsurePrice[]>([]);
  const [priceSaving, setPriceSaving] = useState(false);
  const [error, setError] = useState('');
  const refreshGeneration = useRef(0);
  // After any server read (first load fallback, or a read that follows our own write) the screen's list is
  // authoritative; a later device-cache pass must not replace it with possibly older rows.
  const serverAuthoritative = useRef(false);
  const listLoaded = useRef(false);
  async function refresh(fresh = false) {
    const generation = ++refreshGeneration.current;
    // SP2b: the stock screen (not purchase entry) shows this tab's last lists at once, display only, then
    // refreshes. Never after one of our own writes that the saved copy may lack, and it never marks the
    // catalogue as loaded, so purchase drafts and repeats still wait for the fresh read.
    const userId = await snapshotUserId();
    if (!fresh && !purchaseOnly && generation === 1) {
      const snap = peekSnapshot<InventorySnapshot>('inventory', userId);
      if (snap && snap.at >= catalogDirtySince() && generation === refreshGeneration.current) {
        setItems(snap.value.items);
        setParties(snap.value.parties);
        setStock(snap.value.stock);
        setStockKnown(true);
        setSnapshotAt(snap.at);
      } else {
        // Nothing kept from this visit (the app was just opened): show the list saved on the device at once.
        // The full read below still replaces it, so an item made a moment ago is never missing for long.
        void loadItemLookup().then((saved) => {
          if (!saved || saved.userId !== userId || generation !== refreshGeneration.current) return;
          if (listLoaded.current) return;
          setItems(saved.items as unknown as Item[]);
          setStock(
            [...saved.stock].map(([item_id, qty_base]) => ({
              tenant_id: saved.tenantId,
              shop_id: saved.shopId,
              item_id,
              qty_base,
            })),
          );
          setStockKnown(true);
          setSnapshotAt(saved.at);
        });
      }
    }
    if (fresh) {
      // Called right after one of our own writes: the device copy lacks it until a later cycle.
      serverAuthoritative.current = true;
      markCatalogDirty();
      shopContext.invalidate();
    }
    // Offline purchases: opened without a connection (e.g. after a restart), the bill form works from the
    // device copy: catalog and stock from the sync cache, suppliers saved on the last online load.
    if (purchaseOnly && !fresh && typeof navigator !== 'undefined' && navigator.onLine === false) {
      await refreshFromDevice(generation);
      return;
    }
    const { membership, session, shopId: shop } = await shopContext.get();
    if (generation !== refreshGeneration.current) return;
    setTenantId(membership.tenantId);
    setShopId(shop);
    setCanSeePurchasePrices(['owner', 'manager', 'accountant'].includes(membership.role));
    setCanSetSalePrices(['owner', 'manager'].includes(membership.role));
    setIsOwner(membership.role === 'owner');
    setMembershipRole(membership.role);
    setSaleUser(session.user.id);
    if (['owner', 'manager'].includes(membership.role)) {
      draftUser.current = session.user.id;
      setDraftPrefix(purchaseDraftPrefix(session.user.id, shop));
    }
    const [catalog, p, s, d] = await Promise.all([
      fresh
        ? listItems().then((rows) => ({ source: 'server' as const, items: rows }))
        : readCatalogForScreen<Item>({
            device: async () => {
              const device = await getSyncedOfflineCatalog({ notBefore: catalogDirtySince() });
              if (!device) return null;
              // Rows must belong to the user and tenant this screen is acting for.
              if (device.tenantId !== membership.tenantId || device.userId !== session.user.id)
                return null;
              catalogKey.current = device.key;
              return device.items as unknown as Item[];
            },
            server: listItems,
          }),
      listParties(),
      listStock(shop),
      shopContext.businessDate(shop),
    ]);
    if (generation !== refreshGeneration.current) return;
    if (catalog.source === 'server') serverAuthoritative.current = true;
    listLoaded.current = true;
    setItems(catalog.items);
    setParties(p);
    setSuppliersFrom('server');
    if (purchaseOnly)
      void cacheOfflineSuppliers(p.map((x) => ({ id: x.id, name: x.name })))
        .then((saved) => {
          if (saved && generation === refreshGeneration.current) setSuppliersSaved(true);
        })
        .catch(() => undefined);
    setStock(s);
    setStockKnown(true);
    setSnapshotAt(null);
    if (!purchaseOnly && session.user.id === userId)
      putSnapshot<InventorySnapshot>('inventory', userId, shop, {
        items: catalog.items,
        parties: p,
        stock: s,
      });
    setCatalogLoaded(true);
    setBusinessDate((value) => value || d);
    setShopToday(d);
  }
  async function refreshFromDevice(generation: number) {
    await waitForOfflineRuntime(10000);
    const identity = getOfflineRuntimeIdentity();
    if (!identity)
      throw new Error('This device has no saved shop data yet. Connect once to load it.');
    if (generation !== refreshGeneration.current) return;
    setTenantId(identity.tenantId);
    setShopId(identity.shopId);
    setCanSeePurchasePrices(['owner', 'manager', 'accountant'].includes(identity.role));
    setCanSetSalePrices(['owner', 'manager'].includes(identity.role));
    setIsOwner(identity.role === 'owner');
    setSaleUser(identity.userId);
    if (['owner', 'manager'].includes(identity.role)) {
      draftUser.current = identity.userId;
      setDraftPrefix(purchaseDraftPrefix(identity.userId, identity.shopId));
    }
    const device = await getSyncedOfflineCatalog();
    const catalogItems = (device?.items ?? (await getOfflineItems())) as unknown as Item[];
    const suppliers = (await getOfflineSuppliers<{ id: string; name: string }>()) ?? [];
    const savedAt = await getOfflineSuppliersSavedAt().catch(() => null);
    const stockRows = await getOfflineStock(identity.shopId);
    const d = await offlineToday();
    if (generation !== refreshGeneration.current) return;
    setItems(catalogItems);
    setParties(suppliers.map((x) => ({ phone: null, gstin: null, ...x })));
    setSuppliersFrom('device');
    setSuppliersSavedAt(savedAt);
    setStock(
      stockRows.map((r) => ({
        tenant_id: r.tenant_id,
        shop_id: r.shop_id,
        item_id: r.item_id,
        qty_base: r.qty_base,
      })),
    );
    setSnapshotAt(null);
    setCatalogLoaded(true);
    setBusinessDate((value) => value || d);
    setShopToday(d);
    if (!suppliers.length)
      setMessage(
        'Offline: this device has no saved supplier list yet, so bills can be saved without a supplier only (Credit). Open Purchases once online to save it.',
      );
  }
  const catalogKey = useRef('');
  // Purchases: the connection dropped before the online load finished (it may fail or simply never
  // answer). Load the device copy (saved suppliers, catalog, stock) instead of leaving the bill form
  // disabled; the newer refresh generation makes any late online answer be ignored.
  const wasOnline = useRef(online);
  useEffect(() => {
    const dropped = wasOnline.current && !online;
    wasOnline.current = online;
    if (!dropped || !purchaseOnly || catalogLoaded) return;
    void refresh().catch((e) => setError(errorText(e)));
  }, [online, purchaseOnly, catalogLoaded]);
  // Signal but no answer: after 3 s the form opens from the device copy too, if this phone has one, and works as
  // offline (the bill is saved here and synced) until the server answers.
  useEffect(() => {
    if (!purchaseOnly || catalogLoaded || !online) return;
    let live = true;
    const timer = setTimeout(() => {
      void (async () => {
        await waitForOfflineRuntime(10000);
        if (!(await getOfflineSuppliers()) || !live) return;
        await refreshFromDevice(++refreshGeneration.current);
        setError('');
        setOnline(false);
      })()
        .catch(() => refresh())
        .catch((e) => setError(errorText(e)));
    }, 3000);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [online, purchaseOnly, catalogLoaded]);
  useEffect(() => {
    if (online || !purchaseOnly || !shopId) return;
    const answered = (day: string) => {
      if (!navigator.onLine) return;
      setShopToday(day); // the phone's own clock dated the form until now
      setOnline(true);
      const generation = refreshGeneration.current;
      void runSyncNow()
        .then(() => getSyncedOfflineCatalog())
        .then((device) => {
          if (!device || generation !== refreshGeneration.current) return;
          // An item created a moment ago can be missing from the copy just read: it stays.
          const read = device.items as unknown as Item[];
          setItems((now) => [...read, ...now.filter((i) => !read.some((r) => r.id === i.id))]);
        })
        .catch(() => undefined);
    };
    const ask = () => {
      if (navigator.onLine) void getShopBusinessDate(shopId).then(answered, () => undefined);
    };
    ask();
    const timer = setInterval(ask, 10_000);
    return () => clearInterval(timer);
  }, [online, purchaseOnly, shopId]);
  // Back online while the bill form uses the device supplier list: re-read it from the server (archived
  // suppliers drop out, new ones appear) and drop the offline label. Only suppliers are replaced, so the
  // items list (incl. new items still queued on this device) and the bill being typed are untouched.
  const suppliersFromRef = useRef(suppliersFrom);
  suppliersFromRef.current = suppliersFrom;
  useEffect(() => {
    if (!online || suppliersFrom !== 'device') return;
    let stale = false;
    void listParties()
      .then((p) => {
        if (stale || suppliersFromRef.current !== 'device') return;
        setParties(p);
        setSuppliersFrom('server');
        setSuppliersSavedAt(null);
        if (purchaseOnly)
          void cacheOfflineSuppliers(p.map((x) => ({ id: x.id, name: x.name })))
            .then((saved) => {
              if (saved && !stale) setSuppliersSaved(true);
            })
            .catch(() => undefined);
      })
      .catch(() => undefined); // still unreachable: keep the device list and its label
    return () => {
      stale = true;
    };
  }, [online, suppliersFrom, purchaseOnly]);
  useEffect(() => {
    let stopped = false;
    const load = refresh();
    const mine = refreshGeneration.current;
    void load
      .then(async () => {
        // Opened from the device copy: pick up changes from other devices with one incremental sync cycle
        // (a few small requests) instead of re-downloading the catalog. Display only.
        if (stopped || serverAuthoritative.current || !catalogKey.current) return;
        await runSyncNow().catch(() => undefined);
        if (stopped) return;
        const device = await getSyncedOfflineCatalog({ notBefore: catalogDirtySince() });
        if (stopped || serverAuthoritative.current || !device || device.key !== catalogKey.current)
          return;
        setItems(device.items as unknown as Item[]);
      })
      .catch((e) => {
        // Purchases lost the connection mid-load, or got no answer: the device copy is loaded instead (above).
        if (purchaseOnly && (navigator.onLine === false || mine !== refreshGeneration.current))
          return;
        snapshotRefreshFailed('inventory', e);
        setSnapshotFailed(true);
        setError(errorText(e));
      });
    return () => {
      stopped = true;
      refreshGeneration.current++;
    };
  }, []);
  useEffect(() => {
    if (!selected) {
      setPricesLoading(false);
      setPrices([]);
      return;
    }
    let cancelled = false;
    setPricesLoading(true);
    setPricesFailed(false);
    setPrices([]);
    void listCurrentPrices(selected)
      .then((value) => {
        if (!cancelled) {
          setPrices(value);
          setPricesLoading(false);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setError(errorText(e));
          setPricesFailed(true);
          setPricesLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selected]);
  useEffect(() => {
    if (!shopId || !purchaseOnly) return;
    let active = true;
    void listPurchaseHistory(shopId)
      .then((b) => {
        if (active) setRecentBills(b);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [shopId, purchaseOnly]);
  useEffect(() => {
    setRecentDetail(null);
    if (!shopId || !purchaseSupplier || !purchaseOnly) return;
    const latest = recentBills.find(
      (b) => b.party_id === purchaseSupplier && b.status === 'POSTED',
    );
    if (!latest) return;
    let active = true;
    void getPurchaseDetail(shopId, latest.id)
      .then((d) => {
        if (active) setRecentDetail(d);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [shopId, purchaseSupplier, recentBills, purchaseOnly]);
  // Usual items from the chosen supplier (distinct items of its posted bills, most bought first). The
  // list is keyed by shop and supplier: an answer for another supplier is dropped, and adding checks the
  // key against the current supplier again, so a supplier switch mid-read adds nothing.
  const purchaseCardsRef = useRef(purchaseCards);
  purchaseCardsRef.current = purchaseCards;
  const usualKey = shopId && purchaseSupplier ? `${shopId}:${purchaseSupplier}` : '';
  const [usual, setUsual] = useState<{ key: string; load: UsualLoad } | null>(null);
  const [usualOpen, setUsualOpen] = useState(false);
  const [usualReload, setUsualReload] = useState(0);
  useEffect(() => {
    if (!purchaseOnly || !usualKey || !canSeePurchasePrices) {
      setUsual(null);
      return;
    }
    const key = usualKey;
    const [shop, party] = [shopId, purchaseSupplier];
    let active = true;
    setUsual((u) =>
      u?.key === key && u.load.state === 'ok' ? u : { key, load: { state: 'loading' } },
    );
    // Through a promise, so an unavailable read becomes a "could not be read" note, never a crash.
    void Promise.resolve()
      .then(() => listSupplierPurchaseLines(shop, party))
      .then((lines) => {
        if (active) setUsual({ key, load: { state: 'ok', rows: usualItems(lines) } });
      })
      .catch((e) => {
        if (active)
          setUsual({
            key,
            load: { state: 'failed', message: errorText(e) },
          });
      });
    return () => {
      active = false;
    };
  }, [usualKey, purchaseOnly, recentBills, usualReload, canSeePurchasePrices]);
  // A new supplier on an empty bill opens its usual items: picking from them is the fast way in.
  useEffect(() => {
    setUsualOpen(!!usualKey && purchaseCardsRef.current.every((c) => isBlankCard(c)));
  }, [usualKey]);
  // Once the bill has an item the list folds away (its toggle reopens it), leaving room for the rows.
  const billStarted = purchaseCards.some((c) => !isBlankCard(c));
  // The day the date field got by itself. A blank form still on it follows the shop's day; a typed date stays, and
  // a bill already begun keeps its date until it is posted and the form is blank again.
  const ownDay = useRef('');
  useNewDay(shopId, shopToday, setShopToday);
  useEffect(() => {
    ownDay.current ||= shopToday;
    if (billStarted || draftTouched || purchaseEditOf || ownDay.current === shopToday) return;
    const was = ownDay.current;
    ownDay.current = shopToday;
    setBusinessDate((date) => (date === was ? shopToday : date));
  }, [shopToday, billStarted, draftTouched, purchaseEditOf]);
  useEffect(() => {
    if (billStarted) setUsualOpen(false);
  }, [billStarted]);
  const usualRows = usual?.key === usualKey && usual.load.state === 'ok' ? usual.load.rows : null;
  // The last line of this item from this supplier, only while its unit is unchanged on the item.
  const lastLine = (item: Item) => {
    const row = usualRows?.find((r) => r.itemId === item.id);
    return row && sameUnitAsLast(item, row) ? row : undefined;
  };
  // Read again after every bill: it may have brought a new size, or used up an old one.
  const cartons = useCartonSizes(shopId, `${purchaseClientId}:${stockKnown}`);
  const [focusCard, setFocusCard] = useState('');
  function addUsualItems(key: string, rows: UsualItem[]) {
    const now = copyContextRef.current;
    if (!now.shopId || `${now.shopId}:${now.purchaseSupplier}` !== key) {
      setMessage('Supplier changed — nothing added.');
      return;
    }
    // Built from the cards as last rendered (a click handler always sees the latest render), and
    // set as a whole, so the message and focus describe exactly the rows that were added.
    const current = purchaseCardsRef.current;
    const { cards, skipped } = cardsFromUsual(
      rows,
      itemsRef.current,
      itemsOnBill(current),
      canSeePurchasePrices,
    );
    if (cards.length) {
      const base =
        current.length && isBlankCard(current[current.length - 1]!)
          ? current.slice(0, -1)
          : current;
      setPurchaseCards([...base, ...cards]);
      setDraftTouched(true);
      setFocusCard(`${cards[0]!.key}|qty`);
      setUsualOpen(false);
    }
    const withRate = cards.some((c) => c.suggested);
    setMessage(
      (cards.length
        ? `Added ${cards.length} item${cards.length === 1 ? '' : 's'}. Type each quantity${withRate ? '; a rate filled in is the last one paid — check it' : ''}.`
        : 'Nothing added.') +
        (skipped.length ? ` Not in the item list any more: ${skipped.join(', ')}.` : ''),
    );
  }
  // "+ Add item" in the bill bar: a new empty row at the end, its item name focused.
  function addItemRow() {
    // A last row that is still empty is used, not followed by another empty one.
    const last = purchaseCards[purchaseCards.length - 1];
    if (last && isBlankCard(last)) {
      document
        .querySelector<HTMLInputElement>(
          `.bill-items [data-card="${last.key}"] [data-field="name"]`,
        )
        ?.focus();
      setFocusCard(`${last.key}|name`);
      return;
    }
    const card = emptyCard();
    setPurchaseCards((c) => [...c, card]);
    setDraftTouched(true);
    setFocusCard(`${card.key}|name`);
  }
  // Owner, 18 Dec: a new bill starts with no supplier (the last one was auto-filled and got posted to the
  // wrong party). The supplier chips stay one tap away.
  useEffect(() => {
    const intent = purchaseSupplierId + ':' + purchaseRepeatId + ':' + purchaseEditId;
    if (
      (!purchaseContextActive || intent !== contextApplied.current) &&
      contextNeedsReset.current
    ) {
      contextApplied.current = '';
      contextNeedsReset.current = false;
    }
    if (
      !purchaseOnly ||
      !purchaseContextActive ||
      !shopId ||
      !catalogLoaded ||
      contextNeedsReset.current
    )
      return;
    if (contextApplied.current === intent) return;
    if (lockedPurchase.current || purchaseStorageBlocked) {
      setError('Resolve the pending purchase before starting or repeating another bill.');
      return;
    }
    contextApplied.current = intent;
    if (
      (billDocuments.length ||
        draftTouched ||
        purchaseCards.some((c) => !isBlankCard(c)) ||
        purchaseBillNo ||
        purchaseDiscount ||
        purchaseNotes.trim() ||
        purchaseCharges.length) &&
      !confirm('Replace this unfinished purchase with the selected new draft?')
    ) {
      contextNeedsReset.current = true;
      setPurchaseContextReady(true);
      return;
    }
    let active = true;
    let completed = false;
    setPurchaseContextReady(false);
    setContextBusy(true);
    void (async () => {
      try {
        const newDate = await askToday(shopId, shopToday);
        if (!active) return;
        // Edit (0066) opens the posted bill exactly as entered (supplier, bill no., date, payment type, notes
        // too); Repeat copies only the items into a new bill dated today.
        const sourceId = purchaseEditId || purchaseRepeatId;
        let edit: {
          id: string;
          label: string;
          billNo: string;
          date: string;
          type: PurchasePaymentType;
          notes: string;
        } | null = null;
        if (sourceId) {
          const d = await getPurchaseDetail(shopId, sourceId);
          const known = await itemsWith(d.lines.map((l) => l.item_id));
          if (!active) return;
          const cart = repeatPurchase(d.bill, d.lines, known, !!purchaseEditId);
          if (!active) return;
          if (d.bill.party_id && !partiesRef.current.some((p) => p.id === d.bill.party_id))
            throw new Error('The original supplier is unavailable. Start a new purchase manually.');
          // Named charges and per-item discount/GST of a v2 bill are copied; an older bill's single
          // extra amount becomes one row. If the extras cannot be read, the repeat stops: copying the
          // items without their discount/GST would silently change what the bill costs.
          let charges = chargeRowsFromExtra(
            Number(d.bill.extra_charges_paise) ? paiseToDecimal(d.bill.extra_charges_paise) : '',
          );
          const extras = await getPurchaseExtras(shopId, sourceId);
          if (!active) return;
          if (extras.charges.length) charges = chargeRowsFromPaise(extras.charges);
          // A quick bill (mig 0094) has no items yet: its 'Items pending' charge is not a real charge. Adding
          // items sets the real total (mig 0095); the old total is only a paper-total warning.
          const quick =
            !d.lines.length && extras.charges.some((c) => c.label === QUICK_BILL_CHARGE);
          if (quick) {
            charges = chargeRowsFromPaise(
              extras.charges.filter((c) => c.label !== QUICK_BILL_CHARGE),
            );
            if (purchaseEditId) quickExpected.current = String(d.bill.total_paise);
          }
          const cards = cart.map((line, i) => {
            const x = extras.lines.find((e) => e.lineNo === d.lines[i]?.line_no);
            return cardFromLine(x ? { ...line, discountBp: x.discountBp, gstBp: x.gstBp } : line);
          });
          setPurchaseSupplier(d.bill.party_id || '');
          setPurchaseCards(cards.length ? cards : [emptyCard()]);
          setPurchaseDiscount(paiseToDecimal(d.bill.discount_paise));
          savedDiscount.current =
            Number(d.bill.discount_paise) > 0 ? paiseToDecimal(d.bill.discount_paise) : '';
          setPurchaseCharges(charges);
          const label = d.bill.bill_no || d.bill.id.slice(0, 8);
          if (purchaseEditId) {
            // The version the offline edit is checked against (mig 0072); null when it cannot be read.
            editVersion.current =
              typeof navigator !== 'undefined' && navigator.onLine === false
                ? null
                : await getPurchaseBillVersion(d.bill.id);
            if (!active) return;
            edit = {
              id: d.bill.id,
              label,
              billNo: d.bill.bill_no ?? '',
              date: d.bill.business_date,
              type: editPaymentType(extras),
              notes: extras.notes ?? '',
            };
            setMessage(
              `Editing bill ${label} (${d.bill.business_date}). Change the items and save: the corrected bill replaces the original in one step.`,
            );
          } else {
            setMessage(
              `Draft repeated from ${label} (${d.bill.business_date}). Historical costs and adjustments copied — review them. This is a new purchase, not posted yet.`,
            );
          }
        } else {
          if (purchaseSupplierId && !partiesRef.current.some((p) => p.id === purchaseSupplierId))
            throw new Error('Supplier is unavailable.');
          setPurchaseSupplier(purchaseSupplierId);
          setPurchaseCards([emptyCard()]);
          setPurchaseDiscount('');
          setPurchaseCharges([]);
        }
        setPurchasePaymentType(edit?.type ?? 'credit');
        setPurchaseNotes(edit?.notes ?? '');
        setBusinessDate(edit?.date ?? newDate);
        setPurchaseExpectedTotal(quickExpected.current);
        quickExpected.current = undefined;
        setPurchaseBillNo(edit?.billNo ?? '');
        setBillDocuments([]);
        setDocumentBusy(false);
        setDocumentSaveError('');
        setPurchaseEditOf(edit?.id ?? '');
        setPurchaseEditLabel(edit?.label ?? '');
        const nextClientId = crypto.randomUUID();
        // A deliberate repeat legitimately has the same total: only its bill number is checked.
        repeatedClientId.current = purchaseRepeatId ? nextClientId : null;
        setPurchaseClientId(nextClientId);
        completed = true;
      } catch (e) {
        if (active) {
          setError(errorText(e));
          contextNeedsReset.current = true;
        }
      } finally {
        if (active) {
          setContextBusy(false);
          setPurchaseContextReady(true);
        }
      }
    })();
    return () => {
      active = false;
      if (!completed) contextApplied.current = '';
      setContextBusy(false);
    };
  }, [
    shopId,
    catalogLoaded,
    purchaseSupplierId,
    purchaseRepeatId,
    purchaseEditId,
    purchaseOnly,
    purchaseContextActive,
    purchaseLocked,
    purchaseStorageBlocked,
  ]);
  function refreshDrafts() {
    if (!draftPrefix) return;
    try {
      const scan = scanPurchaseDrafts(draftPrefix);
      setSavedDrafts(scan.drafts);
      setUnreadableDrafts(scan.unreadable);
      setDraftError('');
    } catch (e) {
      setDraftError(`Draft recovery unavailable: ${errorText(e)}. Existing drafts have been kept.`);
    }
  }
  useEffect(() => {
    if (!draftPrefix) return;
    refreshDrafts();
    const changed = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(draftPrefix)) refreshDrafts();
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, [draftPrefix]);
  const purchaseBill = useMemo(() => billFromCards(purchaseCards), [purchaseCards]);
  const billSummary = summarizeBill(purchaseBill, purchaseCards.length);
  // Jumps to the first row that is not in the total, so it is never left unseen.
  function showFirstNotReady() {
    const card = purchaseCards[billSummary.firstNotReady];
    if (!card) return;
    const row = document.querySelector<HTMLElement>(`.bill-items [data-card="${card.key}"]`);
    row?.scrollIntoView?.({ block: 'center' });
    setFocusCard(`${card.key}|name`);
  }
  // Current sale prices of the items on the cards (and of retry alerts), read once per item and read
  // again after any price write, so "unchanged" is judged against fresh prices.
  const saleItemIds = saleEnabled
    ? [
        ...new Set([
          ...purchaseCards.flatMap((c) => (c.item ? [c.item.id] : [])),
          ...priceRetries.map((r) => r.write.itemId),
        ]),
      ]
        .sort()
        .join(',')
    : '';
  useEffect(() => {
    if (!saleItemIds) return;
    if (saleGenSeen.current !== salePriceGen) {
      saleGenSeen.current = salePriceGen;
      saleLoadsAsked.current.clear();
    }
    const gen = salePriceGen;
    for (const id of saleItemIds.split(',')) {
      if (saleLoadsAsked.current.has(id)) continue;
      saleLoadsAsked.current.add(id);
      setSaleLoads((l) => ({ ...l, [id]: { state: 'loading' } }));
      const settle = (load: PriceLoad) => {
        if (saleGenSeen.current === gen) setSaleLoads((l) => ({ ...l, [id]: load }));
      };
      void Promise.resolve()
        .then(() => allSalePrices(shopId, id))
        .then(
          (prices) => settle({ state: 'ok', prices }),
          () => settle({ state: 'failed' }),
        );
    }
  }, [saleItemIds, salePriceGen]);
  const reloadSalePrices = () => setSalePriceGen((g) => g + 1);
  // Plans of this user on this device with no unconfirmed bill behind them: the page closed before their
  // prices were written, or a write failed. Whether the bill posted is not known here, so each is offered
  // as "check the bill, then Retry or Discard"; plans older than a day only as Discard.
  useEffect(() => {
    if (!shopId || !saleEnabled) return;
    const pending = new Set<string>();
    try {
      const heads = [pendingKey(shopId, false), pendingKey(shopId, true)];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !heads.some((head) => key === head || key.startsWith(`${head}:`))) continue;
        const v = JSON.parse(localStorage.getItem(key) ?? 'null') as { clientId?: unknown } | null;
        if (typeof v?.clientId === 'string') pending.add(v.clientId);
      }
    } catch {
      return; // Cannot tell an unconfirmed bill from a finished one: offer nothing.
    }
    const now = Date.now();
    const left = listPricePlans(saleUser, shopId).filter(
      (p) =>
        !pending.has(p.bill) &&
        p.bill !== lockedPurchase.current?.clientId &&
        !ownPlans.current.has(p.bill),
    );
    if (!left.length) return;
    setPriceRetries((r) => [
      ...r,
      ...left.flatMap((p) =>
        p.writes
          .filter((w) => !r.some((x) => x.key === p.key && x.write.clientId === w.clientId))
          .map((write): PriceRetry => ({
            key: p.key,
            shop: shopId,
            savedAt: p.savedAt,
            write,
            state: now - p.savedAt > PLAN_MAX_AGE_MS ? 'expired' : 'check',
            message: '',
          })),
      ),
    ]);
  }, [shopId, saleEnabled, saleUser]);
  // Writes (with a known old price) whose item price now differs from the one the bill saw; an
  // unreadable price counts as changed (it cannot be shown to be unchanged).
  async function changedSinceBill(shop: string, writes: PlannedPriceWrite[]) {
    const out: PlannedPriceWrite[] = [];
    const byItem = new Map<string, Promise<SizedPrice[] | null>>();
    for (const w of writes) {
      if (w.oldPaise === undefined) continue;
      if (!byItem.has(w.itemId))
        byItem.set(
          w.itemId,
          allSalePrices(shop, w.itemId).catch(() => null),
        );
      const prices = await byItem.get(w.itemId)!;
      const nowPaise = prices
        ? currentPricePaise(prices, shop, w.kind, w.unitLevel, w.pack)
        : undefined;
      if (nowPaise === undefined || priceChangedQuestion(w, nowPaise)) out.push(w);
    }
    return out;
  }
  /** This window's plan; after a reload (plan saved by the earlier page) every plan kept for this bill. */
  function plansOf(shop: string, bill: string): StoredPlan[] {
    const own = ownPlans.current.get(bill);
    if (own === undefined)
      return saleUser ? listPricePlans(saleUser, shop).filter((p) => p.bill === bill) : [];
    return own ? [loadPricePlan(own)].filter((p): p is StoredPlan => !!p) : [];
  }
  /** What to tell about them, and how many were not saved (each is listed with its own Retry). */
  async function writeSalePrices(
    shop: string,
    bill: string,
  ): Promise<{ note: string; left: number }> {
    const plans = plansOf(shop, bill);
    const own = ownPlans.current.get(bill);
    ownPlans.current.delete(bill);
    if (!plans.length) return { note: '', left: 0 };
    const entries: PriceRetry[] = [];
    let done = 0;
    for (const plan of plans) {
      const base = { key: plan.key, shop, savedAt: plan.savedAt };
      if (Date.now() - plan.savedAt > PLAN_MAX_AGE_MS) {
        // Confirmed more than a day after the prices were entered: never written by itself.
        entries.push(
          ...plan.writes.map((write) => ({ ...base, write, state: 'late' as const, message: '' })),
        );
        continue;
      }
      // A plan saved by an earlier page (after a reload): a price someone changed since the bill was
      // entered is never written by itself; it becomes a "check" alert whose Retry asks first.
      let writes = plan.writes;
      if (own === undefined) {
        const changed = await changedSinceBill(shop, writes);
        entries.push(
          ...changed.map((write) => ({ ...base, write, state: 'check' as const, message: '' })),
        );
        writes = writes.filter((w) => !changed.includes(w));
      }
      const failed = await sendSalePrices(shop, writes);
      done += writes.length - failed.length;
      // Re-read before storing: a write discarded while these ran is never stored again.
      const kept = loadPricePlan(plan.key)?.writes ?? [];
      const live = failed.filter(
        (f) =>
          !discarded.current.has(entryId(plan.key, f.write.clientId)) &&
          kept.some((w) => w.clientId === f.write.clientId),
      );
      const checks = entries.filter((e) => e.key === plan.key && e.state === 'check');
      updatePricePlan(plan.key, [
        ...checks.map((e) => e.write),
        ...live.filter((f) => !isPermanentPriceError(f.message)).map((f) => f.write),
      ]);
      entries.push(
        ...live.map((f) => ({
          ...base,
          write: f.write,
          state: isPermanentPriceError(f.message) ? ('refused' as const) : ('failed' as const),
          message: f.message,
        })),
      );
    }
    setPriceRetries((r) => [...r.filter((x) => !entries.some((e) => sameEntry(e, x))), ...entries]);
    reloadSalePrices();
    return {
      note: done ? ` Sale price${done === 1 ? '' : 's'} updated: ${done}.` : '',
      left: entries.length,
    };
  }
  function dropFromPlan(entry: PriceRetry) {
    const plan = loadPricePlan(entry.key);
    if (plan)
      updatePricePlan(
        entry.key,
        plan.writes.filter((w) => w.clientId !== entry.write.clientId),
      );
  }
  // Discard is per plan and write: a duplicate plan of the same bill keeps its own alert.
  function discardPrice(entry: PriceRetry) {
    discarded.current.add(entryId(entry.key, entry.write.clientId));
    dropFromPlan(entry);
    setPriceRetries((r) => r.filter((x) => !sameEntry(x, entry)));
  }
  async function retryPrice(entry: PriceRetry) {
    if (priceRetryBusy) return;
    setPriceRetryBusy(entry.write.clientId);
    try {
      const w = entry.write;
      // Someone may have changed the price since the bill was entered: read it now and ask before
      // replacing a price the bill never saw (every Retry, failed/check/late alike).
      const nowPaise = currentPricePaise(
        await allSalePrices(entry.shop, w.itemId),
        entry.shop,
        w.kind,
        w.unitLevel,
        w.pack,
      );
      const question = priceChangedQuestion(w, nowPaise);
      if (question && !confirm(question)) return;
      const [failed] = await sendSalePrices(entry.shop, [w]);
      if (failed) throw new Error(failed.message);
      // Written: the same id in any other plan is written too.
      setPriceRetries((r) => {
        for (const x of r) if (x.write.clientId === w.clientId) dropFromPlan(x);
        return r.filter((x) => x.write.clientId !== w.clientId);
      });
      reloadSalePrices();
      setMessage(`Sale price updated for ${w.itemName}.`);
    } catch (e) {
      // The raw text decides (permanent refusal or not); only the shown message is the friendly one.
      const raw = e instanceof Error ? e.message : String(e);
      const message = errorText(e);
      const permanent = isPermanentPriceError(raw);
      if (permanent) dropFromPlan(entry);
      setPriceRetries((r) =>
        r.map((x) =>
          sameEntry(x, entry) ? { ...x, message, state: permanent ? 'refused' : x.state } : x,
        ),
      );
    } finally {
      setPriceRetryBusy('');
    }
  }
  const postButton = useRef<HTMLButtonElement>(null);
  const purchaseForm = useRef<HTMLFormElement>(null);
  // A refused post's reason, shown next to the Post button until the items change.
  const [barProblem, setBarProblem] = useState('');
  useEffect(() => setBarProblem(''), [purchaseCards]);
  const supplierOffer =
    supplierOnBill && !purchaseSupplier ? partyOffer(supplierOnBill, parties) : null;
  const draftSnapshot: PurchaseDraft = {
    version: draftVersion(purchaseCards),
    clientId: purchaseClientId,
    // The editor's own snapshot keeps the AI note too, so it outlives the AI's first copy.
    ...(aiNoteForBill ? { aiNote: aiNoteForBill } : {}),
    ...(supplierOnBill ? { supplierText: supplierOnBill } : {}),
    ...(printedTotal !== undefined ? { printedTotalPaise: printedTotal } : {}),
    savedAt: Date.now(),
    supplier: purchaseSupplier,
    billNo: purchaseBillNo,
    businessDate,
    discount: purchaseDiscount,
    // Older readers only know one extra amount; this version keeps the named rows in `charges`.
    extra: '',
    charges: purchaseCharges.map((c) => ({ label: c.label, amount: c.amount })),
    paymentType: purchasePaymentType,
    notes: purchaseNotes,
    // `cart` keeps the complete cards (what would post) for older readers and the draft list;
    // `cards` keeps every card as typed, including unfinished ones.
    cart: purchaseBill.lines,
    search: '',
    lineItem: null,
    unitLevel: 1,
    qty: '',
    price: '',
    costMode: 'unit',
    ...(purchaseExpectedTotal ? { expectedTotalPaise: purchaseExpectedTotal } : {}),
    editingLine: null,
    cards: cardDrafts(purchaseCards),
    document: billDocuments[0] ?? null,
    documents: billDocuments,
    documentIssue: documentSaveError,
  };
  // N08: ask before leaving the purchase editor with typed input; its autosaved draft is kept either way.
  useDirtyGuard(
    purchaseOnly &&
      purchaseContextActive &&
      !purchaseDraftsView &&
      !accountChanged &&
      hasTypedPurchaseInput(draftSnapshot),
  );
  /** The photo editor's own save, before the picker opens and before an upload. A correction has no draft: a second
   * one of the same entry could still be posted after it. */
  const keepDraft = (now: Partial<PurchaseDraft>) => {
    if (!purchaseEditOf)
      savePurchaseDraft(draftPrefix, draftWriter.current, {
        ...draftSnapshot,
        ...now,
        savedAt: Date.now(),
      });
  };
  // Layout effect runs after each committed edit, without a debounce that could lose picker/reload work.
  useLayoutEffect(() => {
    if (
      accountChanged ||
      !draftPrefix ||
      !catalogLoaded ||
      contextBusy ||
      purchaseLocked ||
      purchaseEditOf
    )
      return;
    if (!(
      billDocuments.length ||
      draftTouched ||
      purchaseCards.some((c) => !isBlankCard(c)) ||
      purchaseBillNo ||
      purchaseDiscount ||
      purchaseCharges.length ||
      purchaseNotes ||
      purchasePaymentType !== 'credit'
    ))
      return;
    try {
      // VF-016/017: the save result stands on its own, and only this snapshot is updated in the
      // list (no full rescan and re-parse of every snapshot on each edit).
      const key = savePurchaseDraft(draftPrefix, draftWriter.current, draftSnapshot);
      const saved = { key, draft: draftSnapshot };
      setSavedDrafts((prev) => [saved, ...prev.filter((d) => d.key !== key)]);
      setDraftStatus('Draft saved on this device · not posted');
      setDraftError('');
    } catch (e) {
      setDraftStatus('');
      setDraftError(`Draft not saved: ${errorText(e)}. Keep this page open until storage works.`);
    }
  }, [
    accountChanged,
    draftPrefix,
    catalogLoaded,
    contextBusy,
    purchaseEditOf,
    purchaseLocked,
    draftTouched,
    purchaseClientId,
    purchaseSupplier,
    purchaseBillNo,
    businessDate,
    purchaseDiscount,
    purchaseCharges,
    purchasePaymentType,
    purchaseNotes,
    purchaseCards,
    billDocuments,
    documentSaveError,
  ]);
  /** Fresh items and suppliers for an AI draft that names one this page has not loaded. Items are only
   * added, so new items still queued on this device stay in the list. */
  async function reloadLists(): Promise<{ items: Item[]; parties: Party[] }> {
    const [i, p] = await Promise.all([listItems(), listParties()]);
    const merge = (now: Item[]) => {
      const added = i.filter((x) => !now.some((n) => n.id === x.id));
      return added.length
        ? [...now, ...added].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
        : now;
    };
    const lists = { items: merge(itemsRef.current), parties: p };
    setItems(merge);
    setParties(p);
    return lists;
  }
  /** Adds the supplier named on the AI bill and chooses it for this bill. */
  async function addSupplierOnBill(name: string) {
    if (!tenantId || addingSupplierRef.current) return;
    const bill = purchaseClientId;
    addingSupplierRef.current = true;
    setAddingSupplier(true);
    setError('');
    try {
      // This list may be hours old: a party another phone added since is offered, never made twice.
      const fresh = await reloadLists();
      if (!partyOffer(name, fresh.parties).canAdd) {
        setMessage(`${name} is already in your supplier list. Choose it for this bill.`);
        return;
      }
      if (!confirmNewPartyName(name, fresh.parties)) return;
      let party: Party;
      try {
        // The request id is the AI bill's own id, the same on every phone and every retry, so the server
        // refuses a second party for this bill.
        party = await createParty({ tenantId, name, clientId: `ai-party:${bill}` });
      } catch (e) {
        // The answer may be lost after the server saved it: the fresh list then offers the party by name.
        await reloadLists().catch(() => {});
        throw e;
      }
      setParties((now) =>
        now.some((p) => p.id === party.id)
          ? now
          : [...now, party].sort((a, b) => a.name.localeCompare(b.name)),
      );
      // Still the same bill, not sent yet, and nobody chose another supplier meanwhile.
      if (purchaseClientRef.current === bill && !lockedPurchase.current) {
        setPurchaseSupplier((now) => now || party.id);
        setDraftTouched(true);
      }
      setMessage(`Created supplier ${party.name}.`);
      void refresh(true).catch(() => {});
    } catch (e) {
      setError(errorText(e));
    } finally {
      addingSupplierRef.current = false;
      setAddingSupplier(false);
    }
  }
  function resumeDraft(saved: SavedPurchaseDraft, lists = { items, parties }) {
    if (
      lockedPurchase.current ||
      purchaseBusy ||
      contextBusy ||
      !purchaseContextReady ||
      accountChanged ||
      documentBusy ||
      dupChecking ||
      purchaseStorageBlocked
    )
      return;
    if (
      (draftTouched || purchaseCards.some((c) => !isBlankCard(c)) || purchaseBillNo) &&
      !confirm('Switch to this saved draft? Your current draft stays saved on this device.')
    )
      return;
    try {
      const { draft: d, lost } = reopenPurchaseDraft(saved.draft, lists.items, lists.parties);
      contextApplied.current = purchaseSupplierId + ':' + purchaseRepeatId + ':' + purchaseEditId;
      // A restored draft is always a new bill.
      setPurchaseEditOf('');
      setPurchaseEditLabel('');
      contextNeedsReset.current = false;
      setPurchaseClientId(d.clientId);
      setBillDocuments(draftDocuments(d));
      setDocumentBusy(false);
      setDocumentSaveError(d.documentIssue ?? '');
      setPurchaseSupplier(d.supplier);
      setPurchaseBillNo(d.billNo);
      setBusinessDate(d.businessDate);
      setPurchaseDiscount(d.discount);
      setPurchaseCharges(
        d.charges
          ? d.charges.map((c) => ({ ...emptyCharge(), label: c.label, amount: c.amount }))
          : chargeRowsFromExtra(d.extra),
      );
      setPurchasePaymentType(d.paymentType ?? 'credit');
      setPurchaseNotes(d.notes ?? '');
      setPurchaseCards(cardsFromDraft(d));
      setPurchaseExpectedTotal(d.expectedTotalPaise);
      setDraftTouched(true);
      setView('purchase');
      setError('');
      setBatchLeft(true);
      const u = new URL(window.location.href);
      if (u.searchParams.has('batch')) {
        u.searchParams.delete('batch');
        window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash);
      }
      // Opened from the drafts list: go on to the bill form with the restored draft.
      if (u.searchParams.has('drafts')) route(appRoute.purchases + '?new=1', true);
      setMessage(
        lost.length
          ? `Saved purchase draft restored. Changed or archived since, choose again: ${lost.join(', ')}.`
          : 'Saved purchase draft restored. Review it before posting.',
      );
    } catch (e) {
      setError(errorText(e));
    }
  }
  const unitSuggestions = useMemo(() => learnedUnits(items), [items]);
  const learnedUnitPresets = useMemo(() => learnedPresets(items), [items]);
  const selectedItem = items.find((i) => i.id === selected);
  // A "Set price" whose answer an earlier visit never saw: settle it against the item's current prices.
  useEffect(() => {
    if (!tenantId || !saleUser || purchaseOnly) return;
    let live = true;
    void (async () => {
      const found: UnsurePrice[] = [];
      for (const p of listPendingPrices(tenantId, saleUser)) {
        const running = waitForPrice(p.clientId);
        if (running) {
          // Still running from before this screen was left: its outcome is recorded when it ends.
          await running.catch(() => undefined);
        }
        const still = listPendingPrices(tenantId, saleUser).find((x) => x.clientId === p.clientId);
        if (!still) continue;
        const current = await listCurrentPrices(still.itemId).catch(() => null);
        if (!current) {
          found.push(still);
          continue;
        }
        const status = unsureStatus(still, current);
        if (status.state === 'applied') {
          forgetPendingPrice(still.clientId);
          continue;
        }
        found.push({ ...still, nowPaise: status.nowPaise, changed: status.state === 'changed' });
      }
      if (live) setUnsurePrices(found);
    })();
    return () => {
      live = false;
    };
  }, [tenantId, saleUser, purchaseOnly]);
  const stockMap = useMemo(
    () =>
      stockKnown
        ? withGroupStock(items, new Map(stock.map((row) => [row.item_id, Number(row.qty_base)])))
        : null,
    [items, stock, stockKnown],
  );
  // A billing group is a way to bill (0110): it is never bought.
  const buyable = useMemo(() => realItems(items), [items]);
  const billingGroups = useMemo(() => items.filter(isGroup), [items]);
  const selectedStock = stockMap?.get(selected) ?? 0;
  const chargesResult = useMemo(() => evaluateCharges(purchaseCharges), [purchaseCharges]);
  // Exactly the server's totals (core purchaseBillTotals): items after discount and GST, bill discount,
  // named charges, then the round-off to the nearest rupee (half up), as old DSB rounded every bill.
  const totals = useMemo(
    () => billTotals(purchaseBill.lines, purchaseDiscount, chargesResult.charges),
    [purchaseBill, purchaseDiscount, chargesResult],
  );
  // The lines as they are sent (a typed line total can need its rate one paisa up; see billTotals).
  const sentLines = totals.ok ? totals.lines : purchaseBill.lines;
  const payablePaise = totals.ok ? totals.totalPaise : null;
  const paperCheck = paperTotalCheck(purchaseExpectedTotal, payablePaise);
  const printedCheck = paperTotalCheck(printedTotal?.toString(), payablePaise);
  const payablePreview = totals.ok ? rupees(totals.totalPaise) : 'Check amounts';
  const lockedV2 =
    purchaseLocked && lockedPurchase.current && isV2Pending(lockedPurchase.current)
      ? lockedPurchase.current
      : null;
  const pendingSummary =
    purchaseLocked && lockedPurchase.current
      ? pendingPurchaseSummary(lockedPurchase.current)
      : null;
  const pendingSupplier = (() => {
    const id = lockedPurchase.current?.partyId;
    return id ? (parties.find((p) => p.id === id)?.name ?? '') : '';
  })();
  // "Review pending purchase": open the purchase view and bring the pending block into view (clear of the
  // sticky bill bar) and focus it, so a screen reader reads it.
  function reviewPendingPurchase() {
    setView('purchase');
    setTimeout(() => {
      const el = document.getElementById('pending-purchase');
      if (!el) return;
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.focus({ preventScroll: true });
    }, 0);
  }
  // What Post will do with money: shown before Post, and on the button itself.
  const shownType: PurchasePaymentType = purchaseLocked
    ? (lockedV2?.paymentType ?? 'credit')
    : purchasePaymentType;
  const notesTooLong = purchaseNotes.trim().length > NOTES_MAX;
  const [dupChecking, setDupChecking] = useState(false);
  // The duplicate check freezes the form so the bill that posts is exactly the one that was checked.
  const editLocked =
    purchaseLocked || contextBusy || documentBusy || !purchaseContextReady || dupChecking;
  // Bill details (discount, charges, notes, photos) start closed; the summary names every value in it,
  // and a problem there opens it.
  const [detailsOpen, setDetailsOpen] = useState(false);
  const detailsForced = !!chargesResult.problems.length || notesTooLong || !totals.ok;
  const detailsShown = detailsOpen || detailsForced;
  // A new problem in there opens it (and leaves it open once fixed, so it never folds mid-typing).
  useEffect(() => {
    if (detailsForced) setDetailsOpen(true);
  }, [detailsForced]);
  const detailsBadges = [
    purchaseDiscount.trim() ? `discount ₹${purchaseDiscount.trim()}` : '',
    purchaseCharges.length
      ? `${purchaseCharges.length} charge${purchaseCharges.length === 1 ? '' : 's'}${chargesResult.totalPaise ? ` ${rupees(chargesResult.totalPaise)}` : ''}`
      : '',
    purchaseNotes.trim() ? 'notes' : '',
    billDocuments.length
      ? `${billDocuments.length} photo${billDocuments.length === 1 ? '' : 's'}`
      : '',
  ].filter(Boolean);

  async function chooseLegacyBackup(ev: Event) {
    setError('');
    setMessage('');
    setLegacyPlan(null);
    setLegacyFileName('');
    const file = (ev.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError('DSB backup is too large to import from this screen.');
      return;
    }
    try {
      const parsed = JSON.parse(await file.text()) as unknown;
      const plan = buildLegacyDsbImportPlan(parsed);
      setLegacyPlan(plan);
      setLegacyFileName(file.name);
      setMessage(`Backup checked: ${plan.items.length} valid items are ready to import.`);
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function runLegacyImport() {
    if (legacyBusy || !legacyPlan || !shopId) return;
    const ok = window.confirm(
      `Import ${legacyPlan.items.length} items and their current stock into this empty DSB Pro shop? Old bills and invoices will NOT be imported.`,
    );
    if (!ok) return;
    setLegacyBusy(true);
    setError('');
    setMessage('');
    try {
      const summary = await importLegacyDsbMaster({
        shopId,
        plan: legacyPlan,
        clientId: legacyClientId,
      });
      setLegacyClientId(crypto.randomUUID());
      await refresh(true);
      setLegacyPlan(null);
      setLegacyFileName('');
      setMessage(
        `Import complete: ${summary.items} items, ${summary.parties} suppliers, ${summary.customers} customers and ${summary.stockRows} stock balances loaded.`,
      );
    } catch (e) {
      setError(errorText(e));
    } finally {
      setLegacyBusy(false);
    }
  }
  async function addItem(ev: Event) {
    ev.preventDefault();
    setError('');
    if (!tenantId) {
      setError('Shop data is still loading.');
      return;
    }
    const form = ev.currentTarget as HTMLFormElement;
    const f = new FormData(form);
    const text = (key: string) => String(f.get(key) || '');
    const fields: NewItemFields = {
      name: text('name'),
      sku: text('sku'),
      unit1: text('unit1'),
      unit2: text('unit2'),
      unit3: text('unit3'),
      conv1: text('conv1'),
      conv2: text('conv2'),
    };
    // The same plain unit rules as "+ Create" in a bill card, before anything is sent.
    const problem = newItemProblem(fields);
    if (problem) {
      setError(problem);
      return;
    }
    let taxRateBp: number;
    try {
      taxRateBp = parsePercentBp(text('gstPercent')) ?? 0;
    } catch {
      setError('Enter the GST % from 0 to 100 (at most 2 decimals), or leave it blank for 0%.');
      return;
    }
    try {
      const item = await createItem({
        tenantId,
        ...newItemInput(fields),
        taxRateBp,
        clientId: crypto.randomUUID(),
      });
      form.reset();
      await refresh(true);
      setMessage(item.mapped ? mappedItemMessage(item.name) : `Created ${item.name}.`);
    } catch (e) {
      setError(errorText(e));
    }
  }
  // "+ Create" inside a bill card: the same adapter and field mapping as the Add item form above. The new
  // item joins the list at once (every card can find it) and the list is then re-read from the server; a
  // failed re-read never turns the successful create into an error (that would invite a second create).
  async function createItemFromCard(
    fields: NewItemFields,
    clientId: string,
  ): Promise<Item & { mapped?: boolean }> {
    if (!tenantId) throw new Error('Shop data is still loading.');
    const same = billingGroups.find(
      (g) => g.name.trim().toLowerCase() === fields.name.trim().toLowerCase(),
    );
    if (same)
      throw new Error(
        `“${same.name}” is a billing group and cannot be bought. Choose the item itself, or give this one another name.`,
      );
    // Offline (owner/manager): the item is saved on this device under a device id and synced BEFORE any
    // bill that uses it (same ordered outbox). It is never added to the synced catalog or stock.
    if (!online) {
      if (!draftPrefix) throw new Error(NEW_ITEM_OFFLINE);
      const record = await queueItemOffline({
        clientId,
        itemId: crypto.randomUUID(),
        fields: newItemInput(fields),
      });
      const queued = queuedItemAsItem(record);
      setOfflineItems((now) =>
        now.some((r) => r.clientId === record.clientId) ? now : [record, ...now],
      );
      setItems((now) =>
        now.some((i) => i.id === queued.id)
          ? now
          : [...now, queued].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
      );
      return queued;
    }
    let item: Item & { mapped: boolean };
    try {
      // Same client id on a retry = exact replay of create_item_v2 (same item), so no lookup is needed.
      item = await createItem({ tenantId, ...newItemInput(fields), clientId });
    } catch (e) {
      // The answer may be lost after the server saved it: re-read, so the list is current for a retry.
      void refresh(true).catch(() => {});
      throw e;
    }
    setItems((now) =>
      now.some((i) => i.id === item.id)
        ? now
        : [...now, item].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)),
    );
    void refresh(true).catch(() => {});
    return item;
  }
  /** Corrects a saved item (name, unit names, pack size). Online only: the server alone knows if it was ever used. */
  async function editItem(
    item: Item,
    changes: ItemChanges,
    newId: string,
    relabel: boolean,
  ): Promise<ItemEdit> {
    if (!online) throw new Error("You're offline. An item can be changed once you're back online.");
    if (queuedItemIds.has(item.id))
      throw new Error('This item is not on the server yet. Change it after the next sync.');
    // An entry of this phone that has not been sent names the old item: it would be refused once that is archived.
    if (Object.keys(changes).some((k) => k !== 'name')) {
      const unsent = await countUnsentWork(4000).catch(() => null);
      if (!unsent || unsent.pending || unsent.conflicts)
        throw new Error(
          unsent
            ? 'This phone still has entries to send or settle. Open Sync, let them finish, then change the units.'
            : 'This phone could not check for entries still to be sent. Try again in a moment.',
        );
    }
    try {
      const saved = await updateItem(item.id, changes, newId, relabel);
      setItems((now) => now.map((i) => (i.id === item.id ? saved.item : i)));
      return saved;
    } finally {
      // Also when the answer was lost: the list then shows what the server has.
      void refresh(true).catch(() => {});
    }
  }
  /** An item went in or out of a billing group: the list as the server has it, on the open bill's lines too. */
  async function groupChanged(note: string) {
    setMessage(note);
    const all = await listItems().catch(() => null);
    if (!all) return void refresh(true).catch(() => {});
    serverAuthoritative.current = true;
    setItems(all);
    const now = new Map(all.map((i) => [i.id, i.group_id ?? null]));
    setPurchaseCards((cards) =>
      cards.map((c) =>
        c.item && now.has(c.item.id) && (c.item.group_id ?? null) !== now.get(c.item.id)
          ? { ...c, item: { ...c.item, group_id: now.get(c.item.id) } }
          : c,
      ),
    );
  }
  async function addBarcode(ev: Event) {
    ev.preventDefault();
    if (!tenantId) {
      setError('Shop data is still loading.');
      return;
    }
    if (!selectedItem) return;
    const form = ev.currentTarget as HTMLFormElement;
    const f = new FormData(form);
    try {
      await addItemBarcode({
        tenantId,
        itemId: selectedItem.id,
        barcode: String(f.get('barcode')),
        unitLevel: Number(f.get('unitLevel')) as 1 | 2 | 3,
        clientId: crypto.randomUUID(),
      });
      form.reset();
      setMessage(`${selectedItem.name}: Barcode linked to item.`);
    } catch (e) {
      setError(`${selectedItem.name}: ${errorText(e)}`);
    }
  }
  async function addParty(ev: Event) {
    ev.preventDefault();
    setError('');
    if (!tenantId) {
      setError('Shop data is still loading.');
      return;
    }
    const form = ev.currentTarget as HTMLFormElement;
    const f = new FormData(form);
    if (!confirmNewPartyName(String(f.get('name') ?? ''), parties)) return;
    try {
      const party = await createParty({
        tenantId,
        name: String(f.get('name')),
        phone: String(f.get('phone') || '') || undefined,
        gstin: String(f.get('gstin') || '') || undefined,
        clientId: crypto.randomUUID(),
      });
      form.reset();
      await refresh(true);
      if (purchaseOnly) {
        setPurchaseSupplier(party.id);
        setDraftTouched(true);
        const disclosure = form.closest('details');
        if (disclosure) disclosure.open = false;
      }
      setMessage(`Created supplier ${party.name}.`);
    } catch (e) {
      setError(errorText(e));
    }
  }
  // Card camera scan: the device copy first when offline, as on the POS screen. Fills that card only.
  async function findBarcodeForCard(code: string) {
    let hit;
    if (!online) hit = await findOfflineBarcode(code);
    else {
      try {
        hit = await findItemByBarcode(code);
      } catch {
        hit = await findOfflineBarcode(code);
      }
    }
    if (!hit) return null;
    const item = (await itemsWith([hit.item_id])).find((i) => i.id === hit.item_id);
    if (!item) throw new Error('Barcode item is unavailable.');
    return { item, unitLevel: hit.unit_level };
  }
  // Old DSB "↺ Repeat": the items of this supplier's last bill replace the cards (discount/extra untouched).
  // Items of a posted bill as cards, WITH their discount/GST (getPurchaseExtras). If the extras cannot be
  // read nothing is copied: a card without its discount/GST would silently change what the bill costs.
  // The extras read is awaited, so the answer is dropped (null) if meanwhile the shop, supplier, source
  // bill or bill being entered changed, or the bill was sent/locked: never copy into another bill.
  // A dropped answer resolves to `{ stale: message }`, shown instead of copying.
  async function cardsFromBill(
    detail: NonNullable<typeof recentDetail>,
    lines: NonNullable<typeof recentDetail>['lines'],
  ): Promise<BillCard[] | { stale: string }> {
    const startShop = shopId;
    const startSupplier = purchaseSupplier;
    const startClient = purchaseClientRef.current;
    const cart = repeatPurchase(detail.bill, lines, await itemsWith(lines.map((l) => l.item_id)));
    const staleReason = () => {
      const now = copyContextRef.current;
      if (now.shopId !== startShop || now.purchaseSupplier !== startSupplier)
        return 'Shop or supplier changed — not copied.';
      if (
        now.recentDetail?.bill.id !== detail.bill.id ||
        purchaseClientRef.current !== startClient ||
        purchaseLockedRef.current ||
        purchaseBusyRef.current
      )
        return 'The bill changed while the last bill was being read — not copied.';
      return '';
    };
    let extras;
    try {
      extras = await getPurchaseExtras(startShop, detail.bill.id);
    } catch {
      const stale = staleReason();
      if (stale) return { stale };
      throw new Error(
        "This bill's discount and GST could not be read, so its items were not copied. Try again when connected.",
      );
    }
    const stale = staleReason();
    if (stale) return { stale };
    return cart.map((line, i) => {
      const x = extras.lines.find((e) => e.lineNo === lines[i]?.line_no);
      return cardFromLine(x ? { ...line, discountBp: x.discountBp, gstBp: x.gstBp } : line);
    });
  }
  async function repeatLastBill() {
    if (!recentDetail) return;
    let cards: BillCard[];
    try {
      const got = await cardsFromBill(recentDetail, recentDetail.lines);
      if (!Array.isArray(got)) {
        setMessage(got.stale);
        return;
      }
      cards = got;
    } catch (e) {
      setError(errorText(e));
      return;
    }
    // Decide from the cards as they are NOW (after the await): anything typed meanwhile is asked about.
    if (
      copyContextRef.current.purchaseCards.some((c) => !isBlankCard(c)) &&
      !confirm(
        `Replace the items on this bill with the ${cards.length} item${cards.length === 1 ? '' : 's'} of the last bill from this supplier?`,
      )
    )
      return;
    setPurchaseCards(cards);
    setDraftTouched(true);
    repeatedClientId.current = purchaseClientId;
    setMessage('Items copied from the last bill. Check each quantity and rate.');
  }
  // Enter in a field moves to the next control instead of submitting: implicit form submission would post
  // a half-entered bill. Posting happens only from the Post button.
  function purchaseFormKeyDown(ev: KeyboardEvent) {
    const target = ev.target as HTMLElement;
    if (
      ev.key !== 'Enter' ||
      !(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)
    )
      return;
    ev.preventDefault();
    const form = target.form;
    if (!form) return;
    const controls = [...form.elements].filter(
      (el): el is HTMLElement =>
        (el instanceof HTMLInputElement ||
          el instanceof HTMLSelectElement ||
          el instanceof HTMLButtonElement) &&
        !el.disabled &&
        !(el instanceof HTMLInputElement && el.type === 'hidden') &&
        !el.closest('[hidden], details:not([open])'),
    );
    const at = controls.indexOf(target);
    const next = controls[at + 1];
    if (next && next !== postButton.current) next.focus();
  }
  // F2 adds an item row; F4 moves to the Post button. Neither posts: the bill is posted only by pressing that
  // button (Enter/Space on it), which runs the normal confirms. Heard on the document because choosing an
  // item removes the focused match button and focus falls to the page; only while the form is on screen.
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if ((ev.key !== 'F2' && ev.key !== 'F4') || ev.altKey || ev.ctrlKey || ev.metaKey) return;
      if (ev.shiftKey || ev.isComposing || ev.defaultPrevented) return;
      const form = purchaseForm.current;
      if (!form || form.closest('[hidden]') || !form.getClientRects().length) return;
      ev.preventDefault();
      if (ev.key === 'F2')
        form.querySelector<HTMLButtonElement>('button.bill-bar-add:not(:disabled)')?.click();
      else postButton.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const duplicateCheckBusy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Counts posts. The follow-up of a confirmed post (sale prices, list refresh, stock reload) runs after the
  // form is free again; it may announce its result only while no newer post has started.
  const postSeq = useRef(0);
  async function settlePost(
    seq: number,
    shop: string,
    bill: string,
    interim: string,
    finalMessage: (extra: string) => string,
    openBill: () => void,
  ) {
    let extra = '';
    let left: number;
    try {
      onPurchasePosted?.();
    } catch {
      /* the parent's list refresh is display only */
    }
    try {
      // Sale prices only after the bill is confirmed. A failed price write never undoes the bill.
      const saved = await writeSalePrices(shop, bill);
      extra += saved.note;
      left = saved.left;
    } catch (e) {
      left = 1;
      extra += ` (Sale prices could not be written: ${errorText(e)})`;
    }
    // The saved bill opens now, not after the lists have been read again; the form stays when a price needs a look.
    if (!left && mounted.current && seq === postSeq.current) openBill();
    // Same sequence guard as every refresh: a newer refresh supersedes this one without overwriting state.
    await refresh(true).catch((e) => (extra += ` (Refresh failed: ${errorText(e)})`));
    if (!mounted.current) return;
    if (seq === postSeq.current)
      // Only our own message is replaced, never a message another action has shown since.
      setMessage((m) => (m === interim ? finalMessage(extra) : m));
    else if (extra)
      // A newer post has started: its message stays, but a problem with this bill's follow-up is not lost.
      setMessage((m) => `${m ? `${m} ` : ''}Earlier bill saved.${extra}`);
  }
  // This supplier's bills, read ahead (when the supplier is chosen) so the duplicate check at Post time
  // normally finds the answer ready. Dropped whenever a bill is posted from here.
  const supplierBillsPrefetch = useRef<{
    key: string;
    at: number;
    read: Promise<KnownBill[] | null>;
  } | null>(null);
  function supplierBillsRead(shop: string, party: string): Promise<KnownBill[] | null> {
    const key = `${shop}:${party}`;
    const cur = supplierBillsPrefetch.current;
    if (cur && cur.key === key && Date.now() - cur.at < PREFETCH_FRESH_MS) return cur.read;
    const read = readSupplierBills(shop, party, PREFETCH_READ_TIMEOUT_MS);
    supplierBillsPrefetch.current = { key, at: Date.now(), read };
    void read.then((rows) => {
      if (rows === null && supplierBillsPrefetch.current?.read === read)
        supplierBillsPrefetch.current = null;
    });
    return read;
  }
  useEffect(() => {
    if (shopId && purchaseSupplier && online) void supplierBillsRead(shopId, purchaseSupplier);
  }, [shopId, purchaseSupplier, online]);
  const repeatedClientId = useRef<string | null>(null);
  const editVersion = useRef<string | null>(null);
  // Possible duplicates of the bill being posted, waiting for the user's answer (DuplicateBillSheet).
  const [dupAsk, setDupAsk] = useState<{
    /** The entry the question is about. */
    entry: string;
    matches: DuplicateMatch[];
    entered: EnteredBill;
    answer: (a: DuplicateAnswer) => void;
  } | null>(null);
  // Another account, shop or window took over, or the form was left or holds another bill now: a late answer would be
  // about the wrong bill, so the question is closed as "go back".
  useEffect(() => {
    if (
      dupAsk &&
      (accountChanged ||
        purchaseLocked ||
        !purchaseContextActive ||
        dupAsk.entry !== purchaseClientId)
    )
      dupAsk.answer({ kind: 'back' });
  }, [dupAsk, accountChanged, purchaseLocked, purchaseContextActive, purchaseClientId]);
  // "Put these items into the saved quick bill": what is still to be said and cleaned up once that is saved.
  const folded = useRef<{ entry: string; draft: string; note: string } | null>(null);
  /** Asks about a bill that may already be saved (same supplier and bill number, or the same total within 3 days):
   * never a block, and no answer from the server is no question. The form stays frozen until it is answered.
   * true = post it. Otherwise nothing is posted, and the answer (remove this entry, add its items to the saved quick
   * bill) has been carried out. */
  async function clearOfDuplicates(c: {
    partyId: string;
    billNo: string | null;
    businessDate: string;
    totalPaise: number | null;
    ownId: string | null;
    sameTotal: boolean;
    as: EnteredBill['as'];
  }): Promise<boolean> {
    if (!shopId || duplicateCheckBusy.current) return false;
    duplicateCheckBusy.current = true;
    setDupChecking(true);
    try {
      // Started now, in parallel with the list read below, so both share the same short wait. It looks past the
      // latest-1,000 list; a VOID copy it returns outranks a stale cached POSTED one (mergeKnownBills).
      const deepRead = online
        ? readServerDuplicates(
            shopId,
            c.partyId,
            c.billNo,
            c.sameTotal ? c.totalPaise : null,
            c.businessDate,
            DUPLICATE_READ_TIMEOUT_MS,
          )
        : Promise.resolve(null);
      const known = mergeKnownBills(
        await knownSupplierBills(
          shopId,
          recentBills,
          online ? supplierBillsRead(shopId, c.partyId) : Promise.resolve(null),
        ),
        (await deepRead) ?? [],
        // Bills saved on this device and not synced yet count too (offline or not).
        await queuedKnownBills(shopId),
      ).filter((b) => b.id !== c.ownId);
      const matches = findDuplicateBills(c, known, { sameTotal: c.sameTotal });
      if (!matches.length) return true;
      const doc = billDocuments[0];
      const answer = await new Promise<DuplicateAnswer>((resolve) =>
        setDupAsk({
          entry: purchaseClientId,
          matches,
          entered: {
            supplierName: parties.find((p) => p.id === c.partyId)?.name ?? 'This supplier',
            billNo: c.billNo,
            businessDate: c.businessDate,
            totalPaise: c.totalPaise,
            lines:
              c.as === 'quick'
                ? []
                : sentLines.map((l) => ({
                    itemId: mappedItemIds.get(l.item.id) ?? l.item.id,
                    name: l.item.name,
                    qty: String(l.qty),
                    ...comparedUnit(l.item, l.unitLevel, l.pack),
                    unitPricePaise: l.unitPricePaise,
                  })),
            photo: doc ? { scope: draftPrefix, id: doc.id, path: doc.path } : null,
            paymentType: purchasePaymentType,
            as: c.as,
          },
          answer: resolve,
        }),
      );
      if (answer.kind === 'different') return true;
      if (answer.kind === 'remove') removeEntry(answer.label);
      if (answer.kind === 'add') addToSavedBill(answer.saved);
      return false;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setDupAsk(null);
      duplicateCheckBusy.current = false;
      setDupChecking(false);
    }
  }
  /** "Same bill": this entry goes (form, its draft and photos on this phone, its AI draft). Nothing was posted. */
  function removeEntry(label: string) {
    const typed = purchaseBill.lines.length;
    const photos = billDocuments.length;
    const holds = [
      typed && `${typed} item${typed === 1 ? '' : 's'}`,
      photos && `${photos} photo${photos === 1 ? '' : 's'}`,
    ].filter(Boolean);
    if (
      holds.length &&
      !confirm(
        `Remove this entry (${holds.join(' and ')})? Nothing is posted, and ${label} stays as it is.${photos ? ' The photo is not moved to that bill.' : ''}`,
      )
    )
      return;
    const id = purchaseClientId;
    if (draftPrefix) {
      clearPurchaseDrafts(draftPrefix, id);
      for (const d of billDocuments) void removeLocalDocument(draftPrefix, d.id).catch(() => {});
      refreshDrafts();
    }
    setPurchaseClientId(crypto.randomUUID());
    setBillDocuments([]);
    setDocumentBusy(false);
    setDocumentSaveError('');
    setPurchaseCards([emptyCard()]);
    setPurchaseExpectedTotal(undefined);
    setPurchaseSupplier('');
    setPurchaseBillNo('');
    setPurchaseDiscount('');
    setPurchaseCharges([]);
    setPurchasePaymentType('credit');
    setPurchaseNotes('');
    setDraftTouched(false);
    setDraftStatus('');
    setBusinessDate(shopToday || businessDate);
    contextNeedsReset.current = true;
    const done = `This entry was removed and nothing was posted: ${label} stays as it is.`;
    const add = (more: string) => setMessage((m) => (m === done ? done + more : m));
    setMessage(done);
    // The bill the AI read is answered too, or it would wait in AI bills to be posted again. The form does not wait
    // for it: a slow connection never holds the next bill.
    if (online)
      void listAiDrafts(shopId, ['ai_draft', 'in_review'])
        .then((drafts) =>
          drafts.some((d) => d.id === id)
            ? rejectAiDraft(id, `Already saved: ${label}`)
            : undefined,
        )
        .catch(() => add(' If it is still listed in AI bills, reject it there.'));
    else if (aiNoteForBill) add(' Reject it in AI bills when you are online.');
  }
  /** "Same bill", and the saved one is a quick bill with only a total: the form becomes the correction of that bill,
   * with the items typed here. It is still the user who saves it. */
  function addToSavedBill({ detail, extras }: SavedBill) {
    const { bill } = detail;
    const label = bill.bill_no || bill.id.slice(0, 8);
    const kept = extras.notes?.trim() ?? '';
    const typed = purchaseNotes.trim();
    const notes = !kept || typed.includes(kept) ? typed : typed ? `${kept} · ${typed}` : kept;
    let entry = purchaseClientId;
    if (bill.client_id === entry) {
      // The saved quick bill is an earlier try of this very entry: its request id is taken, and so are the photos it
      // has. A photo added since then goes up again under the new id. The draft stays until the correction is saved.
      entry = crypto.randomUUID();
      for (const d of billDocuments)
        if (extras.images.includes(d.path) && draftPrefix)
          void removeLocalDocument(draftPrefix, d.id).catch(() => {});
      setBillDocuments(
        billDocuments
          .filter((d) => !extras.images.includes(d.path))
          .map((d) => ({
            ...d,
            path: billDocumentPath(tenantId, shopId, entry, d.id, d.mime),
            uploaded: false,
          })),
      );
      setPurchaseClientId(entry);
    }
    editVersion.current = null;
    void getPurchaseBillVersion(bill.id).then((v) => {
      // Still this correction (the new id may not be shown yet).
      if ([entry, purchaseClientId].includes(purchaseClientRef.current)) editVersion.current = v;
    });
    const type = editPaymentType(extras);
    const unpaid = paymentNotKept(purchasePaymentType, type);
    folded.current = { entry, draft: purchaseClientId, note: unpaid };
    // Left with Cancel, the form must not come back as this correction under "+ New Bill": it asks, then starts empty.
    contextNeedsReset.current = true;
    setPurchaseEditOf(bill.id);
    setPurchaseEditLabel(label);
    setPurchaseExpectedTotal(String(bill.total_paise));
    setPurchasePaymentType(type);
    setPurchaseBillNo(purchaseBillNo.trim() || bill.bill_no || '');
    setPurchaseNotes(notes);
    setBusinessDate(bill.business_date);
    setMessage(
      `Nothing is saved yet. These items will go into the quick bill of ${dayText(bill.business_date)} (${rupees(bill.total_paise)}), so it is counted once. Check them, then press “Save corrected bill”.${unpaid}`,
    );
  }
  async function addPurchase(ev: Event) {
    ev.preventDefault();
    // Only the Post button posts (never Enter in a field, never a script-driven submit without it).
    if (!postButton.current || (ev as SubmitEvent).submitter !== postButton.current) return;
    if (purchaseBusy || contextBusy || (!purchaseLocked && !purchaseContextReady) || accountChanged)
      return;
    setError('');
    if (addingSupplierRef.current) {
      setError('This bill’s supplier is still being added. Post it in a moment.');
      return;
    }
    // A bill that uses a new item still waiting on this device is saved on the device too (even online):
    // the outbox sends the item first, then the bill.
    const usesQueuedItem =
      !purchaseLocked && purchaseBill.lines.some((l) => queuedItemIds.has(l.item.id));
    const saveLocally = !online || usesQueuedItem;
    // Offline (docs/OFFLINE_PURCHASES_PLAN.md): a new bill is saved on this device and synced later. A
    // bill awaiting a server answer, a bill correction and a cashier's bill stay online only.
    if (saveLocally) {
      const refusal = purchaseLocked
        ? 'This bill is waiting for a server answer. Reconnect to finish it; nothing else was sent.'
        : purchaseEditOf && usesQueuedItem
          ? 'A new item on this bill is still waiting to sync. Correct the bill after it syncs. Your changes stay in the form.'
          : purchaseEditOf && !draftPrefix
            ? 'Only the owner or a manager can save a bill edit while offline.'
            : purchaseEditOf && !editVersion.current
              ? "This bill's version could not be read when it was opened, so the edit cannot be saved offline. Your changes stay in the form; save when you're back online."
              : !draftPrefix
                ? 'Only the owner or a manager can save purchases while offline.'
                : documentBusy || documentSaveError
                  ? 'Wait until the bill photo is saved on this device, or remove it.'
                  : purchaseEditOf && billDocuments.some((d) => !d.uploaded)
                    ? 'The photo of this bill is not uploaded yet. Save the correction when you are back online, or remove the photo.'
                    : '';
      if (refusal) {
        setError(refusal);
        return;
      }
    }
    if (
      !saveLocally &&
      !purchaseLocked &&
      (documentBusy || documentSaveError || billDocuments.some((d) => !d.uploaded))
    ) {
      setError('Confirm the document upload, or explicitly remove the attachment, before posting.');
      return;
    }
    const form = ev.currentTarget as HTMLFormElement;
    const focusField = (selector: string) => {
      const input = form.querySelector<HTMLInputElement>(selector);
      input?.scrollIntoView?.({ block: 'center' });
      input?.focus();
    };
    const refuse = (problem: string, selector?: string) => {
      setError(problem);
      setBarProblem(problem);
      if (selector) focusField(selector);
    };
    if (!purchaseLocked && purchaseBill.problems.length) {
      const first = purchaseBill.problems[0]!;
      const problem = `Item ${first.index + 1}: ${first.message}${purchaseBill.problems.length > 1 ? ` (${purchaseBill.problems.length} items need a look.)` : ''}`;
      setError(problem);
      setBarProblem(problem);
      // Take the user to the first card that needs a look, at the field to fix.
      const bad = purchaseCards[first.index];
      const field = !bad?.item
        ? 'name'
        : /discount/i.test(first.message)
          ? 'discount'
          : /GST/.test(first.message)
            ? 'gst'
            : /quantity/i.test(first.message)
              ? 'qty'
              : 'price';
      const badCard = form.querySelectorAll('.bill-card')[first.index];
      // A line that waits for its unit has no boxes yet: go to the unit buttons.
      const input =
        bad && asksUnit(bad)
          ? badCard?.querySelector<HTMLElement>('.bill-card-units button')
          : badCard?.querySelector<HTMLElement>(`[data-field="${field}"]`);
      input?.scrollIntoView?.({ block: 'center' });
      input?.focus();
      return;
    }
    if (!shopId || !businessDate) {
      setError('Shop data is still loading.');
      return;
    }
    if (!purchaseLocked && !purchaseEditOf && !purchaseBill.lines.length && quickTotal.trim()) {
      await postQuick(form);
      return;
    }
    if (!purchaseBill.lines.length && !(purchaseLocked && lockedPurchase.current)) {
      setError('Add at least one item, or enter the quick bill total.');
      return;
    }
    if (!purchaseLocked) {
      if (chargesResult.problems.length) {
        const first = chargesResult.problems[0]!;
        return refuse(
          `Extra charge ${first.index + 1}: ${first.message}`,
          `[data-charge="${first.index}"] input`,
        );
      }
      if (!totals.ok) return refuse(totals.message, 'input[name="discount"]');
      if (notesTooLong)
        return refuse(`Notes are limited to ${NOTES_MAX} characters.`, 'textarea[name="notes"]');
      if (purchasePaymentType !== 'credit' && !purchaseSupplier)
        return refuse(
          `A ${PAYMENT_LABEL[purchasePaymentType]} bill is paid to a supplier. Choose the supplier, or make it a Credit bill.`,
          'select[name="partyId"]',
        );
      if (purchasePaymentType !== 'credit' && shopToday && businessDate > shopToday)
        return refuse(
          `A ${PAYMENT_LABEL[purchasePaymentType]} bill cannot be dated after today: it is paid now.`,
          'input[name="date"]',
        );
    }
    // Sale prices typed on the cards: checked before anything is sent, written only after the bill posts.
    let salePlan: PlannedPriceWrite[] = [];
    if (!purchaseLocked && saleEnabled) {
      const plan = salePricePlan(purchaseCards, saleLoads, shopId, purchaseClientId);
      if (plan.problems.length) {
        const first = plan.problems[0]!;
        const problem = `Item ${first.index + 1}: ${first.message}`;
        setError(problem);
        setBarProblem(problem);
        const field = /wholesale/i.test(first.message) ? 'sale-wsprice' : 'sale-retail';
        const cardEls = form.querySelectorAll('.bill-card');
        const input = cardEls[first.index]?.querySelector<HTMLInputElement>(
          `[data-field="${field}"]`,
        );
        input?.scrollIntoView?.({ block: 'center' });
        input?.focus();
        return;
      }
      salePlan = plan.writes;
      if (saveLocally && salePlan.length) {
        setError(
          usesQueuedItem && online
            ? 'A new item on this bill is still waiting to sync, so the bill is saved on this device. Clear the sale price boxes, or post after the item syncs.'
            : "Sale prices can be changed only online. Clear this bill's sale price boxes to save it offline, or post when you're back online.",
        );
        return;
      }
    }
    if (!purchaseLocked) {
      try {
        restorePurchaseDraft(draftSnapshot, items, parties);
      } catch (e) {
        setError(errorText(e));
        return;
      }
    }
    const f = new FormData(form);
    const lineCount =
      purchaseLocked && lockedPurchase.current
        ? lockedPurchase.current.lines.length
        : purchaseBill.lines.length;
    // A retry after an unknown outcome resends the frozen request byte for byte (v1 entries stored before
    // this version are retried as v1). A new bill is always sent to post_purchase_v2.
    const fresh: PendingPurchaseV2 = {
      api: 'v2',
      shopId,
      clientId: purchaseClientId,
      partyId: String(f.get('partyId') || '') || null,
      billNo: String(f.get('billNo') || '').trim() || null,
      businessDate: String(f.get('date')),
      discountPaise: totals.ok ? totals.discountPaise : 0,
      paymentType: purchasePaymentType,
      notes: purchaseNotes.trim() || null,
      lines: sentLines.map((l) => ({
        // A device item the server matched to an existing item is sent under the server's id.
        itemId: mappedItemIds.get(l.item.id) ?? l.item.id,
        unitLevel: l.unitLevel,
        qty: l.qty,
        unitPricePaise: l.unitPricePaise,
        discountBp: l.discountBp,
        // Blank GST is null (price already includes GST), never 0 ("0% added").
        gstBp: l.gstBp,
        ...(l.pack === undefined ? {} : { pack: l.pack }),
        ...(l.leftBefore === undefined
          ? {}
          : { leftBefore: l.leftBefore, leftAt: l.leftAt && serverTime(l.leftAt) }),
      })),
      charges: chargesResult.charges,
      // An edit starts without photos (the bill's own stay with it); only an entry added to a quick bill brings some.
      images: billDocuments.map((d) => d.path),
      ...(purchaseEditOf ? { editOf: purchaseEditOf } : {}),
    };
    const request: PendingPurchase = (purchaseLocked && lockedPurchase.current) || fresh;
    if (purchaseStorageBlocked) {
      setError(purchaseStorageBlocked);
      return;
    }
    // A bill posted without its supplier reaches nobody's account, so the name on the paper is asked about.
    // Owner, 22 Dec: the supplier is cleared after every post, so an empty one is asked about on every new bill.
    if (
      !purchaseLocked &&
      !fresh.partyId &&
      (supplierOnBill || !purchaseEditOf) &&
      !confirm(
        `${supplierOnBill ? `The bill says “${supplierOnBill}” but no` : 'No'} supplier is chosen, so it will not be in any supplier's account. Post anyway?`,
      )
    )
      return;
    // P06: a quick bill's items must add up to its paper total, or the user says so explicitly.
    if (!purchaseLocked) {
      const check = paperTotalCheck(purchaseExpectedTotal, payablePaise);
      if (
        check &&
        !check.matches &&
        !confirm(
          check.diffPaise === null
            ? 'The payable amount cannot be worked out, so it cannot be checked against the paper bill total. Post anyway?'
            : `The items come to ${rupees(payablePaise!)} but the paper bill total is ${rupees(purchaseExpectedTotal!)} (${rupees(Math.abs(check.diffPaise))} ${check.diffPaise < 0 ? 'less' : 'more'}). Post anyway?`,
        )
      )
        return;
    }
    if (!purchaseLocked && fresh.partyId) {
      const go = await clearOfDuplicates({
        partyId: fresh.partyId,
        billNo: fresh.billNo ?? null,
        businessDate: fresh.businessDate ?? '',
        totalPaise: payablePaise,
        // An edit replaces its own original (same supplier, bill no., often total): never a duplicate of it.
        ownId: fresh.editOf ?? null,
        // A deliberate repeat legitimately has the same total.
        sameTotal: repeatedClientId.current !== fresh.clientId,
        as: fresh.editOf ? 'edit' : 'new',
      });
      if (!go) return;
    }
    if (saveLocally && purchaseEditOf) {
      await saveEditOffline(fresh);
      return;
    }
    if (saveLocally) {
      await saveOffline(fresh, lineCount);
      return;
    }
    const isRetry = Boolean(purchaseLocked && lockedPurchase.current);
    // The sale price plan is stored before the bill (and never inside its request, which stays as it was),
    // so prices are written or offered for retry once the bill posts, even after a reload.
    const ownKey = saleUser
      ? planKey(saleUser, request.shopId, request.clientId, saleWindowId.current)
      : '';
    if (!isRetry) {
      try {
        if (salePlan.length)
          savePricePlan(ownKey, { bill: request.clientId, savedAt: Date.now(), writes: salePlan });
        else if (ownKey) removePricePlan(ownKey);
      } catch (e) {
        setError(
          `Sale prices could not be kept on this device, so the bill was not sent: ${errorText(e)}`,
        );
        return;
      }
      ownPlans.current.set(request.clientId, salePlan.length ? ownKey : null);
    }
    // Durable before dispatch, or not sent at all.
    try {
      // A new bill waits for an unconfirmed one stored under the other name too.
      if (!isRetry) {
        for (const key of allPendingKeys(request.shopId)) {
          if (key === pendingKeyFor(request)) continue;
          const other = loadPendingIntent<PendingPurchase>(key);
          if (!other.ok || other.value)
            throw new Error(
              'Another unconfirmed purchase is stored on this device. Nothing was sent; reload this page to finish it first.',
            );
        }
      }
      savePendingIntent(pendingKeyFor(request), request, { retry: isRetry });
    } catch (e) {
      // Only this window's own plan is removed; another window's plan for the same bill is kept.
      if (!isRetry) {
        if (ownKey) removePricePlan(ownKey);
        ownPlans.current.delete(request.clientId);
      }
      setError(errorText(e));
      return;
    }
    lockedPurchase.current = request;
    setPurchaseLocked(true);
    setPurchaseBusy(true);
    setMessage('');
    // A newer post makes any earlier post's background follow-up (below) stay silent.
    const seq = ++postSeq.current;
    supplierBillsPrefetch.current = null;
    try {
      // v2 replays a same-id request with its stored answer (same bill, same payment); a refused retry is
      // decided by the stored answer (lookupPurchaseRequest), and a payload mismatch is a final refusal.
      // An edit request (it carries editOf, even after a reload) always goes to edit_purchase_bill.
      const editOf = isV2Pending(request) ? (request.editOf ?? '') : '';
      const outcome =
        isV2Pending(request) && editOf
          ? await editPurchaseBillOutcome({ ...request, originalId: editOf }, isRetry)
          : isV2Pending(request)
            ? await postPurchaseV2Outcome(request, isRetry)
            : await postPurchaseOutcome(request, isRetry);
      if (outcome.kind === 'unknown') {
        // May have committed: the form stays frozen and a retry resends this exact request.
        setError(
          `Not confirmed: ${outcome.message}. The bill is locked — retry sends the same bill and never posts it (or its payment) twice.`,
        );
        return;
      }
      lockedPurchase.current = null;
      setPurchaseLocked(false);
      clearPendingIntent(pendingKeyFor(request), request.clientId);
      // Another window's unconfirmed purchase may still be stored: lock onto it next, same id (VF-009).
      const next = loadPending(request.shopId);
      const another = Boolean(next.ok && next.value);
      if (next.ok && next.value) {
        lockedPurchase.current = next.value;
        setPurchaseLocked(true);
      }
      const anotherNote = another
        ? ' Another unconfirmed purchase from this device is locked in the form now — retry it first; your items are kept.'
        : '';
      if (outcome.kind === 'rejected') {
        // The database refused and rolled back: nothing posted; the cart stays for correction.
        // Keep this identity after rejection too: another editor may already have posted
        // a different payload under it. Rotating would turn a mismatch into a duplicate bill.
        // Nothing posted, so no sale price of this bill may ever be written: every stored plan for it
        // (this window's, or an earlier page's after a reload or takeover) is removed. The next attempt
        // plans them again from the cards.
        if (saleUser)
          for (const plan of listPricePlans(saleUser, request.shopId))
            if (plan.bill === request.clientId) removePricePlan(plan.key);
        ownPlans.current.delete(request.clientId);
        setError(
          editOf
            ? `Not saved: ${plainEditRefusal(outcome.message)} The original bill is unchanged.${anotherNote}`
            : outcome.code === 'DSB_PAYLOAD_MISMATCH'
              ? `Not posted, and it cannot be posted from this form: ${outcome.message}${anotherNote}`
              : `Not posted: ${outcome.message}.${anotherNote}`,
        );
        return;
      }
      const paidNote =
        isV2Pending(request) &&
        request.paymentType &&
        request.paymentType !== 'credit' &&
        outcome.kind === 'committed' &&
        (outcome.value as { paymentId?: string | null }).paymentId
          ? ` Paid in full ${rupees((outcome.value as { totalPaise: number }).totalPaise)} by ${PAYMENT_LABEL[request.paymentType]}.`
          : '';
      // Only a purchase built from this cart (it carries the cart's id) clears the cart when it posts;
      // a restored entry from another window leaves the user's cart intact (Codex P2).
      if (request.clientId === purchaseClientId) {
        setPurchaseClientId(crypto.randomUUID());
        for (const d of billDocuments) void removeLocalDocument(draftPrefix, d.id).catch(() => {});
        setBillDocuments([]);
        setDocumentBusy(false);
        setDocumentSaveError('');
        setPurchaseCards([emptyCard()]);
        setPurchaseExpectedTotal(undefined);
        // Owner, 22 Dec: the supplier goes too, so the next bill never lands on the last party by itself.
        setPurchaseSupplier('');
        setPurchaseBillNo('');
        setPurchaseDiscount('');
        setPurchaseCharges([]);
        setPurchasePaymentType('credit');
        setPurchaseNotes('');
        setPurchaseEditOf('');
        setPurchaseEditLabel('');
        // The corrected bill's date is not the next bill's.
        if (editOf) setBusinessDate(shopToday || businessDate);
        contextNeedsReset.current = true;
      }
      const into = folded.current?.entry === request.clientId ? folded.current : null;
      if (draftPrefix) {
        try {
          clearPurchaseDrafts(draftPrefix, request.clientId);
          if (into) clearPurchaseDrafts(draftPrefix, into.draft);
          refreshDrafts();
        } catch (e) {
          setDraftError(
            `Purchase confirmed, but its old draft could not be removed: ${errorText(e)}.`,
          );
        }
      }
      if (request.clientId === purchaseClientId) {
        setDraftTouched(false);
        setDraftStatus('');
      }
      // The bill is confirmed, and its stock and supplier balance with it: free the form now. Its sale prices go in
      // one request after it; the lists only update what is shown (see settlePost).
      supplierBillsPrefetch.current = null;
      if (request.partyId) void supplierBillsRead(request.shopId, request.partyId);
      const carried =
        editOf && outcome.kind === 'committed'
          ? ((outcome.value as { carriedPaise?: number }).carriedPaise ?? 0)
          : 0;
      const itemsLabel = `${lineCount} item${lineCount === 1 ? '' : 's'}`;
      const corrected = `Bill corrected (${itemsLabel}). The original bill is void and replaced;`;
      const carriedNote = carried
        ? ` Its payment of ${rupees(carried)} now counts against the corrected bill.`
        : '';
      const posted = editOf
        ? `${corrected} stock and supplier balance updated.${carriedNote}${into?.note ?? ''}`
        : `Purchase posted (${itemsLabel}) and stock updated.${paidNote}`;
      const prices = plansOf(request.shopId, request.clientId).reduce(
        (n, p) => n + p.writes.length,
        0,
      );
      const interim = prices
        ? `${posted} Saving ${prices} sale price${prices === 1 ? '' : 's'}…`
        : posted;
      setMessage(interim);
      const postedId =
        outcome.kind === 'committed'
          ? typeof outcome.value === 'string'
            ? outcome.value
            : (outcome.value as { billId?: string }).billId
          : undefined;
      void settlePost(
        seq,
        request.shopId,
        request.clientId,
        interim,
        (extra) => posted + extra,
        () => {
          // Open the saved bill (the same view as tapping it in Bills) to check it at once.
          if (postedId && openBillAfterPost())
            route(`${appRoute.purchases}?bill=${encodeURIComponent(postedId)}`);
        },
      );
    } finally {
      setPurchaseBusy(false);
    }
  }
  // Quick bill: one total to the supplier's ledger now (and paid now when Cash/UPI); no stock moves. The request id is
  // the form's purchaseClientId, so pressing Post again after an unknown answer can never post it twice.
  const quickTried = useRef('');
  async function postQuick(form: HTMLFormElement) {
    if (!shopId) return;
    if (!online) {
      setError("A quick bill needs the internet: it goes to the supplier's ledger now.");
      return;
    }
    let totalPaise: number;
    try {
      totalPaise = parseRupeesToPaise(quickTotal.trim());
    } catch {
      totalPaise = 0;
    }
    if (!(totalPaise > 0)) {
      setError('Enter the quick bill total in rupees, more than zero.');
      return;
    }
    const f = new FormData(form);
    const partyId = String(f.get('partyId') || '');
    if (!partyId) {
      setError("Choose the supplier: a quick bill goes to the supplier's ledger.");
      return;
    }
    const clientId = purchaseClientId;
    // A quick bill puts its whole total on the supplier's account, so one that is already saved is asked about. Not on
    // a retry: the earlier try may be the very bill that is found, and the same id cannot post twice.
    if (quickTried.current !== clientId) {
      const go = await clearOfDuplicates({
        partyId,
        billNo: String(f.get('billNo') || '').trim() || null,
        businessDate: String(f.get('date') || '') || shopToday,
        totalPaise,
        ownId: null,
        sameTotal: true,
        as: 'quick',
      });
      if (!go) return;
    }
    quickTried.current = clientId;
    supplierBillsPrefetch.current = null;
    setPurchaseBusy(true);
    try {
      const outcome = await postQuickPurchaseOutcome({
        shopId,
        clientId,
        partyId,
        billNo: String(f.get('billNo') || ''),
        businessDate: String(f.get('date') || '') || null,
        paymentType: purchasePaymentType,
        notes: purchaseNotes,
        totalPaise,
        images: billDocuments.map((d) => d.path),
      });
      if (outcome.kind === 'unknown') {
        setError(
          `No clear answer from the server (${outcome.message}). Press Post again: it is sent with the same id, so it cannot post twice.`,
        );
        return;
      }
      if (outcome.kind === 'rejected') {
        // Nothing was posted by this try, so a changed bill is checked again.
        quickTried.current = '';
        setError(
          /PAYLOAD_MISMATCH/.test(outcome.message)
            ? 'This bill was changed after an earlier try that may already have posted. Check Bills before entering it again.'
            : outcome.message,
        );
        return;
      }
      const party = parties.find((p) => p.id === partyId)?.name ?? 'the supplier';
      if (clientId === purchaseClientId) {
        setPurchaseClientId(crypto.randomUUID());
        for (const d of billDocuments) void removeLocalDocument(draftPrefix, d.id).catch(() => {});
        setBillDocuments([]);
        setDocumentBusy(false);
        setDocumentSaveError('');
        setPurchaseSupplier('');
        setPurchaseBillNo('');
        setPurchasePaymentType('credit');
        setPurchaseNotes('');
        setDraftTouched(false);
        setDraftStatus('');
      }
      // Its draft goes too, or it could be resumed and sent again under an id that is already used.
      if (draftPrefix) {
        clearPurchaseDrafts(draftPrefix, clientId);
        refreshDrafts();
      }
      setError('');
      setMessage(
        `Quick bill posted: ${rupees(totalPaise)} to ${party}'s ledger${outcome.value.paymentId ? `, paid by ${PAYMENT_LABEL[purchasePaymentType]}` : ''}. Add its items later from Bills → ⚡ Items pending.`,
      );
      onPurchasePosted?.();
    } finally {
      setPurchaseBusy(false);
    }
  }
  // Offline edit of a posted bill (mig 0072): queued with the bill's version read when the edit was opened.
  // Nothing changes locally (stock, balances, the bill list) until the server confirms; a changed bill is
  // refused and shown with the full form ("Redo this edit").
  async function saveEditOffline(request: PendingPurchaseV2) {
    const version = editVersion.current;
    if (!version || !purchaseEditOf) return;
    const into = folded.current?.entry === request.clientId ? folded.current : null;
    setPurchaseBusy(true);
    setMessage('');
    try {
      const supplier = parties.find((p) => p.id === request.partyId);
      await queueBillChangeOffline({
        clientId: request.clientId,
        shopId: request.shopId,
        kind: 'edit',
        billId: purchaseEditOf,
        billLabel: purchaseEditLabel || purchaseEditOf.slice(0, 8),
        baseVersion: version,
        request: { ...request, originalId: purchaseEditOf },
        form: {
          supplierName: supplier?.name ?? null,
          billNo: request.billNo ?? null,
          businessDate: request.businessDate ?? businessDate,
          paymentType: request.paymentType ?? 'credit',
          notes: request.notes ?? null,
          discountPaise: request.discountPaise ?? 0,
          charges: request.charges ?? [],
          lines: sentLines.map((l) => ({
            itemName: l.item.name,
            qty: l.qty,
            unitName: lineUnitName(l.item, l.unitLevel, l.pack),
            unitPricePaise: l.unitPricePaise,
            discountBp: l.discountBp,
            gstBp: l.gstBp,
          })),
        },
      });
    } catch (e) {
      setError(`Not saved on this device: ${errorText(e)}`);
      setPurchaseBusy(false);
      return;
    }
    try {
      if (draftPrefix) {
        clearPurchaseDrafts(draftPrefix, request.clientId);
        if (into) clearPurchaseDrafts(draftPrefix, into.draft);
        refreshDrafts();
      }
    } catch {
      // The edit is queued; a leftover draft of it is listed and can be discarded.
    }
    const label = purchaseEditLabel;
    editVersion.current = null;
    setPurchaseClientId(crypto.randomUUID());
    // Its photos are uploaded already (checked before): the queued edit names them, the next bill must not.
    for (const d of billDocuments) void removeLocalDocument(draftPrefix, d.id).catch(() => {});
    setBillDocuments([]);
    setDocumentBusy(false);
    setDocumentSaveError('');
    setBusinessDate(shopToday || businessDate);
    setPurchaseCards([emptyCard()]);
    setPurchaseExpectedTotal(undefined);
    setPurchaseSupplier('');
    setPurchaseBillNo('');
    setPurchaseDiscount('');
    setPurchaseCharges([]);
    setPurchasePaymentType('credit');
    setPurchaseNotes('');
    setPurchaseEditOf('');
    setPurchaseEditLabel('');
    setDraftTouched(false);
    setDraftStatus('');
    contextNeedsReset.current = true;
    setPurchaseBusy(false);
    setMessage(
      `Edit saved on this device — will sync (bill ${label}). The bill, stock and supplier balance change only after it syncs, and only if the bill was not changed elsewhere meanwhile.${into?.note ?? ''}`,
    );
  }
  // Saves a new bill on this device (one record + one outbox row) and clears the form as a post would. The
  // photos stay in the device store until the bill syncs; the sync engine uploads them and posts the bill.
  async function saveOffline(request: PendingPurchaseV2, lineCount: number) {
    if (!draftPrefix) return;
    setPurchaseBusy(true);
    setMessage('');
    try {
      // The same core computation the adapter sends and the server checks (DSB_TOTAL_MISMATCH otherwise).
      const totalPaise = purchaseBillTotals({
        lines: request.lines,
        discountPaise: request.discountPaise ?? 0,
        charges: request.charges ?? [],
      }).totalPaise;
      const supplier = parties.find((p) => p.id === request.partyId);
      await queuePurchaseOffline({
        clientId: request.clientId,
        shopId: request.shopId,
        request,
        draft: draftSnapshot,
        documentScope: draftPrefix,
        documents: billDocuments.map((d) => ({ ...d })),
        supplierName: supplier?.name ?? null,
        billNo: request.billNo ?? null,
        businessDate: request.businessDate ?? businessDate,
        paymentType: request.paymentType ?? 'credit',
        totalPaise,
        lines: sentLines.map((l) => ({
          itemId: l.item.id,
          itemName: l.item.name,
          qty: l.qty,
          unitName: lineUnitName(l.item, l.unitLevel, l.pack),
        })),
      });
    } catch (e) {
      setError(`Not saved on this device: ${errorText(e)}`);
      setPurchaseBusy(false);
      return;
    }
    try {
      clearPurchaseDrafts(draftPrefix, request.clientId);
      refreshDrafts();
    } catch {
      // The bill is queued; a leftover draft of it is listed and can be discarded.
    }
    // The photo bytes now belong to the queued bill: they are NOT removed here.
    setPurchaseClientId(crypto.randomUUID());
    setBillDocuments([]);
    setDocumentBusy(false);
    setDocumentSaveError('');
    setPurchaseCards([emptyCard()]);
    setPurchaseExpectedTotal(undefined);
    setPurchaseSupplier('');
    setPurchaseBillNo('');
    setPurchaseDiscount('');
    setPurchaseCharges([]);
    setPurchasePaymentType('credit');
    setPurchaseNotes('');
    setDraftTouched(false);
    setDraftStatus('');
    contextNeedsReset.current = true;
    setPurchaseBusy(false);
    const paid =
      request.paymentType && request.paymentType !== 'credit'
        ? ` Paid by ${PAYMENT_LABEL[request.paymentType]} — recorded with the bill when it syncs.`
        : '';
    setMessage(
      `Saved on this device — will sync (${lineCount} item${lineCount === 1 ? '' : 's'}).${paid}`,
    );
  }
  async function changePrice(ev: Event) {
    ev.preventDefault();
    if (!shopId) {
      setError('Shop data is still loading.');
      return;
    }
    if (!selected || !selectedItem) return;
    const f = new FormData(ev.currentTarget as HTMLFormElement);
    const unitLevel = Number(f.get('unitLevel')) as 1 | 2 | 3;
    const entry: PendingPrice = {
      clientId: crypto.randomUUID(),
      tenantId,
      userId: saleUser,
      itemId: selected,
      itemName: selectedItem.name,
      shopId,
      kind: String(f.get('kind')) as ItemPrice['kind'],
      unitLevel,
      unitName:
        (unitLevel === 3 ? selectedItem.unit3 : unitLevel === 2 ? selectedItem.unit2 : null) ||
        selectedItem.unit1,
      pricePaise: paise(String(f.get('price'))),
      at: Date.now(),
    };
    // The price the user saw before this change (unknown while the item's prices are not loaded).
    entry.beforePaise =
      !pricesLoading && !pricesFailed ? currentPriceFor(entry, prices) : undefined;
    setPriceSaving(true);
    setMessage('Saving price…');
    try {
      await sendPriceEntry(entry);
      setMessage(`${entry.itemName}: Price history updated atomically.`);
    } catch (e) {
      setMessage('');
      setError(`${entry.itemName}: ${errorText(e)}`);
      // A refusal shown here was definitely not written: nothing to check on a later visit.
      if (e instanceof PriceRefusedError) forgetPendingPrice(entry.clientId);
    } finally {
      setPriceSaving(false);
    }
  }
  // Tells the Items list to read this item's sale price again.
  const [priceChanged, setPriceChanged] = useState({ id: '', n: 0 });
  async function sendPriceEntry(entry: PendingPrice) {
    await sendPendingPrice(entry, (p) =>
      setItemPrice({
        itemId: p.itemId,
        shopId: p.shopId,
        kind: p.kind,
        unitLevel: p.unitLevel,
        pricePaise: p.pricePaise,
        clientId: p.clientId,
      }),
    );
    forgetPendingPrice(entry.clientId);
    setUnsurePrices((v) => v.filter((u) => u.clientId !== entry.clientId));
    if (selectedRef.current === entry.itemId) {
      const updatedPrices = await listCurrentPrices(entry.itemId).catch(() => null);
      if (updatedPrices && selectedRef.current === entry.itemId) setPrices(updatedPrices);
    }
    reloadSalePrices();
    setPriceChanged((v) => ({ id: entry.itemId, n: v.n + 1 }));
  }
  // Retry re-reads the server's price first: if it already holds the user's price the record is
  // forgotten ("Already saved"); if it is no longer the price the user saw before the change, nothing is
  // sent until the user taps "Replace" for exactly that current price. Same client id every time.
  async function retryUnsurePrice(p: UnsurePrice, replace = false) {
    setError('');
    const patch = (over: Partial<UnsurePrice>) =>
      setUnsurePrices((v) => v.map((u) => (u.clientId === p.clientId ? { ...u, ...over } : u)));
    const what = `${p.itemName} ${p.kind} ${rupees(p.pricePaise)} per ${p.unitName}`;
    const current = await listCurrentPrices(p.itemId).catch(() => null);
    if (!current) {
      patch({ failure: 'Could not read the current price. Check the connection and Retry.' });
      return;
    }
    const status = unsureStatus(p, current);
    if (status.state === 'applied') {
      forgetPendingPrice(p.clientId);
      setUnsurePrices((v) => v.filter((u) => u.clientId !== p.clientId));
      setMessage(`Already saved: ${what}.`);
      return;
    }
    if (status.state === 'changed' && !(replace && p.changed && p.nowPaise === status.nowPaise)) {
      patch({ nowPaise: status.nowPaise, changed: true, failure: undefined });
      return;
    }
    try {
      await sendPriceEntry(p);
      setMessage(`Price saved: ${what}.`);
    } catch (e) {
      if (e instanceof PriceRefusedError) forgetPendingPrice(p.clientId);
      patch({ failure: errorText(e) });
    }
  }
  function dismissUnsurePrice(p: PendingPrice) {
    forgetPendingPrice(p.clientId);
    setUnsurePrices((v) => v.filter((u) => u.clientId !== p.clientId));
  }
  async function changeImage(ev: Event) {
    const file = (ev.currentTarget as HTMLInputElement).files?.[0];
    if (!file || !selectedItem) return;
    try {
      const blob = await compressItemImage(file);
      const path = await replaceItemImage({
        tenantId,
        itemId: selectedItem.id,
        blob,
        oldPath: selectedItem.image_path,
      });
      setMessage(`${selectedItem.name}: Image stored (${Math.round(blob.size / 1024)} KB).`);
      setItems((v) => v.map((i) => (i.id === selectedItem.id ? { ...i, image_path: path } : i)));
    } catch (e) {
      setError(`${selectedItem.name}: ${errorText(e)}`);
    }
  }
  async function changeTaxRate(ev: Event) {
    ev.preventDefault();
    if (!selectedItem) return;
    const f = new FormData(ev.currentTarget as HTMLFormElement);
    try {
      const bp = parsePercentBp(String(f.get('gstPercent') || '')) ?? 0;
      const rate = await setItemTaxRate(selectedItem.id, bp);
      setItems((v) => v.map((i) => (i.id === selectedItem.id ? { ...i, tax_rate_bp: rate } : i)));
      setMessage(`${selectedItem.name}: GST rate saved: ${percentText(rate)}%.`);
    } catch (e) {
      setError(`${selectedItem.name}: ${errorText(e)}`);
    }
  }
  const [archived, setArchived] = useState<{ id: string; name: string }[] | null>(null);
  async function loadArchived() {
    try {
      setArchived(await listArchivedItems());
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function restoreArchived(id: string, name: string) {
    try {
      await restoreItem(id);
      setArchived((v) => (v ?? []).filter((a) => a.id !== id));
      setItems(await listItems());
      setMessage(
        `Restored ${name}. It is back in search and billing (publish it again for the online shop).`,
      );
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function archiveSelectedItem() {
    if (!selectedItem) return;
    const group = isGroup(selectedItem);
    if (Number(selectedStock) !== 0 && !group) {
      setError(
        `${selectedItem.name} still has ${selectedStock} in stock. Sell, return or count it to 0 first, then archive.`,
      );
      return;
    }
    if (
      !window.confirm(
        group
          ? `Archive the group ${selectedItem.name}? Its items stay, with their stock and prices, and are billed by their own names.`
          : `Archive ${selectedItem.name}? It disappears from search, billing and the online shop. Old bills and reports keep it.`,
      )
    )
      return;
    try {
      await archiveMaster('items', selectedItem.id);
      const gone = selectedItem.id;
      setItems((v) =>
        v
          .filter((i) => i.id !== gone)
          .map((i) => (i.group_id === gone ? { ...i, group_id: null } : i)),
      );
      setSelected('');
      setMessage(`Archived ${selectedItem.name}.`);
    } catch (e) {
      setError(errorText(e));
    }
  }
  async function changeMinStock(ev: Event) {
    ev.preventDefault();
    if (!selectedItem) return;
    const f = new FormData(ev.currentTarget as HTMLFormElement);
    try {
      const updated = await setItemMinStock(selectedItem.id, Number(f.get('minStock')));
      setItems((v) => v.map((i) => (i.id === updated.id ? updated : i)));
      setMessage(`${selectedItem.name}: Reorder threshold saved.`);
    } catch (e) {
      setError(`${selectedItem.name}: ${errorText(e)}`);
    }
  }

  if (accountChanged)
    return (
      <p role="alert">
        Your signed-in account changed. Reload to open purchases for the current account.
      </p>
    );
  // Shown on the page, or inside the item sheet while it covers the page.
  const notices = (
    <>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {priceSaving && <p class="muted">Saving price… it finishes even if you leave this screen.</p>}
      {unsurePrices.map((p) => (
        <p role="alert" key={p.clientId}>
          {p.failure ? 'Price not saved' : 'Price may not be saved'}: {p.itemName} ({p.kind}{' '}
          {rupees(p.pricePaise)} per {p.unitName}).{p.failure ? ` ${p.failure}` : ''}{' '}
          {p.changed && (
            <strong>
              Now {p.nowPaise == null ? 'no price' : rupees(p.nowPaise)} — set elsewhere.{' '}
            </strong>
          )}
          {p.changed ? (
            <button type="button" onClick={() => void retryUnsurePrice(p, true)}>
              Replace with {rupees(p.pricePaise)}
            </button>
          ) : (
            <button type="button" onClick={() => void retryUnsurePrice(p)}>
              Retry price
            </button>
          )}{' '}
          <button type="button" onClick={() => dismissUnsurePrice(p)}>
            Dismiss
          </button>
        </p>
      ))}
    </>
  );
  const sheetOpen = !purchaseOnly && view === 'items' && !!selectedItem;
  const Container = purchaseOnly ? 'section' : 'main';
  return (
    <Container>
      {!purchaseOnly && <h1>Items & stock</h1>}
      {!purchaseOnly && (
        <TaskTabs
          label="Stock tasks"
          value={view}
          onChange={setView}
          options={[
            { value: 'items', label: 'Items' },
            { value: 'purchase', label: 'Purchases' },
            { value: 'suppliers', label: 'Suppliers' },
            { value: 'advanced', label: 'Advanced' },
          ]}
        />
      )}
      {(purchaseLocked || purchaseStorageBlocked) && (
        <p role="alert" class="pending-note">
          A purchase is waiting for confirmation.{' '}
          <button type="button" onClick={reviewPendingPurchase}>
            Review pending purchase
          </button>
        </p>
      )}
      {!purchaseOnly && (
        <div hidden={view !== 'items'}>
          <ItemsBrowser
            items={items}
            stock={stockMap}
            cartons={cartons}
            shopId={shopId}
            canSeeCosts={canSeePurchasePrices}
            onOpen={openItemSheet}
            priceChanged={priceChanged}
            addForm={
              <details id="stock-add-item">
                <summary>Add item</summary>
                <p class="muted">{ITEM_UNITS_HINT}</p>
                <form onSubmit={addItem}>
                  <label>
                    {ITEM_FIELD_LABELS.name}{' '}
                    <input name="name" placeholder={ITEM_FIELD_LABELS.name} required />
                  </label>{' '}
                  <label>
                    SKU <input name="sku" placeholder="SKU" />
                  </label>{' '}
                  <UnitFields suggestions={unitSuggestions} learned={learnedUnitPresets} />{' '}
                  <label>
                    GST %{' '}
                    <input
                      name="gstPercent"
                      inputMode="decimal"
                      placeholder="0"
                      aria-label="GST %"
                    />
                  </label>{' '}
                  <button disabled={!tenantId}>Create item</button>
                </form>
              </details>
            }
          />
        </div>
      )}
      {!purchaseOnly && <SnapshotNote at={snapshotAt} failed={snapshotFailed} />}
      {!sheetOpen && notices}
      {priceRetries.map((r) => {
        const w = r.write;
        const what = `${w.itemName} (${w.kind} ${rupees(w.pricePaise)} per ${w.unitName})`;
        const load = saleLoads[w.itemId];
        const now =
          load?.state === 'ok'
            ? currentPricePaise(load.prices, r.shop, w.kind, w.unitLevel, w.pack)
            : null;
        const text = {
          failed: `Bill saved. Sale price not updated for ${what}.`,
          check: `Sale price for ${what} was entered with a bill and not written. Check that the bill was posted, then Retry or Discard.`,
          late: `Bill saved. Sale price for ${what} was not written: it was entered more than a day before the bill was confirmed. Retry to write it now, or Discard.`,
          expired: `Sale price for ${what} was not written and has expired.`,
          refused: `Sale price for ${what} cannot be written: ${r.message}.`,
        }[r.state];
        return (
          <div class="alert price-retry" role="alert" key={entryId(r.key, w.clientId)}>
            <span>
              {text}{' '}
              <small class="muted">
                Entered {ageText(r.savedAt, Date.now())} · Now{' '}
                {load?.state === 'ok' ? (now === null ? 'no price' : rupees(now)) : '…'}
                {RETRYABLE.has(r.state) && r.message ? ` · ${r.message}` : ''}
              </small>
            </span>
            <span class="price-retry-actions">
              {RETRYABLE.has(r.state) && (
                <button
                  type="button"
                  aria-label={`Retry sale price for ${w.itemName}`}
                  disabled={!!priceRetryBusy}
                  onClick={() => void retryPrice(r)}
                >
                  {priceRetryBusy === w.clientId ? 'Retrying…' : 'Retry'}
                </button>
              )}
              <button
                type="button"
                aria-label={`Discard sale price for ${w.itemName}`}
                disabled={priceRetryBusy === w.clientId}
                onClick={() => discardPrice(r)}
              >
                Discard
              </button>
            </span>
          </div>
        );
      })}
      <section hidden={purchaseOnly || view !== 'advanced'} aria-label="Import old DSB backup">
        <h2>Import old DSB backup</h2>
        <p class="hint field">
          Shop-test setup only. This imports the current item master, sale prices, current stock,
          suppliers and real customers. It does not copy historical purchase bills, sales invoices
          or payments.
        </p>
        <input
          aria-label="Choose DSB backup JSON"
          type="file"
          accept=".json,application/json"
          onChange={chooseLegacyBackup}
        />
        {legacyPlan && (
          <div class="card">
            <strong>{legacyFileName}</strong>
            <br />
            Ready: {legacyPlan.items.length} items · {legacyPlan.parties.length} suppliers ·{' '}
            {legacyPlan.customers.length} customers ·{' '}
            {legacyPlan.items.reduce((n, i) => n + i.prices.length, 0)} price rows ·{' '}
            {legacyPlan.items.filter((i) => i.openingStockSmallest > 0).length} positive stock
            balances.
            {legacyPlan.warnings.length > 0 && (
              <>
                <p>
                  <strong>{legacyPlan.warnings.length} warnings</strong> (nothing is silently
                  guessed):
                </p>
                <ul>
                  {legacyPlan.warnings.slice(0, 6).map((w, n) => (
                    <li key={n}>{w}</li>
                  ))}
                </ul>
                {legacyPlan.warnings.length > 6 && (
                  <p>
                    …and {legacyPlan.warnings.length - 6} more. Items without a usable sale price
                    remain unsellable until a price is added.
                  </p>
                )}
              </>
            )}
            <p>
              <button
                type="button"
                class="primary"
                disabled={legacyBusy || !shopId}
                onClick={() => void runLegacyImport()}
              >
                {legacyBusy ? 'Importing…' : 'Import checked backup'}
              </button>
            </p>
          </div>
        )}
      </section>
      {!purchaseOnly && view === 'items' && canSetSalePrices && (
        <details
          onToggle={(e) => {
            if ((e.currentTarget as HTMLDetailsElement).open) void loadArchived();
          }}
        >
          <summary>Archived items</summary>
          {archived === null ? (
            <p class="muted">Loading…</p>
          ) : archived.length === 0 ? (
            <p class="muted">No archived items.</p>
          ) : (
            <ul class="plain-list">
              {archived.map((a) => (
                <li key={a.id}>
                  {a.name}{' '}
                  <button type="button" onClick={() => void restoreArchived(a.id, a.name)}>
                    Restore
                  </button>
                </li>
              ))}
            </ul>
          )}
        </details>
      )}
      {!purchaseOnly && view === 'items' && selectedItem && (
        <ItemSheet
          key={selectedItem.id}
          item={selectedItem}
          stock={stockMap ? (stockMap.get(selectedItem.id) ?? 0) : null}
          shopId={shopId}
          role={membershipRole}
          today={shopToday}
          prices={{
            rows: prices,
            state: pricesLoading ? 'loading' : pricesFailed ? 'failed' : 'ok',
          }}
          startEditing={startEditing}
          onClose={() => setSelected('')}
          items={items}
          onGroupChanged={groupChanged}
          notices={notices}
          edit={
            <div id="stock-item-details">
              <details key={`fix-box:${selectedItem.id}`} class="item-fix-box">
                <summary>Name, units and pack size</summary>
                <ItemFixForm
                  key={`fix:${selectedItem.id}:${describeItemUnits(selectedItem)}:${selectedItem.name}`}
                  item={selectedItem}
                  items={items}
                  aria=""
                  id="sheet"
                  learned={learnedUnitPresets}
                  disabled={!tenantId}
                  onSave={editItem}
                  onCreate={createItemFromCard}
                  onDone={(saved, how, pricesLeft) => {
                    setMessage(
                      `Saved ${saved.name}${how === 'new' ? ' as a new item' : ''}.${
                        pricesLeft ? ' Its sale prices were for the old units: set them again.' : ''
                      }`,
                    );
                    if (how !== 'changed') setSelected(saved.id);
                  }}
                />
              </details>
              {canSetSalePrices && !isGroup(selectedItem) && (
                <ItemGroupBox
                  key={`group:${selectedItem.id}`}
                  item={selectedItem}
                  items={items}
                  shopId={shopId}
                  disabled={!tenantId}
                  onChanged={groupChanged}
                />
              )}
              <label>
                Photo <input type="file" accept="image/*" onChange={changeImage} />
              </label>
              <form key={`price:${selectedItem.id}`} onSubmit={changePrice}>
                <select name="kind">
                  <option value="retail">Retail</option>
                  <option value="wholesale">Wholesale</option>
                  <option value="mrp">MRP</option>
                  <option value="cost_last">Last cost</option>
                </select>{' '}
                <select aria-label="Unit" name="unitLevel">
                  <option value="1">{selectedItem.unit1}</option>
                  {selectedItem.unit2 && <option value="2">{selectedItem.unit2}</option>}
                  {selectedItem.unit3 && <option value="3">{selectedItem.unit3}</option>}
                </select>{' '}
                <label>
                  ₹ price{' '}
                  <input
                    name="price"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="₹ price"
                    required
                  />
                </label>{' '}
                <button disabled={!shopId || priceSaving}>Set price</button>
              </form>
              <form key={`barcode:${selectedItem.id}`} onSubmit={addBarcode}>
                <label>
                  Barcode <input name="barcode" placeholder="Barcode" required ref={barcodeInput} />
                </label>{' '}
                <CameraScanner
                  onCode={(code) => {
                    if (barcodeInput.current) barcodeInput.current.value = code;
                    setMessage(`Scanned ${code}. Check the unit, then link the barcode.`);
                  }}
                />{' '}
                <select aria-label="Unit" name="unitLevel">
                  <option value="1">{selectedItem.unit1}</option>
                  {selectedItem.unit2 && <option value="2">{selectedItem.unit2}</option>}
                  {selectedItem.unit3 && <option value="3">{selectedItem.unit3}</option>}
                </select>{' '}
                <button disabled={!tenantId}>Link barcode</button>
              </form>
              <form key={`gst:${selectedItem.id}`} onSubmit={changeTaxRate}>
                <label>
                  Item GST %{' '}
                  <input
                    name="gstPercent"
                    inputMode="decimal"
                    defaultValue={percentText(selectedItem.tax_rate_bp ?? 0)}
                  />
                </label>{' '}
                <button disabled={!tenantId}>Save GST rate</button>
              </form>
              <form onSubmit={changeMinStock}>
                <label>
                  Reorder threshold (
                  {selectedItem.unit3 || selectedItem.unit2 || selectedItem.unit1}){' '}
                  <input
                    name="minStock"
                    type="number"
                    min="0"
                    step="any"
                    defaultValue={selectedItem.min_stock}
                    key={selectedItem.id}
                  />
                </label>{' '}
                <button disabled={!shopId}>Save reorder threshold</button>
              </form>
              <button type="button" class="danger" onClick={() => void archiveSelectedItem()}>
                Archive item
              </button>
            </div>
          }
        />
      )}
      <section hidden={purchaseOnly || view !== 'suppliers'}>
        <h2>Suppliers</h2>
        <form onSubmit={addParty}>
          <label>
            Supplier name <input name="name" placeholder="Supplier name" required />
          </label>{' '}
          <label>
            Phone <input name="phone" placeholder="Phone" />
          </label>{' '}
          <label>
            GSTIN <input name="gstin" placeholder="GSTIN" />
          </label>{' '}
          <button disabled={!tenantId}>Create supplier</button>
        </form>
      </section>
      {purchaseOnly && !purchaseBatch && (
        <details class="card purchase-add-supplier">
          <summary>Add a supplier</summary>
          <form onSubmit={addParty}>
            <label>
              Supplier name
              <input name="name" placeholder="New supplier name" required />
            </label>
            <label>
              Phone
              <input name="phone" type="tel" />
            </label>
            <label>
              GSTIN
              <input name="gstin" />
            </label>
            <button
              disabled={
                purchaseLocked ||
                contextBusy ||
                !purchaseContextReady ||
                !catalogLoaded ||
                !tenantId
              }
            >
              Create & select supplier
            </button>
          </form>
        </details>
      )}
      <section
        class={purchaseDraftsView ? 'purchase-entry drafts-only' : 'purchase-entry'}
        hidden={view !== 'purchase'}
        data-purchase-ready={purchaseOnly && catalogLoaded && !editLocked ? 'true' : 'false'}
        data-suppliers-saved={suppliersSaved ? 'true' : 'false'}
        onInput={() => setDraftTouched(true)}
        onChange={() => setDraftTouched(true)}
      >
        <h2>{purchaseEditOf || lockedEditOf ? 'Edit bill' : 'Post purchase'}</h2>
        {purchaseLocked && (
          <div
            class="alert pending-purchase drafts-space"
            role="alert"
            id="pending-purchase"
            tabIndex={-1}
          >
            <p>
              <strong>
                {lockedEditOf ? 'A bill correction' : 'Your last purchase'} is waiting for
                confirmation.
              </strong>{' '}
              We did not get the shop's answer, so it may already be saved. The form is locked until
              you press “Retry same {lockedEditOf ? 'edit' : 'purchase'}” below. That never records
              the bill twice.
            </p>
            {pendingSummary && (
              <p class="pending-summary">
                {pendingSupplier ? `${pendingSupplier} · ` : ''}
                {pendingSummary.billNo ? `Bill no. ${pendingSummary.billNo} · ` : ''}
                {pendingSummary.items} item{pendingSummary.items === 1 ? '' : 's'}
                {pendingSummary.totalPaise !== null && (
                  <>
                    {' · '}
                    <strong class="num">{rupees(pendingSummary.totalPaise)}</strong>
                  </>
                )}
              </p>
            )}
            {lockedV2 && lockedV2.paymentType && lockedV2.paymentType !== 'credit' && (
              <p>
                This bill was sent as a {PAYMENT_LABEL[lockedV2.paymentType]} bill. A retry records
                its payment only once.
              </p>
            )}
            {lockedPurchase.current &&
              pendingImages(lockedPurchase.current).map((path) => (
                <BillDocumentPreview key={path} path={path} />
              ))}
          </div>
        )}
        {purchaseOnly && shopId && (
          <OfflinePurchasesPanel
            shopId={shopId}
            draftPrefix={draftPrefix}
            onDraftSaved={refreshDrafts}
          />
        )}
        {lockedEditOf && (
          <p class="card" data-testid="editing-bill-locked" role="status">
            An unconfirmed bill edit is locked in this form. Retry sends the same edit: it replaces
            the original bill once, never twice.
          </p>
        )}
        {purchaseEditOf && !purchaseLocked && (
          <p
            class="card"
            data-testid="editing-bill"
            role="status"
            data-offline={editVersion.current ? 'ready' : 'unavailable'}
          >
            Editing bill {purchaseEditLabel}. Saving posts the corrected bill and voids the original
            together; a payment on it moves to the corrected bill.{' '}
            <a href={appRoute.purchases}>Cancel</a>
          </p>
        )}
        {draftError && (
          <p class="drafts-space" role="alert">
            {draftError}
          </p>
        )}
        {!purchaseLocked && draftStatus && (
          <p class="muted" aria-live="polite">
            {draftStatus}
          </p>
        )}
        {unreadableDrafts.length > 0 && (
          <div class="card drafts-space" role="alert" aria-label="Unreadable purchase drafts">
            <p>
              {unreadableDrafts.length} saved draft
              {unreadableDrafts.length === 1 ? ' is' : 's are'} unreadable on this device. It cannot
              be resumed; your other drafts are listed normally.
            </p>
            {unreadableDrafts.map((key) => (
              <button
                type="button"
                key={key}
                disabled={purchaseLocked || contextBusy}
                onClick={() => {
                  if (!confirm('Discard this unreadable draft? It cannot be recovered.')) return;
                  try {
                    removePurchaseDraft(key);
                    refreshDrafts();
                  } catch (e) {
                    setDraftError(`Draft could not be discarded: ${errorText(e)}.`);
                  }
                }}
              >
                Discard unreadable draft
              </button>
            ))}
          </div>
        )}

        {purchaseOnly && purchaseContextActive && shopToday && purchaseBatch && (
          <BatchPurchaseEntry
            open={purchaseBatch}
            items={buyable}
            parties={parties}
            today={shopToday}
            draftPrefix={draftPrefix}
            disabled={
              purchaseLocked ||
              contextBusy ||
              !purchaseContextReady ||
              accountChanged ||
              !catalogLoaded
            }
            onSaved={refreshDrafts}
          />
        )}
        {purchaseDraftsView === 'ai' && shopId && shopToday && canSetSalePrices && (
          <AiDraftsPanel
            shopId={shopId}
            suppliers={rankedPurchaseParties(parties, recentBills, shopToday)}
            items={buyable}
            parties={parties}
            today={shopToday}
            draftPrefix={draftPrefix}
            isOwner={isOwner}
            existing={savedDrafts}
            disabled={
              purchaseLocked ||
              purchaseBusy ||
              contextBusy ||
              !purchaseContextReady ||
              accountChanged ||
              !catalogLoaded
            }
            onReload={reloadLists}
            onSaved={refreshDrafts}
            onOpen={(saved, lists) => {
              refreshDrafts();
              resumeDraft(saved, lists);
            }}
          />
        )}
        {purchaseDraftsView === 'saved' && !savedDrafts.length && (
          <p class="card drafts-space">No saved drafts on this device.</p>
        )}
        {purchaseDraftsView === 'saved' && savedDrafts.length > 0 && (
          <details class="card drafts-space" aria-label="Saved purchase drafts" open>
            <summary data-count={savedDrafts.length}>Saved purchase drafts</summary>
            <p class="hint">
              Unposted work on this device, for your account and this shop. Resume to review;
              nothing posts automatically.
            </p>
            {discardableDrafts().length > 0 && (
              <button
                type="button"
                disabled={purchaseLocked || contextBusy}
                onClick={() => {
                  const old = discardableDrafts();
                  if (
                    !confirm(
                      `Discard ${old.length} unposted draft${old.length === 1 ? '' : 's'} saved more than 30 days ago? This cannot be undone.`,
                    )
                  )
                    return;
                  try {
                    removePurchaseDrafts(old.map((s) => s.key));
                    refreshDrafts();
                  } catch (e) {
                    setDraftError(`Old drafts could not be discarded: ${errorText(e)}.`);
                  }
                }}
              >
                Discard drafts older than 30 days
              </button>
            )}
            {savedDrafts
              .filter((s) => s.draft.clientId === purchaseClientId)
              .map((s) => (
                <div class="context-actions" key={s.key}>
                  <span>
                    Open in New Bill: {s.draft.billNo || 'Untitled purchase'} ·{' '}
                    {s.draft.cart.length} item{s.draft.cart.length === 1 ? '' : 's'}
                  </span>
                  <a class="button-link" href={appRoute.purchases + '?new=1'}>
                    Continue
                  </a>
                </div>
              ))}
            {savedDrafts
              .filter((s) => s.draft.clientId !== purchaseClientId)
              .map((s) => (
                <div class="context-actions" key={s.key}>
                  <span>
                    {s.draft.expectedTotalPaise ? 'Quick bill ' : ''}
                    {s.draft.billNo || 'Untitled purchase'} ·{' '}
                    {parties.find((p) => p.id === s.draft.supplier)?.name ??
                      (s.draft.supplierText
                        ? `${s.draft.supplierText}${partyNamed(s.draft.supplierText, parties) ? '' : ' (not in your list yet)'}`
                        : 'no supplier')}{' '}
                    · {s.draft.businessDate} ·{' '}
                    {s.draft.expectedTotalPaise
                      ? `paper total ${rupees(s.draft.expectedTotalPaise)} · `
                      : ''}
                    {s.draft.cart.length} item{s.draft.cart.length === 1 ? '' : 's'}
                    {draftDocuments(s.draft).length
                      ? ` · ${draftDocuments(s.draft).length} photo${draftDocuments(s.draft).length === 1 ? '' : 's'}`
                      : ''}{' '}
                    · saved {new Date(s.draft.savedAt).toISOString().slice(0, 10)}
                  </span>
                  <button
                    type="button"
                    disabled={
                      purchaseLocked ||
                      purchaseBusy ||
                      contextBusy ||
                      !purchaseContextReady ||
                      accountChanged ||
                      documentBusy ||
                      !catalogLoaded ||
                      !!purchaseStorageBlocked
                    }
                    onClick={() => resumeDraft(s)}
                  >
                    Resume draft
                  </button>
                  <button
                    type="button"
                    disabled={purchaseLocked || contextBusy}
                    onClick={() => {
                      if (!confirm('Discard this unposted draft snapshot?')) return;
                      try {
                        removePurchaseDraft(s.key);
                        // Its pending photos go with it unless another snapshot of this bill still lists them.
                        for (const id of unreferencedDocumentIds(
                          [s.draft],
                          savedDrafts.filter((o) => o.key !== s.key).map((o) => o.draft),
                        ).filter((id) => !billDocuments.some((b) => b.id === id)))
                          void removeLocalDocument(draftPrefix, id).catch(() => {});
                        refreshDrafts();
                      } catch (e) {
                        setDraftError(`Draft could not be discarded: ${errorText(e)}.`);
                      }
                    }}
                  >
                    Discard draft
                  </button>
                </div>
              ))}
          </details>
        )}
        <form
          ref={purchaseForm}
          hidden={purchaseBatch}
          onSubmit={addPurchase}
          onKeyDown={purchaseFormKeyDown}
        >
          <p class="muted shortcut-hint no-print">
            <kbd>Enter</kbd> next field · <kbd>↓</kbd> <kbd>↑</kbd> pick a match · <kbd>F2</kbd> add
            item · <kbd>F4</kbd> go to Post (then <kbd>Enter</kbd>)
          </p>
          {purchaseOnly && (!catalogLoaded || suppliersFrom === 'device') && (
            <p class="muted" role="status" data-testid="supplier-source">
              {!catalogLoaded
                ? 'Loading suppliers and items…'
                : `Offline: using the supplier list saved on this device (${parties.length} supplier${parties.length === 1 ? '' : 's'}, ${savedAgo(suppliersSavedAt)}). A supplier archived since then is refused when the bill syncs.`}
            </p>
          )}
          <fieldset disabled={editLocked} class="plain bill-head">
            <label class="bill-supplier">
              <small>Supplier</small>
              <select
                name="partyId"
                value={purchaseSupplier}
                onChange={(e) => setPurchaseSupplier(e.currentTarget.value)}
              >
                <option value="">No supplier</option>
                {parties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            {purchaseOnly && supplierOnBill && supplierOffer && (
              <div class="supplier-on-bill" data-testid="supplier-on-bill">
                <span>
                  On the bill: <strong>{supplierOnBill}</strong>
                </span>
                {supplierOffer.party && (
                  <button
                    type="button"
                    onClick={() => {
                      setPurchaseSupplier(supplierOffer.party!.id);
                      setDraftTouched(true);
                    }}
                  >
                    {supplierOffer.exact
                      ? `Use ${supplierOffer.party.name}`
                      : `Did you mean ${supplierOffer.party.name}?`}
                  </button>
                )}
                {supplierOffer.canAdd && (
                  <button
                    type="button"
                    disabled={addingSupplier || !online}
                    onClick={() => void addSupplierOnBill(supplierOnBill)}
                  >
                    {addingSupplier ? 'Adding…' : `+ Add ${supplierOnBill}`}
                  </button>
                )}
              </div>
            )}
            {purchaseOnly && aiNoteForBill && (
              <details class="ai-note">
                <summary>AI note</summary>
                <p>{aiNoteForBill}</p>
              </details>
            )}
            {/* Owner, 13 Nov: once a supplier is picked the chips step aside (tap the box to change). */}
            {purchaseOnly && !purchaseSupplier && (
              <div class="shortcut-chips party-chips" aria-label="Recent suppliers">
                {rankedPurchaseParties(parties, recentBills, businessDate)
                  .slice(0, 40)
                  .map((p) => (
                    <button
                      type="button"
                      key={p.id}
                      class={owedParties.has(p.id) ? 'owed' : undefined}
                      aria-pressed={purchaseSupplier === p.id}
                      onClick={() => {
                        setPurchaseSupplier(p.id);
                        setDraftTouched(true);
                      }}
                    >
                      {p.name}
                      {owedParties.has(p.id) && <span class="owed-dot" aria-label="you owe" />}
                    </button>
                  ))}
              </div>
            )}
            <div class="bill-head-row">
              <label>
                <small>Bill no.</small>
                <input
                  name="billNo"
                  placeholder="Bill no."
                  enterKeyHint="next"
                  value={purchaseBillNo}
                  onInput={(e) => setPurchaseBillNo(e.currentTarget.value)}
                />
              </label>
              <label>
                <small>Business date</small>
                <input
                  name="date"
                  type="date"
                  value={businessDate}
                  onInput={(e) => setBusinessDate((e.currentTarget as HTMLInputElement).value)}
                  required
                />
              </label>
            </div>
          </fieldset>
          {purchaseEditOf && (
            <p class="muted" data-testid="edit-photos-note">
              The bill keeps the photos it already has.
            </p>
          )}
          {draftPrefix && (!purchaseEditOf || billDocuments.length > 0) && (
            <BillAttachmentEditor
              openByDefault
              key={purchaseClientId}
              scope={draftPrefix}
              tenantId={tenantId}
              shopId={shopId}
              clientId={purchaseClientId}
              documents={billDocuments}
              deferUpload={!online}
              deferNote="Kept on this device; uploads when the bill syncs"
              disabled={purchaseLocked || contextBusy || !purchaseContextReady || accountChanged}
              onProblem={(message) => {
                if (purchaseClientRef.current === purchaseClientId)
                  setDocumentSaveError(keepMissing(message));
              }}
              onBusy={(busy) => {
                if (purchaseClientRef.current === purchaseClientId) setDocumentBusy(busy);
              }}
              beforePicker={() => {
                if (
                  lockedPurchase.current ||
                  contextBusy ||
                  documentBusy ||
                  !purchaseContextReady ||
                  accountChanged
                )
                  return false;
                try {
                  const notice =
                    'Document selection needs review. Select the file again, or explicitly continue with the current attachment.';
                  keepDraft({ documentIssue: keepMissing(notice) });
                  setDocumentSaveError(keepMissing(notice));
                  return true;
                } catch (e) {
                  setDocumentSaveError(
                    keepMissing(
                      `Draft could not be kept before opening the picker: ${errorText(e)}`,
                    ),
                  );
                  return false;
                }
              }}
              onChange={(docs) => {
                if (purchaseClientRef.current !== purchaseClientId || lockedPurchase.current)
                  return;
                try {
                  keepDraft({
                    document: docs[0] ?? null,
                    documents: docs,
                    documentIssue: keepMissing(''),
                  });
                  setBillDocuments(docs);
                  setDraftTouched(true);
                  setDocumentSaveError(keepMissing(''));
                } catch (e) {
                  setDocumentSaveError(keepMissing(errorText(e)));
                  throw e;
                }
              }}
            />
          )}
          {purchaseOnly && purchaseSupplier && usual && usual.key === usualKey && (
            <UsualItems
              key={usual.key}
              supplierName={parties.find((p) => p.id === purchaseSupplier)?.name ?? 'this supplier'}
              load={usual.load}
              onBill={itemsOnBill(purchaseCards)}
              open={usualOpen}
              onToggle={() => setUsualOpen((o) => !o)}
              onAdd={(rows) => addUsualItems(usual.key, rows)}
              onRetry={() => setUsualReload((n) => n + 1)}
              onRepeat={recentDetail ? repeatLastBill : undefined}
              disabled={editLocked}
              showRates={canSeePurchasePrices}
            />
          )}
          {purchaseOnly && !purchaseEditOf && !purchaseLocked && (
            <label class="quick-total">
              <small>⚡ Quick bill — total only</small>
              <input
                aria-label="Quick bill total ₹"
                inputMode="decimal"
                autocomplete="off"
                placeholder="Enter bill total, skip items"
                value={quickTotal}
                disabled={editLocked}
                onInput={(e) => {
                  setQuickTotal(e.currentTarget.value);
                  setDraftTouched(true);
                }}
              />
              <small class="muted">
                {quickTotal.trim() && purchaseBill.lines.length
                  ? 'Items are entered, so this total is ignored: the bill posts its items.'
                  : 'Records the amount against the supplier now. Add item details later from the Bills tab.'}
              </small>
            </label>
          )}
          <fieldset disabled={editLocked} class="plain">
            <PurchaseBillCards
              cards={purchaseCards}
              items={buyable}
              groups={billingGroups}
              onGroupChanged={canSetSalePrices && online ? groupChanged : undefined}
              // A correction has no shelf count, except one typed before the items went into a saved quick bill.
              countShelf={!purchaseEditOf || purchaseCards.some((c) => c.left)}
              onChange={(next) => {
                setPurchaseCards(next);
                setDraftTouched(true);
              }}
              disabled={editLocked}
              shopId={shopId}
              parties={parties}
              canSeePrices={canSeePurchasePrices}
              saleLoads={saleEnabled ? saleLoads : undefined}
              onMessage={setMessage}
              findBarcode={findBarcodeForCard}
              onCreateItem={tenantId ? createItemFromCard : undefined}
              onEditItem={canSetSalePrices ? editItem : undefined}
              createsOffline={!!draftPrefix}
              showAdd={false}
              focusCard={focusCard}
              lastLine={lastLine}
              cartons={cartons}
              usualRows={usualRows ?? undefined}
              photoScope={draftPrefix}
            />
            {/* U3 (owner, 5 Dec): a second add button under the last item, so long bills need no scroll up. */}
            {!purchaseLocked && purchaseCards.length > 0 && (
              <button
                type="button"
                class="bill-add-bottom"
                disabled={editLocked}
                onClick={addItemRow}
              >
                + Add another item
              </button>
            )}
            <div class="bill-total" aria-label="Bill total" data-testid="bill-total">
              <p>
                <span>
                  {billSummary.notReady
                    ? `${billSummary.ready} item${billSummary.ready === 1 ? '' : 's'} ready`
                    : `Items (${billSummary.ready})`}
                </span>
                <span>{rupees(purchaseBill.itemsTotalPaise)}</span>
              </p>
              {billSummary.notReady > 0 && (
                <p class="alert bill-not-ready" role="status" data-testid="not-ready">
                  <span>
                    {billSummary.notReady} item{billSummary.notReady === 1 ? '' : 's'} not ready —
                    not in this total
                  </span>
                  <button type="button" onClick={showFirstNotReady}>
                    Go to first
                  </button>
                </p>
              )}
              {billSummary.blank > 0 && (
                <p class="muted" data-testid="empty-rows">
                  <small>
                    {billSummary.blank} empty row{billSummary.blank === 1 ? '' : 's'} ignored
                  </small>
                </p>
              )}
              {totals.ok ? (
                <>
                  {totals.discountPaise > totals.lineRoundingPaise && (
                    <p class="muted">
                      <span>Bill discount</span>
                      <span>−{rupees(totals.discountPaise - totals.lineRoundingPaise)}</span>
                    </p>
                  )}
                  {savedDiscount.current && purchaseDiscount === savedDiscount.current && (
                    <p class="muted" data-testid="saved-discount-note">
                      <small>
                        This discount was saved with the bill and may hold paise rounding from typed
                        totals. If you change a line’s total or remove an item, check it.
                      </small>
                    </p>
                  )}
                  {totals.extraChargesPaise > 0 && (
                    <p class="muted">
                      <span>Extra charges</span>
                      <span>+{rupees(totals.extraChargesPaise)}</span>
                    </p>
                  )}
                  {totals.roundOffPaise !== 0 && (
                    <>
                      <p class="muted">
                        <span>Total before round off</span>
                        <span>{rupees(totals.totalBeforeRoundOffPaise)}</span>
                      </p>
                      <p class="muted" data-testid="round-off">
                        <span>Round off</span>
                        <span>{roundOffText(totals.roundOffPaise).slice('Round off '.length)}</span>
                      </p>
                    </>
                  )}
                </>
              ) : (
                <p class="alert">{totals.message}</p>
              )}
              <p class="bill-total-main">
                <span>{billSummary.notReady ? 'Total so far' : 'Bill total'}</span>
                <strong>{payablePreview}</strong>
              </p>
              {printedTotal !== undefined && printedCheck && !purchaseExpectedTotal && (
                <p
                  class={
                    billSummary.notReady || Math.abs(printedCheck.diffPaise ?? 0) <= 100
                      ? 'muted'
                      : 'alert'
                  }
                  data-testid="printed-total"
                >
                  <span>Written on the bill</span>
                  <span>
                    {rupees(printedTotal)}
                    {billSummary.notReady || !printedCheck.diffPaise
                      ? ''
                      : ` · ${rupees(Math.abs(printedCheck.diffPaise))} ${printedCheck.diffPaise < 0 ? 'missing here' : 'too much here'}`}
                  </span>
                </p>
              )}
            </div>
          </fieldset>
          <div class="bill-details">
            <button
              type="button"
              class="bill-details-toggle"
              aria-expanded={detailsShown}
              aria-controls="bill-details-body"
              onClick={() => setDetailsOpen(!detailsShown)}
            >
              Bill details{' '}
              <span class="bill-details-badge" data-testid="bill-details-badge">
                {detailsBadges.length
                  ? detailsBadges.join(' · ')
                  : 'discount, charges, notes, photos'}
              </span>
            </button>
            <div id="bill-details-body" class="bill-details-body" hidden={!detailsShown}>
              <fieldset disabled={editLocked} class="plain">
                <label class="bill-discount">
                  <small>Bill discount ₹</small>
                  <input
                    name="discount"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={purchaseDiscount}
                    onInput={(e) => setPurchaseDiscount(e.currentTarget.value)}
                  />
                </label>
                <div class="bill-charges" role="group" aria-label="Extra charges">
                  <small>Extra charges</small>
                  {purchaseCharges.map((c, i) => (
                    <div class="bill-charge-row" key={c.key} data-charge={i}>
                      <input
                        aria-label={`Extra charge ${i + 1} name`}
                        autocomplete="off"
                        maxLength={60}
                        placeholder="Transport, packing…"
                        value={c.label}
                        onInput={(e) => {
                          const label = e.currentTarget.value;
                          setPurchaseCharges((rows) =>
                            rows.map((r) => (r.key === c.key ? { ...r, label } : r)),
                          );
                          setDraftTouched(true);
                        }}
                      />
                      <input
                        aria-label={`Extra charge ${i + 1} amount ₹`}
                        type="text"
                        inputMode="decimal"
                        autocomplete="off"
                        placeholder="₹"
                        value={c.amount}
                        onInput={(e) => {
                          const amount = e.currentTarget.value;
                          setPurchaseCharges((rows) =>
                            rows.map((r) => (r.key === c.key ? { ...r, amount } : r)),
                          );
                          setDraftTouched(true);
                        }}
                      />
                      <button
                        type="button"
                        aria-label={`Remove extra charge ${i + 1}`}
                        onClick={() => {
                          setPurchaseCharges((rows) => rows.filter((r) => r.key !== c.key));
                          setDraftTouched(true);
                        }}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {chargesResult.problems.map((p) => (
                    <small class="alert" key={p.index}>
                      Extra charge {p.index + 1}: {p.message}
                    </small>
                  ))}
                  <div class="row">
                    <button
                      type="button"
                      onClick={() => {
                        setPurchaseCharges((rows) => [...rows, emptyCharge()]);
                        setDraftTouched(true);
                      }}
                    >
                      + Add charge
                    </button>
                    {chargesResult.totalPaise > 0 && (
                      <span data-testid="charges-sum">
                        Extra charges {rupees(chargesResult.totalPaise)}
                      </span>
                    )}
                  </div>
                </div>
                <label class="bill-notes">
                  <small>Notes</small>
                  <textarea
                    name="notes"
                    rows={2}
                    maxLength={NOTES_MAX}
                    placeholder="Optional notes…"
                    value={purchaseNotes}
                    onInput={(e) => {
                      setPurchaseNotes(e.currentTarget.value);
                      setDraftTouched(true);
                    }}
                  />
                  <small class={notesTooLong ? 'alert' : 'muted'} data-testid="notes-count">
                    {purchaseNotes.trim().length}/{NOTES_MAX}
                  </small>
                </label>
              </fieldset>
            </div>
          </div>
          {documentSaveError && (
            <div role="alert">
              <p>{documentSaveError}</p>
              <button
                type="button"
                disabled={purchaseLocked || documentBusy}
                onClick={() => setDocumentSaveError('')}
              >
                {documentSaveError.startsWith(MISSING_PHOTOS)
                  ? 'All pages are here now'
                  : billDocuments.length
                    ? 'Keep current attachment'
                    : 'Continue without attachment'}
              </button>
            </div>
          )}
          {paperCheck && purchaseExpectedTotal && (
            <p
              class={paperCheck.matches ? 'muted' : 'alert'}
              role="status"
              data-testid="paper-total"
            >
              Paper bill total: {rupees(purchaseExpectedTotal)}.{' '}
              {paperCheck.matches
                ? 'The items match it.'
                : paperCheck.diffPaise === null
                  ? 'Check the amounts.'
                  : `Items are ${rupees(Math.abs(paperCheck.diffPaise))} ${paperCheck.diffPaise < 0 ? 'short of' : 'over'} it.`}{' '}
              <button
                type="button"
                disabled={purchaseLocked || purchaseBusy}
                onClick={() => {
                  if (
                    !confirm(
                      'Remove the paper bill total from this purchase? Posting will no longer check against it.',
                    )
                  )
                    return;
                  setPurchaseExpectedTotal(undefined);
                  setDraftTouched(true);
                }}
              >
                Remove paper total
              </button>
            </p>
          )}
          {!purchaseLocked &&
            purchasePaymentType !== 'credit' &&
            totals.ok &&
            totals.totalPaise > 0 && (
              <p class="bill-paid-note" role="status" data-testid="paid-now">
                Paid in full {rupees(totals.totalPaise)} now by {PAYMENT_LABEL[purchasePaymentType]}
                . Posting records this bill and a {PAYMENT_LABEL[purchasePaymentType]} payment of
                the same amount to the supplier.
              </p>
            )}
          {!online && (
            <p class="alert" role="status" data-testid="offline-post">
              {OFFLINE_POST}
            </p>
          )}
          <div class="bill-bar">
            <fieldset disabled={editLocked} class="plain bill-bar-edit">
              <small class="muted">Payment</small>
              <div class="bill-pay" role="group" aria-label="Payment type">
                {(['credit', 'cash', 'upi'] as const).map((t) => (
                  <button
                    type="button"
                    key={t}
                    aria-pressed={purchasePaymentType === t}
                    onClick={() => {
                      setPurchasePaymentType(t);
                      setDraftTouched(true);
                    }}
                  >
                    {PAYMENT_LABEL[t]}
                  </button>
                ))}
              </div>
            </fieldset>
            <button type="button" class="bill-bar-add" disabled={editLocked} onClick={addItemRow}>
              + Add item
            </button>
            {!purchaseLocked && barProblem && (
              <span class="bill-bar-problem" role="alert">
                {barProblem}
              </span>
            )}
            {!purchaseLocked && (
              <span class="bill-bar-total" aria-live="polite">
                Total {payablePreview}
                {totals.ok && totals.roundOffPaise !== 0 && (
                  <small class="muted">
                    {' '}
                    incl. round off {roundOffText(totals.roundOffPaise).slice('Round off '.length)}
                  </small>
                )}
              </span>
            )}
            <button
              ref={postButton}
              class="primary"
              disabled={
                purchaseBusy ||
                dupChecking ||
                contextBusy ||
                (!purchaseLocked &&
                  (!purchaseContextReady ||
                    documentBusy ||
                    !!documentSaveError ||
                    (online && billDocuments.some((d) => !d.uploaded)))) ||
                (!online && (purchaseLocked || !draftPrefix)) ||
                !shopId ||
                !businessDate ||
                (!purchaseBill.lines.length &&
                  !purchaseLocked &&
                  !(quickTotal.trim() && !purchaseEditOf))
              }
            >
              {purchaseBusy
                ? 'Posting…'
                : purchaseLocked
                  ? lockedEditOf
                    ? retryPurchaseText(true, pendingSummary?.totalPaise ?? null)
                    : retryPurchaseText(false, pendingSummary?.totalPaise ?? null)
                  : purchaseEditOf
                    ? online
                      ? 'Save corrected bill'
                      : 'Save edit on this device (syncs later)'
                    : !online
                      ? 'Save on this device (syncs later)'
                      : postButtonText(shownType, totals.ok ? totals.totalPaise : null)}
            </button>
            <label class="open-after-post">
              <input
                type="checkbox"
                defaultChecked={openBillAfterPost()}
                onInput={(e) => rememberOpenBillAfterPost(e.currentTarget.checked)}
                onChange={(e) => rememberOpenBillAfterPost(e.currentTarget.checked)}
              />{' '}
              Open the bill after posting
            </label>
          </div>
        </form>
        {dupAsk && shopId && (
          <DuplicateBillSheet
            shopId={shopId}
            items={items}
            matches={dupAsk.matches}
            entered={dupAsk.entered}
            canAddItems={canSetSalePrices && online}
            onAnswer={dupAsk.answer}
          />
        )}
      </section>
    </Container>
  );
}

// The form is frozen while the duplicate check decides what gets posted, so Post waits at most this long
// for the supplier's bills (normally they were read ahead and are ready at once).
const DUPLICATE_READ_TIMEOUT_MS = 1500;
const PREFETCH_READ_TIMEOUT_MS = 10000;
// Older than this, Post reads the supplier's bills again (another device may have posted since).
const PREFETCH_FRESH_MS = 15000;
const fromRecord = (b: PurchaseRecord): KnownBill => ({
  id: b.id,
  partyId: b.party_id,
  billNo: b.bill_no,
  businessDate: b.business_date,
  totalPaise: b.total_paise,
  status: b.status,
});
// This supplier's posted bills from the server, or null when the read failed or timed out. Never rejects.
async function readSupplierBills(
  shopId: string,
  partyId: string,
  timeoutMs: number,
): Promise<KnownBill[] | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const rows = await Promise.race([
      listSupplierBillsForDuplicateCheck(shopId, partyId),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      }),
    ]);
    // Status included: a bill voided on another device comes back VOID and outranks a stale cached copy.
    return rows.map((b) => ({
      id: b.id,
      partyId,
      billNo: b.bill_no,
      businessDate: b.business_date,
      totalPaise: b.total_paise,
      status: b.status,
    }));
  } catch {
    /* offline or refused: no server answer */
    return null;
  } finally {
    clearTimeout(timer);
  }
}
// Same supplier + same bill number ANYWHERE in history (and, unless this is a deliberate Repeat, the same total
// within 3 days), looked up on the server beyond the latest-1,000 list above. null = no answer (offline, refused,
// slow): that is simply no warning. Never rejects, never blocks.
async function readServerDuplicates(
  shopId: string,
  partyId: string,
  billNo: string | null,
  totalPaise: number | null,
  businessDate: string,
  timeoutMs: number,
): Promise<KnownBill[] | null> {
  const no = billNumber(billNo) ? billNo : null;
  if (!no && totalPaise === null) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const rows = await Promise.race([
      findSupplierBillDuplicates(shopId, partyId, no, totalPaise, businessDate || null),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      }),
    ]);
    return rows.map((b) => ({
      id: b.id,
      partyId,
      billNo: b.bill_no,
      businessDate: b.business_date,
      totalPaise: b.total_paise,
      status: b.status,
    }));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
// The server read (already running, bounded wait here) merged with any bill list this device has already
// loaded (this screen's recent bills, the Purchases list snapshot). A failed or slow read is no match.
async function knownSupplierBills(
  shopId: string,
  loaded: PurchaseRecord[],
  serverRead: Promise<KnownBill[] | null>,
): Promise<KnownBill[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const server =
    (await Promise.race([
      serverRead,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), DUPLICATE_READ_TIMEOUT_MS);
      }),
    ]).finally(() => clearTimeout(timer))) ?? [];
  let cached: KnownBill[] = [];
  try {
    const snap = peekSnapshot<{ rows: PurchaseRecord[] }>(
      'purchases',
      await snapshotUserId(),
      shopId,
    );
    cached = (snap?.value.rows ?? []).map(fromRecord);
  } catch {
    /* no snapshot */
  }
  return mergeKnownBills(server, loaded.map(fromRecord), cached);
}
