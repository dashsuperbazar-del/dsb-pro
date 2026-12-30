import { Sheet, StatGrid, StatTile } from '../components/Kit';
import { errorSays, errorString, errorText } from '../lib/friendlyError';
import { useMemo, useRef, useState } from 'preact/hooks';
import { useLoad } from '../lib/useLoad';
import { withAccountLock } from '../lib/accountLock';
import { useNewDay } from '../lib/businessDay';
import { BackClose, takeParam } from '../lib/backClose';
import { dayText } from '../lib/dayText';
import { LedgerOverview, owedTotal } from '../components/LedgerOverview';
import { OwedList } from '../components/OwedList';
import {
  createCustomer,
  updateCustomer,
  archiveCustomer,
  getCurrentMembership,
  getDefaultShopId,
  getStorefrontSettings,
  eraseCustomerPersonalData,
  getShopBusinessDate,
  listCustomerBalances,
  listCustomerLedger,
  listCustomerOutstandingInvoices,
  listCustomers,
  recordCustomerPaymentV2,
  lookupFinancialRequest,
  type FinancialOperation,
  type SupplierWriteOutcome,
  voidPayment,
  type Customer,
  type CustomerLedgerRow,
  type CustomerOutstandingInvoice,
} from '@dsb-pro/adapters';
import { CustomerStatement } from '../components/CustomerStatement';
import { PartyEditor } from '../components/PartyEditor';
import { TaskTabs } from '../components/TaskTabs';
import { ScrollTable } from '../components/ScrollTable';
import { rupees } from '../lib/money';
import { appRoute } from '../lib/paths';
import { khataReminder, whatsAppLink, type ShopInfo } from '../lib/orderMessages';
import {
  listOpenFinancialAttempts,
  newFinancialDraft,
  reconcileFinancialAttempt,
  sendFinancialAttempt,
  waitForOfflineRuntime,
  type FinancialAttempt,
} from '../lib/offlineSync';

type ReceiptPayload = {
  shopId: string;
  customerId: string;
  businessDate: string;
  amountPaise: string;
  mode: 'cash' | 'upi' | 'card' | 'bank' | 'other';
  reference: string | null;
  allocations: { saleInvoiceId: string; amountPaise: string }[];
};
// The attempt id is the request id: a lost answer is reconciled, never re-recorded under a new id.
const sendReceipt = (a: FinancialAttempt): Promise<SupplierWriteOutcome> =>
  recordCustomerPaymentV2({ requestId: a.id, ...(a.payload as ReceiptPayload) });
const lookupReceipt = (a: FinancialAttempt) =>
  lookupFinancialRequest(a.shopId, a.operation as FinancialOperation, a.id);
import { parseRupeesToPaise } from '@dsb-pro/core';
import { SnapshotNote } from '../components/SnapshotNote';
import {
  dropSnapshot,
  noteSnapshotShops,
  peekSnapshot,
  putSnapshot,
  refused,
  snapshotRefreshFailed,
  snapshotUserId,
} from '../lib/routeSnapshot';

const money = (paise: number) => rupees(paise);
const toPaise = (rupees: string) => parseRupeesToPaise(rupees || '0');
/** Blank = no credit limit (null); otherwise whole rupees with up to 2 decimals. */
function newCustomerLimit(value: FormDataEntryValue | null): number | null {
  const typed = String(value ?? '').trim();
  if (!typed) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(typed))
    throw new Error('Enter the credit limit in rupees, for example 1500 or 1500.50.');
  return parseRupeesToPaise(typed);
}

// What each kind of entry is called; anything new shows under its own name.
const ENTRY: Record<string, string> = {
  SALE: 'Sale',
  PAYMENT: 'Payment received',
  REFUND: 'Refund paid',
  SALE_RETURN: 'Return',
  OPENING: 'Opening balance',
};

type AllocationDraft = { saleId: string; docNo: string; checked: boolean; amount: string };

type CustomerBaseSnapshot = {
  customers: Customer[];
  balances: Record<string, number>;
};

export function CustomersScreen() {
  const [view, setView] = useState<'receipt' | 'ledger'>('receipt');
  const [canViewSuppliers, setCanViewSuppliers] = useState(false);
  const [canEditMaster, setCanEditMaster] = useState(false);
  const [isOwner, setIsOwner] = useState(false);
  // Goes up each time the balances were read, so the payments above them are read again too.
  const [rev, setRev] = useState(0);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});
  // ?customer=<id> (from search) opens that customer.
  const [selected, setSelected] = useState(() => takeParam('customer'));
  const [adding, setAdding] = useState(() => takeParam('add') === '1');
  const [creating, setCreating] = useState(false);
  // The customer the screen shows right now. An action that finishes after the user switched customer
  // must never repaint or act on the old customer (V003 VF-007): every refresh and ledger action is
  // checked against this, not against the `selected` captured when the action started.
  const selectedRef = useRef(selected);
  const paidBy = useRef(selected); // the last customer opened: closing and reopening them keeps a typed amount
  const selectCustomer = (id: string) => {
    if (id && id !== paidBy.current) {
      // An amount typed for one customer never waits in another's form.
      if (paidBy.current) {
        setAmount('');
        setReference('');
      }
      paidBy.current = id;
    }
    // What was said about one customer is never read under another's name.
    if (id !== selectedRef.current) {
      setMessage('');
      setError('');
    }
    selectedRef.current = id;
    setSelected(id);
  };
  const [ledger, setLedger] = useState<CustomerLedgerRow[]>([]);
  const [openSales, setOpenSales] = useState<CustomerOutstandingInvoice[]>([]);
  const [allocations, setAllocations] = useState<AllocationDraft[]>([]);
  const [tenantId, setTenantId] = useState('');
  const [shopId, setShopId] = useState('');
  const [shopInfo, setShopInfo] = useState<ShopInfo>({ name: 'our shop', upiId: null });
  const [businessDate, setBusinessDate] = useState('');
  const [today, setToday] = useState('');
  useNewDay(shopId, today, (now) => {
    setToday(now);
    setBusinessDate((date) => (date === today ? now : date));
  });
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<'cash' | 'upi' | 'card' | 'bank' | 'other'>('cash');
  const [reference, setReference] = useState('');
  const [openAttempts, setOpenAttempts] = useState<FinancialAttempt[]>([]);
  // Account-specific data (ledger, invoices, the unresolved-receipt guard) belongs to one
  // (shop, customer) load. Receiving is disabled until that load finishes, and late answers for a
  // previous selection are discarded (V002 VF-007).
  const [readyFor, setReadyFor] = useState('');
  const loadGeneration = useRef(0);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [snapshotAt, setSnapshotAt] = useState<number | null>(null);
  const [snapshotFailed, setSnapshotFailed] = useState(false);
  const baseGeneration = useRef(0);

  async function refreshBase(showSaved = false) {
    const gen = ++baseGeneration.current;
    // SP2: on first open the customer list and balances from the last visit show at once (display only);
    // receipts and allocations load fresh per customer below.
    const userId = await snapshotUserId();
    const snap = showSaved ? peekSnapshot<CustomerBaseSnapshot>('customers', userId) : null;
    if (snap && gen === baseGeneration.current) {
      setCustomers(snap.value.customers);
      setBalances(snap.value.balances);
      setSnapshotAt(snap.at);
      setSnapshotFailed(false);
    }
    const membership = await getCurrentMembership();
    if (gen !== baseGeneration.current) return;
    if (!membership) {
      dropSnapshot('customers');
      setCustomers([]);
      setBalances({});
      setSnapshotAt(null);
      throw new Error('No tenant membership.');
    }
    const shop = await getDefaultShopId();
    void getStorefrontSettings(shop)
      .then((c) => c && setShopInfo({ name: c.displayName, upiId: c.upiId ?? null }))
      .catch(() => undefined);
    noteSnapshotShops(userId, membership.shopIds, shop);
    const [c, b, d] = await Promise.all([
      listCustomers(),
      listCustomerBalances(),
      getShopBusinessDate(shop),
    ]);
    if (gen !== baseGeneration.current) return;
    setCanViewSuppliers(membership.role !== 'cashier');
    setCanEditMaster(['owner', 'manager'].includes(membership.role));
    setIsOwner(membership.role === 'owner');
    setTenantId(membership.tenantId);
    setShopId(shop);
    const balanceMap = Object.fromEntries(b.map((x) => [x.customer_id, x.balance_paise]));
    setCustomers(c);
    setBalances(balanceMap);
    setBusinessDate(d);
    setToday(d);
    setRev((n) => n + 1);
    setSnapshotAt(null);
    putSnapshot<CustomerBaseSnapshot>('customers', userId, shop, {
      customers: c,
      balances: balanceMap,
    });
  }
  async function refreshCustomer(customerId = selectedRef.current, shop = shopId) {
    if (customerId !== selectedRef.current) return; // a stale action's refresh: the screen moved on
    const generation = ++loadGeneration.current;
    setReadyFor('');
    setLedger([]);
    setOpenSales([]);
    setAllocations([]);
    setOpenAttempts([]);
    if (!customerId || !shop) return;
    const [l, s] = await Promise.all([
      listCustomerLedger(customerId),
      listCustomerOutstandingInvoices(customerId),
    ]);
    await waitForOfflineRuntime();
    const attempts = await listOpenFinancialAttempts(shop, customerId);
    if (generation !== loadGeneration.current || customerId !== selectedRef.current) return;
    setOpenAttempts(attempts);
    setLedger(l);
    setOpenSales(s);
    setAllocations(
      s.map((x) => ({ saleId: x.sale_invoice_id, docNo: x.doc_no, checked: false, amount: '' })),
    );
    setReadyFor(`${shop}:${customerId}`);
  }
  const noList = useLoad(
    async () => {
      // Once the page has its data the dates and ticks on it are the user's: a retry never reloads over them.
      if (!shopId) await refreshBase(snapshotAt === null);
    },
    [],
    (e) => {
      snapshotRefreshFailed('customers', e);
      setSnapshotFailed(true);
    },
  );
  const noCustomer = useLoad(
    async () => {
      if (readyFor !== `${shopId}:${selected}`) await refreshCustomer(selectedRef.current, shopId);
    },
    [selected, shopId],
    (e) => (refused(e) ? undefined : 'Could not load this customer yet. Trying again…'),
  );
  const allocated = useMemo(
    () => allocations.filter((a) => a.checked).reduce((sum, a) => sum + toPaise(a.amount), 0),
    [allocations],
  );

  async function addCustomer(ev: Event) {
    ev.preventDefault();
    if (creating || !tenantId) return; // a second tap would make the customer twice
    setError('');
    const form = ev.currentTarget as HTMLFormElement;
    const f = new FormData(form);
    const before = selectedRef.current;
    setCreating(true);
    try {
      const c = await createCustomer({
        tenantId,
        name: String(f.get('name')),
        phone: String(f.get('phone') || '') || undefined,
        address: String(f.get('address') || '') || undefined,
        creditLimitPaise: newCustomerLimit(f.get('creditLimit')),
        clientId: crypto.randomUUID(),
      });
      await refreshBase();
      // Another customer opened while this one was being saved stays open: a payment typed there is theirs.
      if (selectedRef.current === before) selectCustomer(c.id);
      setAdding(false);
      setMessage(`Customer ${c.name} created.`);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setCreating(false);
    }
  }

  /** The result of an action that ends after another customer was opened says whose it is. */
  const about = (id: string, text: string) =>
    id === selectedRef.current
      ? text
      : `${customers.find((c) => c.id === id)?.name ?? 'Another customer'}: ${text}`;

  async function receive(ev: Event) {
    ev.preventDefault();
    if (busy || !selected) return;
    if (readyFor !== `${shopId}:${selected}`) {
      setError('This customer is still loading. Try again in a moment.');
      return;
    }
    if (openAttempts.length) {
      setError('Resolve the receipt awaiting server confirmation first (Check status below).');
      return;
    }
    if (!shopId || !businessDate) {
      setError('Shop data is still loading.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const paymentPaise = toPaise(amount);
      if (paymentPaise <= 0) throw new Error('Payment must be greater than zero.');
      if (allocated > paymentPaise)
        throw new Error('Selected allocations exceed the payment amount.');
      for (const draft of allocations.filter((a) => a.checked)) {
        const invoice = openSales.find((s) => s.sale_invoice_id === draft.saleId);
        if (invoice && toPaise(draft.amount) > invoice.outstanding_paise)
          throw new Error(`Allocation for ${draft.docNo} exceeds its outstanding amount.`);
      }
      const payload: ReceiptPayload = {
        shopId,
        customerId: selected,
        businessDate,
        amountPaise: String(paymentPaise),
        mode,
        reference: reference || null,
        allocations: allocations
          .filter((a) => a.checked && toPaise(a.amount) > 0)
          .map((a) => ({ saleInvoiceId: a.saleId, amountPaise: String(toPaise(a.amount)) })),
      };
      await waitForOfflineRuntime();
      // Recheck the durable store for THIS account right before creating a new request: an
      // unresolved earlier receipt must be settled first, never bypassed by a fresh id.
      // Held across windows from the check until the send settles.
      const result = await withAccountLock(shopId, selected, async () => {
        const unresolved = await listOpenFinancialAttempts(shopId, selected);
        if (unresolved.length) {
          setOpenAttempts(unresolved);
          throw new Error(
            'Resolve the receipt awaiting server confirmation first (Check status below).',
          );
        }
        const draft = await newFinancialDraft({
          operation: 'record_customer_payment_v2',
          shopId,
          accountId: selected,
          payload,
        });
        return sendFinancialAttempt(draft.id, sendReceipt);
      });
      if (result.state === 'UNKNOWN') {
        setError(
          about(
            selected,
            'The server answer was lost. Do NOT record this payment again — use “Check status”.',
          ),
        );
        await refreshCustomer();
        return;
      }
      if (result.state === 'REJECTED')
        throw new Error(`Not recorded: ${result.errorMessage ?? result.errorCode}`);
      if (paidBy.current === selected) {
        setAmount('');
        setReference('');
      }
      setMessage(
        about(
          selected,
          'Payment recorded. Any unallocated remainder is retained as customer advance.',
        ),
      );
      await refreshBase();
      await refreshCustomer();
    } catch (e) {
      setError(about(selected, errorString(e)));
    } finally {
      setBusy(false);
    }
  }

  async function checkAttempt(a: FinancialAttempt) {
    setBusy(true);
    setError('');
    try {
      let r = await reconcileFinancialAttempt(a.id, lookupReceipt);
      // Not found on the server: the same request id and payload may be sent again.
      if (r.state === 'READY') r = await sendFinancialAttempt(r.id, sendReceipt);
      if (r.state === 'COMMITTED') setMessage(about(selected, 'Receipt confirmed by the server.'));
      else if (r.state === 'REJECTED')
        setError(about(selected, `Not recorded: ${r.errorMessage ?? r.errorCode}`));
      else
        setError(
          about(
            selected,
            `Still unknown: ${r.errorMessage ?? 'no answer'}. Try again when online.`,
          ),
        );
      await refreshBase();
      await refreshCustomer();
    } catch (e) {
      setError(about(selected, errorString(e)));
    } finally {
      setBusy(false);
    }
  }

  async function voidLedgerPayment(row: CustomerLedgerRow) {
    if (row.entry_type !== 'PAYMENT') return;
    // Only a row of the customer on screen, loaded for that customer, can be voided.
    if (
      row.customer_id !== selectedRef.current ||
      readyFor !== `${shopId}:${selectedRef.current}`
    ) {
      setError('This ledger is not loaded for the selected customer. Choose the customer again.');
      return;
    }
    if (
      !confirm(
        'Void this payment? The ledger entry will remain in history as a voided financial record.',
      )
    )
      return;
    setBusy(true);
    setError('');
    try {
      await voidPayment(row.ref_id);
      setMessage(about(row.customer_id, 'Payment voided.'));
      await refreshBase();
      await refreshCustomer();
    } catch (e) {
      setError(about(row.customer_id, errorString(e)));
    } finally {
      setBusy(false);
    }
  }

  const customer = customers.find((c) => c.id === selected);
  const balance = balances[selected] ?? 0;
  const balancesRead = !!shopId || snapshotAt !== null; // before that a missing balance is unknown, not zero
  // The ledger is read newest first up to the server's row cap: past it a sum of it would be short.
  const sold =
    readyFor === `${shopId}:${selected}` && ledger.length < 1000
      ? ledger.reduce((sum, r) => sum + (r.entry_type === 'SALE' ? r.debit_paise : 0), 0)
      : null;
  const openCustomer = (id: string, next: typeof view) => {
    selectCustomer(id);
    setView(next);
  };
  // Said on top of what the user is looking at: behind an open popup nobody would read it.
  const notices = (
    <>
      {[error, noList || noCustomer].map(
        (m) =>
          m && (
            <p role="alert" class="alert">
              {m}
            </p>
          ),
      )}
      {message && (
        <p role="status" class="success">
          {message}
        </p>
      )}
    </>
  );
  return (
    <main class="page wide customer-screen">
      <div class="ledger-head">
        <h1>Daily Ledger</h1>
      </div>
      <nav class="party-tabs" aria-label="Party type">
        {canViewSuppliers && <a href={appRoute.suppliers}>Suppliers</a>}
        <a href={appRoute.customers} aria-current="page">
          Customers
        </a>
      </nav>
      <SnapshotNote at={snapshotAt} failed={snapshotFailed} />
      {!selected && notices}
      {shopId && today && (
        <LedgerOverview
          shopId={shopId}
          today={today}
          rev={rev}
          side="in"
          full={canViewSuppliers}
          owed={owedTotal(Object.values(balances))}
          balances={new Map(customers.map((c) => [c.id, String(balances[c.id] ?? 0)]))}
          onOpen={(id) => openCustomer(id, 'ledger')}
        />
      )}
      {shopId && snapshotAt === null && !customers.length && (
        <p class="muted ledger-empty">No customers yet.</p>
      )}
      {customers.length > 0 && (
        <OwedList
          title="Outstanding summary"
          label="Search customer"
          rows={customers.map((c) => ({
            id: c.id,
            name: c.name,
            balance: String(balances[c.id] ?? 0),
            meta: c.phone || 'No phone',
            phone: c.phone,
          }))}
          owing="No customer owes anything."
          credit="advance"
          action="Receive"
          onAction={(id) => openCustomer(id, 'receipt')}
          onOpen={(id) => openCustomer(id, 'ledger')}
          currentId={selected}
        />
      )}
      <button
        type="button"
        class="kit-btn wide"
        onClick={() => {
          setError('');
          setAdding(true);
        }}
      >
        Add customer
      </button>
      <Sheet open={adding} title="Add customer" onClose={() => setAdding(false)}>
        <form onSubmit={addCustomer} class="form2">
          <label>
            Name
            <input name="name" autoComplete="off" required />
          </label>
          <label class="half">
            Phone
            <input name="phone" type="tel" placeholder="Optional" />
          </label>
          {canEditMaster && (
            <label class="half">
              Credit limit ₹
              <input name="creditLimit" inputMode="decimal" placeholder="No limit" />
            </label>
          )}
          <label>
            Address
            <input name="address" placeholder="Optional" />
          </label>
          {error && (
            <p role="alert" class="alert">
              {error}
            </p>
          )}
          <button class="primary" disabled={!tenantId || creating}>
            {creating ? 'Saving…' : 'Create customer'}
          </button>
        </form>
      </Sheet>

      {selected && (
        <div class="party-sheet" role="dialog" aria-label="Customer detail">
          <BackClose onClose={() => selectCustomer('')} />
          <header class="ps-head">
            <h2>{customer?.name ?? 'Customer'}</h2>
            <button
              type="button"
              class="ps-close"
              aria-label="Close customer"
              onClick={() => selectCustomer('')}
            >
              ×
            </button>
          </header>
          {notices}
          <StatGrid>
            <StatTile
              label={balance < 0 ? 'Advance available' : 'Customer owes'}
              value={balancesRead ? money(Math.abs(balance)) : '…'}
              tone={balancesRead ? (balance > 0 ? 'danger' : 'success') : undefined}
            />
            <StatTile label="Total sales" value={sold === null ? '…' : money(sold)} />
          </StatGrid>
          <p class="ps-meta">
            {[
              customer?.phone ? `📞 ${customer.phone}` : '',
              customer?.sale_credit_limit_paise != null
                ? `Credit limit ${money(customer.sale_credit_limit_paise)}`
                : '',
              customer?.gstin ? `GSTIN ${customer.gstin}` : '',
              customer?.address ?? '',
            ]
              .filter(Boolean)
              .join(' · ') || 'No extra info'}
          </p>
          <div class="ps-tools">
            {customer && customer.phone && (balances[customer.id] ?? 0) > 0 && (
              <a
                class="kit-btn small primary"
                target="_blank"
                rel="noopener noreferrer"
                data-testid="khata-reminder"
                href={whatsAppLink(
                  customer.phone,
                  khataReminder(customer.name, balances[customer.id] ?? 0, shopInfo),
                )}
              >
                Send reminder on WhatsApp
              </a>
            )}
            {customer && canEditMaster && (
              <PartyEditor
                key={customer.id}
                kind="customer"
                initial={{
                  name: customer.name,
                  phone: customer.phone,
                  gstin: customer.gstin,
                  address: customer.address,
                  creditLimitPaise: customer.sale_credit_limit_paise ?? null,
                  notes: customer.notes,
                }}
                onSave={async (v) => {
                  const saved = await updateCustomer({
                    id: customer.id,
                    ...v,
                    existing: {
                      phone: customer.phone,
                      gstin: customer.gstin,
                      address: customer.address,
                    },
                  });
                  await refreshBase();
                  setMessage(`Details of ${saved.name} saved.`);
                }}
                onArchive={async () => {
                  await archiveCustomer(customer.id);
                  selectCustomer('');
                  await refreshBase();
                  setMessage(`${customer.name} archived.`);
                }}
              />
            )}
            {customer && isOwner && !customer.erased_at && (
              <button
                type="button"
                class="kit-btn small"
                onClick={() => {
                  const reason = window.prompt(
                    `Erase ${customer.name}'s personal data (name, phone, address, GSTIN, notes)? Bills, payments and khata stay. This cannot be undone. Reason:`,
                  );
                  if (!reason || reason.trim().length < 3) return;
                  setError('');
                  void eraseCustomerPersonalData(customer.id, reason)
                    .then(() => {
                      setMessage('Personal data erased. Bills and khata are kept.');
                      return refreshBase();
                    })
                    .catch((e: unknown) => setError(errorSays(e)));
                }}
              >
                Erase personal data (DPDP)
              </button>
            )}
          </div>
          {selected && (
            <TaskTabs
              label="Customer tasks"
              value={view}
              onChange={setView}
              options={[
                { value: 'receipt', label: 'Receive payment' },
                { value: 'ledger', label: 'Ledger' },
              ]}
            />
          )}
          {selected && (
            <section>
              <h2 hidden={view !== 'receipt'}>Receive payment / allocate invoices</h2>
              {openAttempts.length > 0 && (
                <div class="alert" role="alert" aria-label="Unresolved receipts">
                  <p>Receipt awaiting server confirmation. Do not record it again.</p>
                  <ul>
                    {openAttempts.map((a) => (
                      <li key={a.id}>
                        {rupees(Number((a.payload as ReceiptPayload).amountPaise))} · {a.state}{' '}
                        <button type="button" disabled={busy} onClick={() => void checkAttempt(a)}>
                          Check status
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <form onSubmit={receive} hidden={view !== 'receipt'}>
                <div class="grid-form">
                  <label>
                    Business date
                    <input
                      type="date"
                      value={businessDate}
                      onInput={(e) => setBusinessDate((e.currentTarget as HTMLInputElement).value)}
                      required
                    />
                  </label>
                  <label>
                    Amount ₹
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={amount}
                      onInput={(e) => setAmount((e.currentTarget as HTMLInputElement).value)}
                      required
                    />
                  </label>
                  <label>
                    Mode
                    <select
                      value={mode}
                      onChange={(e) =>
                        setMode((e.currentTarget as HTMLSelectElement).value as typeof mode)
                      }
                    >
                      <option value="cash">Cash</option>
                      <option value="upi">UPI</option>
                      <option value="card">Card</option>
                      <option value="bank">Bank</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                  <label>
                    Reference
                    <input
                      value={reference}
                      onInput={(e) => setReference((e.currentTarget as HTMLInputElement).value)}
                    />
                  </label>
                </div>
                <h3>Invoice allocation</h3>
                {!openSales.length ? (
                  <p class="muted">No outstanding customer invoices.</p>
                ) : (
                  <ScrollTable>
                    <table>
                      <thead>
                        <tr>
                          <th>Select</th>
                          <th>Invoice</th>
                          <th>Date</th>
                          <th>Total</th>
                          <th>Outstanding</th>
                          <th>Allocate ₹</th>
                        </tr>
                      </thead>
                      <tbody>
                        {openSales.map((s) => {
                          const a = allocations.find((x) => x.saleId === s.sale_invoice_id);
                          return (
                            <tr>
                              <td>
                                <input
                                  aria-label={`Allocate ${s.doc_no}`}
                                  type="checkbox"
                                  checked={a?.checked ?? false}
                                  onChange={(e) =>
                                    setAllocations((v) =>
                                      v.map((x) =>
                                        x.saleId === s.sale_invoice_id
                                          ? {
                                              ...x,
                                              checked: (e.currentTarget as HTMLInputElement)
                                                .checked,
                                            }
                                          : x,
                                      ),
                                    )
                                  }
                                />
                              </td>
                              <td>{s.doc_no}</td>
                              <td>{dayText(s.business_date)}</td>
                              <td>{money(s.total_paise)}</td>
                              <td>{money(s.outstanding_paise)}</td>
                              <td>
                                <input
                                  aria-label={`Amount for ${s.doc_no}`}
                                  type="number"
                                  min="0"
                                  max={(s.outstanding_paise / 100).toFixed(2)}
                                  step="0.01"
                                  disabled={!a?.checked}
                                  value={a?.amount ?? ''}
                                  onInput={(e) =>
                                    setAllocations((v) =>
                                      v.map((x) =>
                                        x.saleId === s.sale_invoice_id
                                          ? {
                                              ...x,
                                              amount: (e.currentTarget as HTMLInputElement).value,
                                            }
                                          : x,
                                      ),
                                    )
                                  }
                                />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </ScrollTable>
                )}
                <p>
                  Allocated {money(allocated)} · Unallocated advance{' '}
                  {money(Math.max(0, toPaise(amount) - allocated))}
                </p>
                <button
                  class="primary"
                  disabled={
                    busy ||
                    !shopId ||
                    !businessDate ||
                    readyFor !== `${shopId}:${selected}` ||
                    openAttempts.length > 0
                  }
                >
                  {busy
                    ? 'Saving…'
                    : readyFor !== `${shopId}:${selected}`
                      ? 'Loading…'
                      : 'Record payment'}
                </button>
              </form>
            </section>
          )}

          {selected && (
            <section hidden={view !== 'ledger'}>
              <h2>Customer ledger</h2>
              {readyFor !== `${shopId}:${selected}` ? (
                <p class="muted">Loading…</p>
              ) : !ledger.length ? (
                <p class="muted">No ledger entries.</p>
              ) : (
                <ul class="pay-cards">
                  {ledger.map((r) => (
                    <li key={`${r.entry_type}:${r.ref_id}`} data-testid="customer-entry">
                      <div class="pay-card-head">
                        <span>
                          <strong>{ENTRY[r.entry_type] ?? r.entry_type}</strong>
                          {r.entry_type !== 'OPENING' && <small>{r.reference}</small>}
                        </span>
                        <span class="ledger-side">
                          <strong class={`num ${r.debit_paise ? 'money-negative' : 'ledger-in'}`}>
                            {r.debit_paise ? '+' : '−'}
                            {money(r.debit_paise || r.credit_paise)}
                          </strong>
                          <small>{dayText(r.business_date)}</small>
                        </span>
                      </div>
                      {r.entry_type === 'PAYMENT' && (
                        <div class="pay-card-actions">
                          <button
                            type="button"
                            class="kit-btn small"
                            disabled={
                              busy ||
                              readyFor !== `${shopId}:${selected}` ||
                              r.customer_id !== selected
                            }
                            onClick={() => void voidLedgerPayment(r)}
                          >
                            Void payment
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {selected && view === 'ledger' && shopId && businessDate && customer && (
            <section class="customer-ledger">
              <h2>Statement</h2>
              <CustomerStatement
                key={`${shopId}:${selected}`}
                shopId={shopId}
                customerId={selected}
                customerName={customer.name}
                businessDate={businessDate}
                phone={customer.phone}
              />
            </section>
          )}
        </div>
      )}
    </main>
  );
}
