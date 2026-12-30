import { errorString } from '../lib/friendlyError';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  findBillsByCode,
  getSupplierOutstanding,
  listCustomerBalances,
  listCustomers,
  listItems,
  listParties,
  listPurchaseHistory,
  listRecentSales,
  listRetailPrices,
  listStock,
  listStockOf,
  type BillCodeHit,
  type Item,
  type ItemPrice,
  type PurchaseRecord,
  type SaleInvoice,
} from '@dsb-pro/adapters';
import { formatQuantity } from '@dsb-pro/core';
import { currentPricePaise } from '../lib/billSalePrices';
import {
  GLOBAL_SEARCH_LIMIT,
  searchBills,
  searchEverything,
  type SearchBill,
  type SearchItem,
  type SearchParty,
} from '../lib/globalSearch';
import { isGroup, membersOf } from '../lib/itemGroups';
import { useItemLookup } from '../lib/itemLookup';
import {
  isLow,
  savedTime,
  SLOW_MS,
  smallLevel,
  smallUnit,
  unitsText,
  type UnitItem,
} from '../lib/itemView';
import { rupees } from '../lib/money';
import { getDevicePrices, getOfflineCustomers } from '../lib/offlineSync';
import { appRoute } from '../lib/paths';
import { shopContext } from '../lib/shopContext';
import { ItemPopup } from './ItemSheet';
import { ResultGroup, type ResultRowData } from './ResultGroup';

// Search results over what this device can already show, used on Home (as you type) and on the Search page.
// Items and stock come from the device copy at once (display only; the server list when there is no complete copy).
// Customers, and suppliers (owner/manager), are read next to it and appear when they arrive; purchase bills
// (owner/manager/accountant) and sale invoices are read page by page once someone searches. An item opens as a
// sheet over this page; every other result opens the screen that owns the record. Nothing here writes; a list that
// could not be loaded is named, never silently treated as "no match".
const PURCHASE_PAGE = 50;
const SALES_PAGE = 100;
const DEBOUNCE_MS = 120;
const PAGE_MORE = 20;
// Status as stored → chip (never invented: an unknown status is shown as it is).
function statusChip(status: string | null | undefined): ResultRowData['chip'] {
  switch ((status ?? '').toUpperCase()) {
    case '':
      return undefined;
    case 'POSTED':
    case 'FINALIZED':
      return { label: 'Posted', tone: 'success' };
    case 'VOID':
      return { label: 'Void', tone: 'danger' };
    case 'DRAFT':
      return { label: 'Draft', tone: 'warning' };
    case 'QUEUED':
      return { label: 'Queued', tone: 'warning' };
    default:
      return { label: status as string, tone: '' };
  }
}
// Figures shown beside matches, read once the user searches (never on load). A read that fails leaves
// that figure out; it never shows a guess.
type Figures = {
  customersLoaded: boolean;
  suppliersLoaded: boolean;
  prices: Map<string, ItemPrice[]>;
  customerBalance: Map<string, string>;
  supplierOwed: Map<string, string>;
  failed: Set<string>;
};
type BillLists = {
  purchases: PurchaseRecord[];
  purchasesMore: boolean;
  sales: SaleInvoice[];
  salesMore: boolean;
  supplierNames: Map<string, string>;
  failed: string[];
};

export function SearchResults(props: {
  query: string;
  /** Called when a result is opened (recent searches). */
  onOpenResult?: () => void;
}) {
  const [debounced, setDebounced] = useState(props.query);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(props.query), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [props.query]);
  const searched = debounced.trim().length >= 2;
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const [error, setError] = useState('');
  const [role, setRole] = useState('');
  const [shopId, setShopId] = useState('');
  const [notes, setNotes] = useState<string[]>([]);
  const note = (what: string) =>
    alive.current && setNotes((n) => (n.includes(what) ? n : [...n, what]));
  const { lookup, ready } = useItemLookup();
  // Used only while this device has no complete copy of the items (a new phone's first minutes).
  // items stay null until they have all arrived: an early "No matches" would invite adding the item twice.
  const [server, setServer] = useState<{
    items: Item[] | null;
    stock: Map<string, number> | null;
  }>({ items: null, stock: null });
  // The matched items' stock as the server last gave it, with the server's time of that row: the newer of it and this
  // phone's own row is shown, so a check that fails, or an older row landing late, never brings an old figure back.
  // `failed` = the last check got no answer, so the copy's age is shown.
  const [live, setLive] = useState<{
    stock: Map<string, { qty: number; at: number }>;
    failed: boolean;
  }>({ stock: new Map(), failed: false });
  const [customers, setCustomers] = useState<SearchParty[] | null>(null);
  const [suppliers, setSuppliers] = useState<SearchParty[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState<Record<string, number>>({});
  const [openOverride, setOpenOverride] = useState<Record<string, boolean>>({});
  const [figures, setFigures] = useState<Figures>({
    customersLoaded: false,
    suppliersLoaded: false,
    prices: new Map(),
    customerBalance: new Map(),
    supplierOwed: new Map(),
    failed: new Set(),
  });
  const figureKinds = useRef(new Set<string>());
  const [bills, setBills] = useState<BillLists | null>(null);
  const [billsBusy, setBillsBusy] = useState(false);
  const billsStarted = useRef(false);
  // Bills whose bill code contains the query, read from the server over the whole history (0069).
  const [codeHits, setCodeHits] = useState<{
    query: string;
    hits: BillCodeHit[];
    failed?: boolean;
  } | null>(null);
  useEffect(() => {
    shopContext.get().then(
      ({ membership, shopId: shop }) => {
        if (!alive.current) return;
        setRole(membership.role);
        setShopId(shop);
        listCustomers()
          .catch(async () => (await getOfflineCustomers()) as SearchParty[])
          .then((c) => alive.current && setCustomers(c))
          .catch(() => {
            note('customers');
            if (alive.current) setCustomers([]);
          });
        if (membership.role !== 'owner' && membership.role !== 'manager') setSuppliers([]);
        else
          listParties()
            .then((p) => alive.current && setSuppliers(p))
            .catch(() => {
              note('suppliers');
              if (alive.current) setSuppliers([]);
            });
      },
      (e) => alive.current && setError(errorString(e)),
    );
  }, []);
  const needServer = ready && !lookup && shopId !== '';
  useEffect(() => {
    if (!needServer || server.items) return;
    listItems()
      .then((items) => alive.current && setServer((v) => ({ ...v, items })))
      .catch(() => {
        note('items');
        if (alive.current) setServer((v) => ({ ...v, items: [] }));
      });
    listStock(shopId)
      .then((rows) => {
        const stock = new Map(rows.map((x) => [x.item_id, Number(x.qty_base)]));
        if (alive.current) setServer((v) => ({ ...v, stock }));
      })
      .catch(() => failFigure('stock'));
  }, [needServer]);
  const items = (lookup?.items ?? server.items ?? []) as unknown as Array<SearchItem & UnitItem>;
  const stock = lookup?.stock ?? server.stock;
  const loading =
    !error && ((!lookup && !server.items) || customers === null || suppliers === null);
  const data = { items, customers: customers ?? [], suppliers: suppliers ?? [] };
  const failFigure = (what: string) =>
    alive.current && setFigures((f) => ({ ...f, failed: new Set(f.failed).add(what) }));
  const canSeePurchases = ['owner', 'manager', 'accountant'].includes(role);
  async function loadBills(more: boolean) {
    if (!shopId) return;
    setBillsBusy(true);
    const prev = more ? bills : null;
    try {
      const [p, sl, names] = await Promise.allSettled([
        canSeePurchases && (!prev || prev.purchasesMore)
          ? listPurchaseHistory(shopId, prev?.purchases.length ?? 0)
          : Promise.resolve([] as PurchaseRecord[]),
        !prev || prev.salesMore
          ? listRecentSales(shopId, (prev?.sales.length ?? 0) + SALES_PAGE)
          : Promise.resolve(prev.sales),
        prev
          ? Promise.resolve(prev.supplierNames)
          : canSeePurchases
            ? (suppliers?.length ? Promise.resolve(suppliers) : listParties()).then(
                (list) => new Map(list.map((x) => [x.id, x.name])),
              )
            : Promise.resolve(new Map<string, string>()),
      ]);
      if (!alive.current) return;
      const failed: string[] = [];
      const purchasePage = p.status === 'fulfilled' ? p.value : [];
      if (p.status === 'rejected') failed.push('purchase bills');
      if (sl.status === 'rejected') failed.push('sale invoices');
      const sales = sl.status === 'fulfilled' ? sl.value : (prev?.sales ?? []);
      setBills({
        // Offset pages can shift when a bill is posted meanwhile: keep each bill once.
        purchases: [
          ...(prev?.purchases ?? []),
          ...purchasePage.filter((b) => !prev?.purchases.some((x) => x.id === b.id)),
        ],
        purchasesMore:
          canSeePurchases &&
          (p.status === 'rejected'
            ? Boolean(prev?.purchasesMore)
            : purchasePage.length === PURCHASE_PAGE),
        sales,
        salesMore:
          sl.status === 'fulfilled'
            ? sl.value.length === (prev?.sales.length ?? 0) + SALES_PAGE
            : Boolean(prev?.salesMore),
        supplierNames: names.status === 'fulfilled' ? names.value : new Map(),
        failed,
      });
    } finally {
      if (alive.current) setBillsBusy(false);
    }
  }
  // A bill code (4+ characters) is looked up on the server so an old bill is found too. A failure only
  // leaves the bills already loaded above; it never hides them.
  useEffect(() => {
    const query = debounced.trim();
    if (!shopId || query.replace(/[^A-Za-z0-9]/g, '').length < 4) {
      setCodeHits(null);
      return;
    }
    let live = true;
    // The device results are already on screen: the server is asked only once typing pauses.
    const timer = setTimeout(() => {
      findBillsByCode(shopId, query)
        .then((hits) => live && setCodeHits({ query, hits }))
        .catch(() => live && setCodeHits({ query, hits: [], failed: true }));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [debounced, shopId]);
  // Bills are read only once someone searches (debounced), never on every keystroke.
  useEffect(() => {
    if (debounced.trim().length >= 2 && shopId && !billsStarted.current) {
      billsStarted.current = true;
      void loadBills(false);
    }
  }, [debounced, shopId]);

  const limitFor = (k: string) => shown[k] ?? GLOBAL_SEARCH_LIMIT;
  const r = searchEverything(debounced, data, {
    items: limitFor('items'),
    customers: limitFor('customers'),
    suppliers: limitFor('suppliers'),
  });
  const customerNames = new Map(data.customers.map((c) => [c.id, c.name]));
  const supplierNames = new Map(data.suppliers.map((x) => [x.id, x.name] as [string, string]));
  const fromCode = codeHits && codeHits.query === debounced.trim() ? codeHits.hits : [];
  const loadedPurchases = (bills?.purchases ?? []).map((b): SearchBill => ({
    id: b.id,
    number: b.bill_no,
    code: b.bill_code,
    partyName: (b.party_id && bills?.supplierNames.get(b.party_id)) || '',
    date: b.business_date,
    totalPaise: b.total_paise,
    status: b.status,
  }));
  const loadedSales = (bills?.sales ?? []).map((x): SearchBill => ({
    id: x.id,
    number: x.doc_no,
    code: x.bill_code,
    partyName: (x.customer_id && customerNames.get(x.customer_id)) || 'Walk-in',
    date: x.business_date,
    totalPaise: x.total_paise,
    status: x.status,
  }));
  // Older bills found only by the server's code search are added once each.
  const extra = (kind: 'purchase' | 'sale', loaded: SearchBill[]): SearchBill[] =>
    fromCode
      .filter((h) => h.kind === kind && !loaded.some((b) => b.id === h.id))
      .map((h) => ({
        id: h.id,
        number: h.doc_no,
        code: h.bill_code,
        partyName:
          (h.party_id &&
            (kind === 'purchase'
              ? (bills?.supplierNames.get(h.party_id) ?? supplierNames.get(h.party_id))
              : customerNames.get(h.party_id))) ||
          (kind === 'sale' ? 'Walk-in' : ''),
        date: h.business_date,
        totalPaise: h.total_paise,
        status: h.status,
      }));
  const purchaseHits = searchBills(
    debounced,
    [...loadedPurchases, ...extra('purchase', loadedPurchases)],
    limitFor('purchases'),
  );
  const saleHits = searchBills(
    debounced,
    [...loadedSales, ...extra('sale', loadedSales)],
    limitFor('sales'),
  );
  const total =
    r.items.length +
    r.customers.length +
    r.suppliers.length +
    purchaseHits.rows.length +
    saleHits.rows.length;

  // A new query starts from the first page and the default open group.
  useEffect(() => {
    setShown({});
    setOpenOverride({});
  }, [debounced]);

  // Figures beside matches: read lazily, only for what is matched. A failed read leaves that figure out (and
  // says so); nothing is guessed.
  const itemIdsKey = r.items.map((i) => i.id).join(',');
  // A billing group has no stock of its own (0110): it shows what its items have together.
  const stockIdsKey = r.items
    .flatMap((i) => (isGroup(i) ? membersOf(items, i.id) : [i]).map((x) => x.id))
    .join(',');
  const hasCustomers = r.customers.length > 0;
  const hasSuppliers = r.suppliers.length > 0;
  const incomplete = Boolean(lookup?.incomplete);
  const qtyOf = (id: string): number | null => {
    const found = items.find((i) => i.id === id);
    if (found && isGroup(found)) {
      const each = membersOf(items, id).map((m) => qtyOf(m.id));
      return each.includes(null) ? null : each.reduce<number>((sum, n) => sum + n!, 0);
    }
    const own = stock?.get(id);
    const told = live.stock.get(id);
    if (told && told.at >= (lookup?.stockAt.get(id) ?? 0)) return told.qty;
    return stock ? (own ?? (incomplete ? null : 0)) : null;
  };
  // Say how old the phone's copy is whenever the server could not confirm what is shown.
  const saved = r.items.length > 0 ? live.failed : !lookup?.fresh;
  useEffect(() => {
    if (!itemIdsKey || !shopId) return;
    let on = true;
    const ids = itemIdsKey.split(',');
    const stockIds = stockIdsKey ? stockIdsKey.split(',') : [];
    const show = (rows: ItemPrice[], partial = false) =>
      on &&
      setFigures((f) => {
        const prices = new Map(f.prices);
        for (const id of ids) {
          const own = rows.filter((p) => p.item_id === id);
          // A copy still filling up neither proves "no price" nor replaces a price already shown.
          if (!partial || (own.length && !prices.has(id))) prices.set(id, own);
        }
        const failed = new Set(f.failed);
        failed.delete('saved prices');
        return { ...f, prices, failed };
      });
    // No answer yet: say what is shown is the saved copy. The answer still replaces it when it comes.
    const noAnswer = () => on && setLive((v) => ({ ...v, failed: true }));
    const slow = setTimeout(() => lookup && noAnswer(), SLOW_MS);
    // This phone's copy at once, then the server's own figures (another phone may have sold or repriced since).
    void (async () => {
      if (lookup)
        await getDevicePrices(ids).then(
          (rows) => show(rows as unknown as ItemPrice[], incomplete),
          () => undefined,
        );
      if (!on) return;
      if (lookup && !navigator.onLine) {
        noAnswer();
        return;
      }
      await Promise.all([
        listRetailPrices(ids).then(
          (rows) => show(rows),
          () => on && failFigure(lookup ? 'saved prices' : 'prices'),
        ),
        lookup &&
          listStockOf(shopId, stockIds).then((rows) => {
            clearTimeout(slow);
            const now = new Map(rows.map((x) => [x.item_id, x]));
            // An answer that comes after a newer check began still counts, where it is the newest known.
            if (alive.current)
              setLive((v) => {
                const stock = new Map(v.stock);
                for (const id of stockIds) {
                  const x = now.get(id);
                  const at = Number(x?.updated_at ?? 0);
                  if (at >= (stock.get(id)?.at ?? 0))
                    stock.set(id, { qty: Number(x?.qty_base ?? 0), at });
                }
                return { stock, failed: on ? false : v.failed };
              });
          }, noAnswer),
      ]);
    })();
    return () => {
      on = false;
      clearTimeout(slow);
    };
  }, [itemIdsKey, stockIdsKey, shopId, lookup?.version, lookup?.pricesVersion, incomplete]);
  useEffect(() => {
    if (!shopId || !searched) return;
    if (hasCustomers && !figureKinds.current.has('customers')) {
      figureKinds.current.add('customers');
      listCustomerBalances()
        .then(
          (rows) =>
            alive.current &&
            setFigures((f) => ({
              ...f,
              customerBalance: new Map(rows.map((x) => [x.customer_id, String(x.balance_paise)])),
              customersLoaded: true,
            })),
        )
        .catch(() => failFigure('balances'));
    }
    if (hasSuppliers && role !== 'cashier' && !figureKinds.current.has('suppliers')) {
      figureKinds.current.add('suppliers');
      getSupplierOutstanding(shopId)
        .then(
          (rows) =>
            alive.current &&
            setFigures((f) => ({
              ...f,
              supplierOwed: new Map(rows.map((x) => [x.partyId, x.netLedgerBalance])),
              suppliersLoaded: true,
            })),
        )
        .catch(() => failFigure('balances'));
    }
  }, [shopId, searched, hasCustomers, hasSuppliers, role]);

  const showMore = (k: string) => setShown((m) => ({ ...m, [k]: limitFor(k) + PAGE_MORE }));

  const itemRows: ResultRowData[] = (r.items as Array<SearchItem & UnitItem>).map((i) => {
    const unit = smallUnit(i);
    const priceRows = figures.prices.get(i.id);
    const price = priceRows ? currentPricePaise(priceRows, shopId, 'retail', smallLevel(i)) : null;
    // stock_current has no row for an item that was never stocked: that is zero, as in the Items list.
    const qty = qtyOf(i.id);
    return {
      id: i.id,
      href: `${appRoute.inventory}?item=${encodeURIComponent(i.id)}`,
      onSelect: () => setOpen(i.id),
      title: i.name,
      secondary: [
        unitsText(i),
        priceRows ? (price === null ? 'No price set' : `${rupees(price)} / ${unit}`) : '',
      ].filter(Boolean),
      value: qty === null ? '' : `${formatQuantity(qty) || '0'} ${unit}`,
      valueSub: qty === null ? '' : 'in stock',
      chip: qty !== null && isLow(i, qty) ? { label: 'Low stock', tone: 'warning' } : undefined,
    };
  });
  const balanceRow = (
    id: string,
    name: string,
    phone: string | null | undefined,
    href: string,
    loaded: boolean,
    raw: string | undefined,
    words: [string, string],
  ): ResultRowData => {
    // No ledger row yet = nothing owed either way.
    const n = loaded ? BigInt(raw ?? '0') : null;
    return {
      id,
      href,
      title: name,
      secondary: phone ? [phone] : [],
      value: n === null ? '' : rupees((n < 0n ? -n : n).toString()),
      valueSub: n === null ? '' : n === 0n ? 'settled' : n > 0n ? words[0] : words[1],
    };
  };
  const customerRows = r.customers.map((c) =>
    balanceRow(
      c.id,
      c.name,
      c.phone,
      `${appRoute.customers}?customer=${encodeURIComponent(c.id)}`,
      figures.customersLoaded,
      figures.customerBalance.get(c.id),
      ['owes you', 'advance'],
    ),
  );
  const supplierRows = r.suppliers.map((x) =>
    balanceRow(
      x.id,
      x.name,
      x.phone,
      `${appRoute.suppliers}?supplier=${encodeURIComponent(x.id)}`,
      figures.suppliersLoaded,
      figures.supplierOwed.get(x.id),
      ['you owe', 'advance paid'],
    ),
  );
  const billRows = (rows: SearchBill[], href: (id: string) => string): ResultRowData[] =>
    rows.map((b) => ({
      id: b.id,
      href: href(b.id),
      title: b.number || b.code || 'No number',
      secondary: [b.number && b.code ? b.code : '', b.partyName || 'Unknown', b.date].filter(
        Boolean,
      ),
      value: rupees(b.totalPaise),
      chip: statusChip(b.status),
    }));
  const groups = [
    { key: 'items', title: 'Items', total: r.itemsTotal, rows: itemRows },
    { key: 'customers', title: 'Customers', total: r.customersTotal, rows: customerRows },
    { key: 'suppliers', title: 'Suppliers', total: r.suppliersTotal, rows: supplierRows },
    {
      key: 'purchases',
      title: 'Purchase bills',
      total: purchaseHits.total,
      rows: billRows(
        purchaseHits.rows,
        (id) => `${appRoute.purchases}?bill=${encodeURIComponent(id)}`,
      ),
    },
    {
      key: 'sales',
      title: 'Sale invoices',
      total: saleHits.total,
      rows: billRows(
        saleHits.rows,
        (id) => `${appRoute.salesHistory}?sale=${encodeURIComponent(id)}`,
      ),
    },
  ].filter((g) => g.rows.length > 0);
  const firstKey = groups[0]?.key;
  const openItem = open ? items.find((i) => i.id === open) : undefined;
  return (
    <>
      {error && (
        <p role="alert" class="alert">
          Search could not load: {error}
        </p>
      )}
      {notes.length > 0 && (
        <p role="alert" class="alert">
          Could not load {notes.join(', ')}. Results below leave those out.
        </p>
      )}
      {codeHits?.failed && codeHits.query === debounced.trim() && (
        <p role="alert" class="alert">
          Could not search older bills by code. Results below leave them out.
        </p>
      )}
      {!searched && !loading && <p class="muted">Type at least two characters.</p>}
      {searched && !loading && !billsBusy && total === 0 && <p class="empty-state">No matches.</p>}
      {searched && lookup && saved && (
        <p class="muted" data-testid="search-saved-note">
          Items and stock as saved on this phone at {savedTime(lookup.at)}. They update here once it
          has synced.
        </p>
      )}
      {searched && billsBusy && <p class="muted">Searching bills and invoices…</p>}
      {bills && bills.failed.length > 0 && (
        <p role="alert" class="alert">
          Could not load {bills.failed.join(', ')}. Results below leave those out.
        </p>
      )}
      {[...figures.failed].some((f) => f !== 'saved prices') && (
        <p class="muted" data-testid="search-figures-note">
          Some figures (stock, price or balance) could not be loaded and are left out.
        </p>
      )}
      {figures.failed.has('saved prices') && !saved && (
        <p class="muted">Prices are the copy saved on this phone; the server did not answer.</p>
      )}
      {groups.map((g) => (
        <ResultGroup
          key={g.key}
          title={g.title}
          total={g.total}
          rows={g.rows}
          open={openOverride[g.key] ?? g.key === firstKey}
          onToggle={() =>
            setOpenOverride((m) => ({ ...m, [g.key]: !(m[g.key] ?? g.key === firstKey) }))
          }
          onOpen={props.onOpenResult}
          onMore={g.total > g.rows.length ? () => showMore(g.key) : undefined}
          moreCount={g.total - g.rows.length}
        />
      ))}
      {searched && bills && (
        <p class="muted" data-testid="bill-search-scope">
          Searched the latest{' '}
          {canSeePurchases ? `${bills.purchases.length} purchase bills and ` : ''}
          {bills.sales.length} sale invoices.{' '}
          {(bills.purchasesMore || bills.salesMore) && (
            <button type="button" disabled={billsBusy} onClick={() => void loadBills(true)}>
              Search older bills
            </button>
          )}
        </p>
      )}
      {openItem && (
        <ItemPopup
          key={openItem.id}
          item={openItem as unknown as Item}
          stock={qtyOf(openItem.id)}
          savedAt={lookup?.at}
          shopId={shopId}
          role={role}
          items={items as unknown as Item[]}
          onClose={() => setOpen(null)}
        />
      )}
    </>
  );
}
