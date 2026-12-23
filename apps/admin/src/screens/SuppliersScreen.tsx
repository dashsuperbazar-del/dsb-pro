import { Sheet, StatGrid, StatTile } from '../components/Kit';
import { useNewDay } from '../lib/businessDay';
import { confirmNewPartyName, oldestUnpaidDays } from '../lib/partyNames';
import { errorText } from '../lib/friendlyError';
import { useLoad } from '../lib/useLoad';
import { useEffect, useRef, useState } from 'preact/hooks';
import { withAccountLock } from '../lib/accountLock';
import {
  getCurrentMembership,
  getDefaultShopId,
  getShopBusinessDate,
  listParties,
  updateParty,
  archiveParty,
  type Party,
  getSupplierOutstanding,
  createParty,
  getSupplierPaymentsDue,
  getAgingReportV2,
  listPurchaseHistory,
  listSupplierAllocations,
  listSupplierBills,
  listSupplierPayments,
  lookupSupplierRequest,
  type PaymentMode,
  type SupplierBill,
  type SupplierOperation,
  type SupplierOutstandingRow,
  type SupplierPayment,
} from '@dsb-pro/adapters';
import { parseRupeesToPaise, type Role } from '@dsb-pro/core';
import {
  copyRejectedFinancialAttempt,
  discardFinancialDraft,
  editFinancialDraft,
  listFinancialDrafts,
  listOpenFinancialAttempts,
  newFinancialDraft,
  reconcileFinancialAttempt,
  sendFinancialAttempt,
  waitForOfflineRuntime,
  type FinancialAttempt,
} from '../lib/offlineSync';
import { TaskTabs } from '../components/TaskTabs';
import { PartyEditor } from '../components/PartyEditor';
import { SupplierStatement } from '../components/SupplierStatement';
import { SupplierSchedulePanel } from '../components/SupplierSchedulePanel';
import { DuplicateBillsCheck, PartyMergePanel } from '../components/PartyMergePanel';
import { BulkSupplierPayments } from '../components/BulkSupplierPayments';
import { PaySupplierPanel } from '../components/PaySupplierPanel';
import { SupplierEmptyState } from '../components/SupplierEmptyState';
import '../d5.css';
import { SnapshotNote } from '../components/SnapshotNote';
import {
  dropSnapshot,
  noteSnapshotShops,
  peekSnapshot,
  putSnapshot,
  snapshotRefreshFailed,
  snapshotUserId,
} from '../lib/routeSnapshot';

type SupplierBaseSnapshot = { summary: SupplierOutstandingRow[]; parties: Party[] };
import { appRoute } from '../lib/paths';
import { fifoAllocate, supplierSender, type RecordPayload } from '../lib/supplierPaymentFlow';
import { rupees, paiseToDecimal } from '../lib/money';
import { t } from '../lib/i18n';

export { rupees };
const toPaiseText = (r: string) => String(parseRupeesToPaise(r || '0'));

const sender = supplierSender;
const lookup = (a: FinancialAttempt) =>
  lookupSupplierRequest(a.shopId, a.operation as SupplierOperation, a.id);

export function SuppliersScreen({ url }: { url?: string } = {}) {
  const context = new URL(url ?? window.location.href, window.location.origin).searchParams;
  const contextSupplier = context.get('supplier') || '';
  const contextBill = context.get('bill') || '';
  const contextView =
    context.get('view') === 'payment'
      ? 'payment'
      : context.get('view') === 'ledger'
        ? 'ledger'
        : 'bills';
  const contextUsed = useRef('');
  const targetBillUsed = useRef('');
  const [supplierSearch, setSupplierSearch] = useState('');
  const [view, setView] = useState<'bills' | 'payment' | 'history' | 'ledger'>('bills');
  const [role, setRole] = useState<Role | null>(null);
  const [shopId, setShopId] = useState('');
  const [businessDate, setBusinessDate] = useState('');
  useNewDay(shopId, businessDate, (now) => {
    setBusinessDate(now);
    setConfirming(false); // reviewed with the old date
  });
  const [tenantId, setTenantId] = useState('');
  // The first read of the supplier list has finished (the empty state shows only then, never while loading).
  const [baseLoaded, setBaseLoaded] = useState(false);
  // Display-only hints for the cards: latest bill date per supplier and who has a payment overdue.
  // Read separately and ignored on any failure; they never change a figure or a payment.
  const [lastBill, setLastBill] = useState<Map<string, string>>(new Map());
  const [overdue, setOverdue] = useState<Map<string, number>>(new Map());
  // Age of the oldest bill still owed per supplier (owner: bills are usually paid in 2–4 months).
  // Old-DSB ledger: '+ Payment' and 'Bulk Pay' open as sheets; ?pay=1 (Home 'Pay supplier') opens the first.
  const [payOpen, setPayOpen] = useState(
    () => new URLSearchParams(window.location.search).get('pay') === '1',
  );
  const [bulkOpen, setBulkOpen] = useState(false);
  const [unpaidAge, setUnpaidAge] = useState<Map<string, number>>(new Map());
  const [sortOldest, setSortOldest] = useState(false);
  const [summary, setSummary] = useState<SupplierOutstandingRow[]>([]);
  const [partyId, setPartyId] = useState('');
  // The supplier on screen right now; refreshes from actions that started under another supplier are
  // ignored instead of taking the screen back (V003 VF-007 audit).
  const partyRef = useRef('');
  const [bills, setBills] = useState<SupplierBill[]>([]);
  const [payments, setPayments] = useState<SupplierPayment[]>([]);
  const [open, setOpen] = useState<FinancialAttempt[]>([]);
  const [mergedInto, setMergedInto] = useState<{ id: string; name: string } | null>(null);
  const [draft, setDraft] = useState<FinancialAttempt | null>(null);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<PaymentMode>('cash');
  const [reference, setReference] = useState('');
  const [alloc, setAlloc] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loadedParty, setLoadedParty] = useState('');
  const restoredFor = useRef('');
  // The shop:party the screen currently shows; late results for any other selection are dropped.
  const current = useRef('');
  // Reads of one supplier can overlap (a payment syncs while the first is on its way): an older answer never replaces a
  // newer one, or a bill just paid would show as due again.
  const asked = useRef(0);
  const applied = useRef(0);
  const [allParties, setAllParties] = useState<Party[]>([]);
  const [snapshotAt, setSnapshotAt] = useState<number | null>(null);
  const [snapshotFailed, setSnapshotFailed] = useState(false);
  const baseGeneration = useRef(0);

  const canPost = role === 'owner' || role === 'manager';
  const isOwner = role === 'owner';

  function forgetBase() {
    dropSnapshot('suppliers');
    setSummary([]);
    setAllParties([]);
    setSnapshotAt(null);
  }
  async function refreshBase(showSaved = false) {
    const gen = ++baseGeneration.current;
    // SP2: on first open show the last supplier summary at once (display only). Payments always load
    // fresh bills below; the editor and deep links wait for the fresh supplier list.
    const userId = await snapshotUserId();
    const snap = showSaved ? peekSnapshot<SupplierBaseSnapshot>('suppliers', userId) : null;
    if (snap && gen === baseGeneration.current) {
      setSummary(snap.value.summary);
      setAllParties(snap.value.parties);
      setSnapshotAt(snap.at);
      setSnapshotFailed(false);
    }
    const m = await getCurrentMembership();
    if (gen !== baseGeneration.current) return;
    if (!m) {
      forgetBase();
      throw new Error('No tenant membership.');
    }
    setRole(m.role);
    setTenantId(m.tenantId);
    if (m.role === 'cashier') {
      forgetBase();
      return;
    }
    const shop = m.shopIds[0] ?? (await getDefaultShopId());
    if (gen !== baseGeneration.current) return;
    setShopId(shop);
    noteSnapshotShops(userId, m.shopIds, shop);
    const [s, d, parties] = await Promise.all([
      getSupplierOutstanding(shop),
      getShopBusinessDate(shop),
      listParties(),
    ]);
    if (gen !== baseGeneration.current) return;
    setSummary(s);
    setAllParties(parties);
    setBusinessDate(d);
    setBaseLoaded(true);
    void loadCardHints(shop, d, m.role);
    setSnapshotAt(null);
    putSnapshot<SupplierBaseSnapshot>('suppliers', userId, shop, { summary: s, parties });
  }
  function loadCardHints(shop: string, date: string, r: Role) {
    if (r !== 'owner' && r !== 'manager') return Promise.resolve();
    const hints = [
      // The list is newest first (business date), so a supplier's first posted bill found in this page is its
      // true latest bill; a supplier with none in the page gets no date (never a wrong, older one).
      Promise.resolve()
        .then(() => listPurchaseHistory(shop, 0))
        .then((bills) => {
          const next = new Map<string, string>();
          for (const b of bills)
            if (
              b.status === 'POSTED' &&
              b.party_id &&
              (next.get(b.party_id) ?? '') < b.business_date
            )
              next.set(b.party_id, b.business_date);
          setLastBill(next);
        }),
      Promise.resolve()
        .then(() => getSupplierPaymentsDue(shop, date))
        .then((due) => {
          const next = new Map<string, number>();
          for (const d of due)
            if (d.daysOverdue > 0)
              next.set(d.partyId, Math.max(next.get(d.partyId) ?? 0, d.daysOverdue));
          setOverdue(next);
        }),
      Promise.resolve()
        .then(() => getAgingReportV2('supplier', shop, date))
        .then((r) => {
          const next = new Map<string, number>();
          for (const a of r.accounts) {
            const d = oldestUnpaidDays(a.details ?? []);
            if (d !== null) next.set(a.accountId, d);
          }
          setUnpaidAge(next);
        }),
    ];
    return Promise.allSettled(hints).then(() => undefined);
  }
  async function createSupplier(v: { name: string; phone: string; gstin: string }) {
    if (!tenantId) throw new Error('Shop data is still loading. Try again in a moment.');
    if (!confirmNewPartyName(v.name, allParties)) return;
    const made = await createParty({
      tenantId,
      name: v.name,
      phone: v.phone || undefined,
      gstin: v.gstin || undefined,
      clientId: crypto.randomUUID(),
    });
    await refreshBase();
    await changeParty(made.id);
    setMessage(`Created supplier ${made.name}.`);
  }
  async function refreshParty(shop = shopId, party = partyRef.current) {
    if (party !== partyRef.current) return;
    const key = `${shop}:${party}`;
    current.current = key;
    if (!shop || !party) {
      setBills([]);
      setPayments([]);
      setOpen([]);
      setDraft(null);
      return;
    }
    const read = ++asked.current;
    await waitForOfflineRuntime();
    const [b, p, o, drafts] = await Promise.all([
      listSupplierBills(shop, party),
      listSupplierPayments(shop, party),
      listOpenFinancialAttempts(shop, party),
      listFinancialDrafts(shop, party),
    ]);
    if (current.current !== key || read < applied.current) return; // a newer selection or read owns the screen
    applied.current = read;
    setBills(b);
    setPayments(p);
    setOpen(o);
    const d = drafts.find((x) => x.operation === 'supplier.record.v1') ?? null;
    setDraft(d);
    // Restore a saved draft only once per supplier switch, never over what the user is typing.
    if (d && restoredFor.current !== party) {
      const pl = d.payload as RecordPayload;
      setAmount(pl.amountPaise === '0' ? '' : String(Number(pl.amountPaise) / 100));
      setMode(pl.mode);
      setReference(pl.reference ?? '');
      setAlloc(
        Object.fromEntries(
          pl.allocations.map((a) => [a.purchaseBillId, String(Number(a.amountPaise) / 100)]),
        ),
      );
    }
    restoredFor.current = party;
    setLoadedParty(party);
  }
  // A payment saved by the Record payment form reached the server through sync: the balances are read again, and asked
  // for until they come (one lost answer left the list empty, or the balance from before the payment).
  const [paid, setPaid] = useState(0);
  const noList = useLoad(
    () => refreshBase(!baseLoaded && snapshotAt === null),
    [paid],
    (e) => {
      snapshotRefreshFailed('suppliers', e);
      setSnapshotFailed(true);
      if (!navigator.onLine)
        return 'You are offline. Balances and bills load when you are back online. Pay supplier below works from what is saved on this device.';
    },
  );
  const noParty = useLoad(() => refreshParty(), [shopId, partyId, paid]);
  useEffect(() => {
    const onPaid = () => setPaid((n) => n + 1);
    window.addEventListener('dsb-offline-supplier-payments', onPaid);
    return () => window.removeEventListener('dsb-offline-supplier-payments', onPaid);
  }, []);

  useEffect(() => {
    if (
      snapshotAt !== null ||
      !shopId ||
      !contextSupplier ||
      !allParties.some((p) => p.id === contextSupplier)
    )
      return;
    const key = contextSupplier + ':' + contextBill + ':' + contextView;
    if (contextUsed.current === key) return;
    contextUsed.current = key;
    void changeParty(contextSupplier)
      .then(() => setView(contextView))
      .catch((e) => setError(errorText(e)));
  }, [shopId, allParties, snapshotAt, contextSupplier, contextBill, contextView]);
  useEffect(() => {
    if (!contextBill || loadedParty !== contextSupplier || targetBillUsed.current === contextBill)
      return;
    targetBillUsed.current = contextBill;
    if (draft || open.length || amount || Object.keys(alloc).length) {
      setMessage('Your existing payment draft is kept. Review its allocation before recording.');
      return;
    }
    // The Record payment form ticks the linked bill itself (presetBillId).
  }, [loadedParty, bills, draft, open, contextSupplier, contextBill]);
  function autoAllocate() {
    try {
      const { allocations } = fifoAllocate(bills, BigInt(toPaiseText(amount)));
      const next: Record<string, string> = {};
      for (const a of allocations) next[a.purchaseBillId] = paiseToDecimal(a.amountPaise);
      setAlloc(next);
      setConfirming(false);
      setMessage(
        'Oldest-first allocation prepared. Review before recording; any remainder stays as advance.',
      );
    } catch (e) {
      setError(errorText(e));
    }
  }
  function payload(): RecordPayload {
    return {
      shopId,
      partyId,
      businessDate: businessDate || null,
      amountPaise: toPaiseText(amount),
      mode,
      reference: reference.trim() || null,
      allocations: Object.entries(alloc)
        .filter(([, v]) => v && parseRupeesToPaise(v) > 0)
        .map(([purchaseBillId, v]) => ({ purchaseBillId, amountPaise: toPaiseText(v) })),
    };
  }
  async function saveDraft(): Promise<FinancialAttempt> {
    const pl = payload();
    if (draft) return editFinancialDraft(draft.id, pl);
    const d = await newFinancialDraft({
      operation: 'supplier.record.v1',
      shopId,
      accountId: partyId,
      payload: pl,
    });
    setDraft(d);
    return d;
  }
  async function changeParty(next: string) {
    if (
      draft &&
      !confirm(
        'Keep the unsaved payment draft for this supplier? OK = keep it, Cancel = discard it.',
      )
    ) {
      await discardFinancialDraft(draft.id);
    } else if (draft) {
      await editFinancialDraft(draft.id, payload()); // keep the latest edits, not the older save
    } else if (!draft && (amount || Object.keys(alloc).length)) {
      if (confirm('Save this payment as a draft for this supplier?')) await saveDraft();
    }
    setAmount('');
    setMode('cash');
    setReference('');
    setAlloc({});
    setLoadedParty('');
    setBills([]);
    setPayments([]);
    setOpen([]);
    setDraft(null);
    current.current = '';
    applied.current = ++asked.current; // no read from before the switch may apply, not even back at the same supplier
    restoredFor.current = '';
    partyRef.current = next;
    setPartyId(next);
    setConfirming(false);
    setMessage('');
    setError('');
  }

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await fn();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  function report(a: FinancialAttempt) {
    if (a.state === 'COMMITTED') setMessage('Recorded and confirmed by the server.');
    else if (a.state === 'REJECTED') setError(`Not recorded: ${a.errorMessage ?? a.errorCode}`);
    else if (a.state === 'UNKNOWN')
      setError(
        'The server answer was lost. Do NOT record this payment again — use “Check status” below.',
      );
  }
  const submitRecord = () =>
    run(async () => {
      const pl = payload();
      if (!pl.businessDate) throw new Error('Business date not loaded yet. Try again in a moment.');
      if (Number(pl.amountPaise) <= 0) throw new Error('Enter the amount already paid.');
      const total = pl.allocations.reduce((s, a) => s + Number(a.amountPaise), 0);
      if (total > Number(pl.amountPaise))
        throw new Error('Bill allocations exceed the payment amount.');
      // Recheck the durable store for this supplier right before sending (V002 VF-007).
      // Held across windows from the check until the send settles.
      const result = await withAccountLock(shopId, partyId, async () => {
        const unresolvedNow = (await listOpenFinancialAttempts(shopId, partyId)).filter(
          (a) => a.state !== 'READY' || a.id !== draft?.id,
        );
        if (unresolvedNow.length) {
          setOpen(unresolvedNow);
          throw new Error('Resolve the payment awaiting server confirmation first.');
        }
        const d = await saveDraft();
        return sendFinancialAttempt(d.id, sender);
      });
      report(result);
      setConfirming(false);
      // A final attempt is never edited again. After a rejection the fields stay, so the next
      // review saves them as a new draft with a new request id (the spec's "copy to new draft").
      if (result.state === 'REJECTED') setDraft(null);
      if (result.state === 'COMMITTED') {
        setDraft(null);
        setAmount('');
        setReference('');
        setAlloc({});
      }
      await Promise.all([refreshParty(), refreshBase()]);
    });
  const oneOff = (operation: SupplierOperation, pl: Record<string, unknown>) =>
    run(async () => {
      const d = await newFinancialDraft({ operation, shopId, accountId: partyId, payload: pl });
      report(await sendFinancialAttempt(d.id, sender));
      await Promise.all([refreshParty(), refreshBase()]);
    });
  const reconcile = (a: FinancialAttempt) =>
    run(async () => {
      const r = await reconcileFinancialAttempt(a.id, lookup);
      if (r.state === 'READY') {
        // The server never saw it: the same request id and payload may be sent again.
        report(await sendFinancialAttempt(r.id, sender));
      } else if (r.state === 'UNKNOWN')
        setError(`Still unknown: ${r.errorMessage}. Ask an owner or manager to check again.`);
      else report(r);
      await Promise.all([refreshParty(), refreshBase()]);
    });

  if (role === 'cashier') {
    return (
      <main>
        <p role="alert">Supplier payments are not available to cashiers.</p>
        <a href={appRoute.home}>{t('home')}</a>
      </main>
    );
  }
  const party = summary.find((s) => s.partyId === partyId);
  const unresolved = open.filter((a) => a.state !== 'READY' || a.id !== draft?.id);
  const pl = payload();
  const allocTotal = pl.allocations.reduce((s, a) => s + Number(a.amountPaise), 0);
  // The older on-page form stays only to finish a draft it saved before; new payments use the simple form.
  const legacyPay = canPost && (!!draft || confirming);

  return (
    <main class="supplier-screen">
      <div class="row ledger-head">
        <h1>{t('suppliers')}</h1>
        <button type="button" class="kit-btn small" onClick={() => setBulkOpen(true)}>
          Bulk Pay
        </button>
        <button type="button" class="kit-btn small primary" onClick={() => setPayOpen(true)}>
          + Payment
        </button>
        <nav class="party-tabs" aria-label="Party type">
          <a href={appRoute.suppliers} aria-current="page">
            Suppliers
          </a>
          <a href={appRoute.customers}>Customers</a>
        </nav>
      </div>
      <p class="hint">
        This app records money you have already paid a supplier. It does not send money.
      </p>
      {[error, noList || noParty].map(
        (m) =>
          m && (
            <p role="alert" class="alert">
              {m}
            </p>
          ),
      )}
      {message && <p role="status">{message}</p>}
      <Sheet open={payOpen} title="Record payment" onClose={() => setPayOpen(false)}>
        <PaySupplierPanel />
      </Sheet>
      <SnapshotNote at={snapshotAt} failed={snapshotFailed} />
      <Sheet open={bulkOpen} title="Bulk Pay" onClose={() => setBulkOpen(false)}>
        {canPost && shopId && businessDate && snapshotAt === null && (
          <BulkSupplierPayments
            shopId={shopId}
            businessDate={businessDate}
            suppliers={summary}
            onDone={(results) => {
              // The open supplier's panel must not keep an amount that was just recorded in bulk.
              if (results.some((r) => r.partyId === partyRef.current && r.status !== 'skipped')) {
                setAmount('');
                setAlloc({});
                setConfirming(false);
              }
              void Promise.all([refreshParty(), refreshBase()]).catch((e) =>
                setError(errorText(e)),
              );
            }}
          />
        )}
      </Sheet>

      <section class="mobile-records">
        <h2>Summary</h2>
        <label class="search-field">
          Find supplier
          <input
            value={supplierSearch}
            onInput={(e) => setSupplierSearch(e.currentTarget.value)}
            placeholder="Supplier name"
          />
        </label>
        {baseLoaded && snapshotAt === null && summary.length === 0 && (
          <SupplierEmptyState
            canAdd={canPost}
            title={allParties.length ? 'No supplier bills yet' : 'No suppliers yet'}
            onCreate={createSupplier}
          />
        )}
        {unpaidAge.size > 0 && (
          <label>
            <input
              type="checkbox"
              checked={sortOldest}
              onChange={(e) => setSortOldest(e.currentTarget.checked)}
            />
            Oldest unpaid first
          </label>
        )}
        <ul class="supplier-cards">
          {summary
            .filter((s) => s.partyName.toLowerCase().includes(supplierSearch.toLowerCase()))
            .sort((a, b) =>
              sortOldest ? (unpaidAge.get(b.partyId) ?? -1) - (unpaidAge.get(a.partyId) ?? -1) : 0,
            )
            .map((s) => {
              const age = unpaidAge.get(s.partyId);
              const net = BigInt(s.netLedgerBalance);
              const late = overdue.get(s.partyId);
              const last = lastBill.get(s.partyId);
              return (
                <li
                  key={s.partyId}
                  class={`supplier-card${partyId === s.partyId ? ' current' : ''}`}
                >
                  <div class="supplier-card-head">
                    <button class="link" onClick={() => void changeParty(s.partyId)}>
                      {s.partyName}
                    </button>
                    {age !== undefined && age > 0 && (
                      <span
                        class={`badge ${age > 120 ? 'settle-unpaid' : age > 60 ? 'settle-partial' : 'muted'}`}
                        data-testid="supplier-unpaid-age"
                      >
                        Unpaid {age} day{age === 1 ? '' : 's'}
                      </span>
                    )}
                    {late !== undefined && (
                      <span class="badge settle-unpaid" data-testid="supplier-overdue">
                        Payment overdue · {late} day{late === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>
                  <p class="supplier-owed">
                    <span class="muted">{net < 0n ? 'Credit with supplier' : 'You owe'}</span>{' '}
                    <strong class="num">
                      {rupees(net < 0n ? (-net).toString() : s.netLedgerBalance)}
                    </strong>
                  </p>
                  <p class="muted supplier-meta">
                    {[
                      last ? `Last bill ${last}` : '',
                      s.grossOpenBills !== s.netLedgerBalance
                        ? `Open bills ${rupees(s.grossOpenBills)}`
                        : '',
                      BigInt(s.unallocatedCashAdvances) > 0n
                        ? `Advance ${rupees(s.unallocatedCashAdvances)}`
                        : '',
                      BigInt(s.returnCredits) > 0n
                        ? `Return credits ${rupees(s.returnCredits)}`
                        : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {s.strandedAllocationsOnVoidBills > 0 && (
                    <p class="alert">
                      ⚠ {s.strandedAllocationsOnVoidBills} payment(s) on void bills — owner must
                      release
                    </p>
                  )}
                  <div class="supplier-card-actions">
                    {canPost && (
                      <a
                        class="kit-btn small"
                        href={`${appRoute.purchases}?new=1&supplier=${s.partyId}`}
                      >
                        + New bill
                      </a>
                    )}
                    {net > 0n && (
                      <button
                        type="button"
                        class="kit-btn small primary"
                        onClick={() => {
                          void changeParty(s.partyId).then(() => setView('payment'));
                        }}
                      >
                        Pay now
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
        </ul>
        <label>
          Supplier{' '}
          <select
            value={partyId}
            onChange={(e) => void changeParty((e.target as HTMLSelectElement).value)}
            aria-label="Supplier"
          >
            <option value="">Select…</option>
            {[
              ...summary.map((s) => ({ partyId: s.partyId, partyName: s.partyName })),
              // Suppliers with no bills or payments yet can still receive an advance.
              ...allParties
                .filter((p) => !summary.some((s) => s.partyId === p.id))
                .map((p) => ({ partyId: p.id, partyName: p.name })),
            ].map((s) => (
              <option key={s.partyId} value={s.partyId}>
                {s.partyName}
              </option>
            ))}
          </select>
        </label>
      </section>

      {partyId && (
        <div class="party-sheet" role="dialog" aria-label="Supplier detail">
          <header class="ps-head">
            <h2>
              {allParties.find((p) => p.id === partyId)?.name ??
                summary.find((r) => r.partyId === partyId)?.partyName ??
                'Supplier'}
            </h2>
            <button
              type="button"
              class="ps-close"
              aria-label="Close supplier"
              onClick={() => void changeParty('')}
            >
              ×
            </button>
          </header>
          {(() => {
            const row = summary.find((r) => r.partyId === partyId);
            if (!row) return null;
            const net = BigInt(row.netLedgerBalance);
            return (
              <StatGrid>
                <StatTile
                  label={net < 0n ? 'Credit with supplier' : 'Outstanding'}
                  value={rupees(net < 0n ? (-net).toString() : row.netLedgerBalance)}
                  tone={net > 0n ? 'danger' : 'success'}
                />
                <StatTile label="Open bills" value={rupees(row.grossOpenBills)} />
              </StatGrid>
            );
          })()}
          <div class="ps-tools">
            {canPost &&
              partyId &&
              snapshotAt === null &&
              (() => {
                const party = allParties.find((p) => p.id === partyId);
                if (!party) return null;
                return (
                  <>
                    <PartyEditor
                      key={party.id}
                      kind="supplier"
                      initial={{
                        name: party.name,
                        phone: party.phone,
                        gstin: party.gstin,
                        address: party.address ?? null,
                      }}
                      onSave={async (v) => {
                        const saved = await updateParty({
                          id: party.id,
                          ...v,
                          existing: {
                            phone: party.phone,
                            gstin: party.gstin,
                            address: party.address,
                          },
                        });
                        await refreshBase();
                        setMessage(`Details of ${saved.name} saved.`);
                      }}
                      onArchive={async () => {
                        await archiveParty(party.id);
                        await changeParty('');
                        await refreshBase();
                        setMessage(`${party.name} archived.`);
                      }}
                    />
                    <PartyMergePanel
                      shopId={shopId}
                      party={{ id: party.id, name: party.name }}
                      others={allParties
                        .filter((p) => p.id !== party.id)
                        .map((p) => ({ id: p.id, name: p.name }))}
                      blockedReason={
                        open.length > 0 || draft
                          ? `A payment to ${party.name} is waiting or saved as a draft. Send or discard it first.`
                          : null
                      }
                      onMerged={async (targetId, targetName) => {
                        await changeParty(targetId);
                        await refreshBase();
                        setMessage(`${party.name} merged into ${targetName}. Nothing was deleted.`);
                        setMergedInto({ id: targetId, name: targetName });
                      }}
                    />
                  </>
                );
              })()}
            {shopId && mergedInto && mergedInto.id === partyId && (
              <DuplicateBillsCheck
                shopId={shopId}
                partyId={mergedInto.id}
                partyName={mergedInto.name}
              />
            )}
          </div>
          {canPost && (
            <p class="context-actions">
              <a href={appRoute.purchases + '?new=1&supplier=' + encodeURIComponent(partyId)}>
                New purchase for this supplier
              </a>
              <a href={appRoute.purchases}>Purchase bills</a>
            </p>
          )}
          {canPost && shopId && partyId && (
            <SupplierSchedulePanel
              shopId={shopId}
              partyId={partyId}
              partyName={summary.find((r) => r.partyId === partyId)?.partyName ?? ''}
            />
          )}
          <TaskTabs
            label="Supplier tasks"
            value={view}
            onChange={setView}
            options={[
              { value: 'bills', label: 'Bills' },
              { value: 'payment', label: 'Record payment' },
              { value: 'history', label: 'Payments' },
              { value: 'ledger', label: 'Ledger' },
            ]}
          />
          {unresolved.length > 0 && (
            <section class="alert" role="alert" aria-label="Unresolved payments">
              <h2>Payments awaiting server confirmation</h2>
              <p>Resolve these before recording another payment to this supplier.</p>
              <ul>
                {unresolved.map((a) => (
                  <li key={a.id}>
                    {a.operation} · {a.state} · request {a.id.slice(0, 8)}
                    {(a.payload as { amountPaise?: string }).amountPaise && (
                      <> · {rupees(String((a.payload as { amountPaise: string }).amountPaise))}</>
                    )}{' '}
                    {a.state === 'UNKNOWN' && (
                      <button disabled={busy} onClick={() => void reconcile(a)}>
                        Check status
                      </button>
                    )}
                    {a.state === 'READY' && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            report(await sendFinancialAttempt(a.id, sender));
                            await refreshParty();
                          })
                        }
                      >
                        Send
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section class="mobile-records" hidden={view !== 'bills' && view !== 'payment'}>
            <h2>Open bills</h2>
            {legacyPay && view === 'payment' && (
              <button
                type="button"
                disabled={busy || confirming || !amount || unresolved.length > 0}
                onClick={autoAllocate}
              >
                Auto · oldest first
              </button>
            )}
            <table>
              <thead>
                <tr>
                  <th>Bill</th>
                  <th>Date</th>
                  <th>Total</th>
                  <th>Returned</th>
                  <th>Paid</th>
                  <th>Outstanding</th>
                  {legacyPay && <th>Allocate ₹</th>}
                </tr>
              </thead>
              <tbody>
                {bills.map((b) => (
                  <tr key={b.purchase_bill_id}>
                    <td data-label="Bill">{b.bill_no ?? b.purchase_bill_id.slice(0, 8)}</td>
                    <td data-label="Date">{b.business_date}</td>
                    <td data-label="Total">{rupees(b.total_paise)}</td>
                    <td data-label="Returned">{rupees(b.returned_paise)}</td>
                    <td data-label="Paid">{rupees(b.allocated_paise)}</td>
                    <td data-label="Outstanding">{rupees(b.outstanding_paise)}</td>
                    {legacyPay && (
                      <td>
                        {b.outstanding_paise > 0 && (
                          <>
                            <input
                              inputMode="decimal"
                              aria-label={`Allocate to ${b.bill_no ?? b.purchase_bill_id}`}
                              value={alloc[b.purchase_bill_id] ?? ''}
                              disabled={confirming || unresolved.length > 0}
                              onInput={(e) =>
                                setAlloc({
                                  ...alloc,
                                  [b.purchase_bill_id]: (e.target as HTMLInputElement).value,
                                })
                              }
                            />
                            <button
                              type="button"
                              disabled={busy || confirming || unresolved.length > 0}
                              onClick={() => {
                                try {
                                  const next = {
                                    ...alloc,
                                    [b.purchase_bill_id]: paiseToDecimal(b.outstanding_paise),
                                  };
                                  setAlloc(next);
                                  setConfirming(false);
                                  setMessage(
                                    'Full bill allocation selected. Enter or check the amount you actually paid.',
                                  );
                                } catch (e) {
                                  setError(errorText(e));
                                }
                              }}
                            >
                              Full
                            </button>
                          </>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {canPost && loadedParty === partyId && !legacyPay && view === 'payment' && (
            <section>
              <h2>{t('recordPaymentMade')}</h2>
              {unresolved.length > 0 ? (
                <p data-testid="pay-blocked">Blocked until the payments above are resolved.</p>
              ) : (
                <PaySupplierPanel
                  key={partyId}
                  fixedPartyId={partyId}
                  presetBillId={contextSupplier === partyId ? contextBill : ''}
                />
              )}
            </section>
          )}
          {canPost && loadedParty === partyId && legacyPay && (
            <section hidden={view !== 'payment'}>
              <h2>{t('recordPaymentMade')}</h2>
              <p class="hint">Finish or discard the payment draft saved earlier on this device.</p>
              {unresolved.length > 0 ? (
                <p>Blocked until the payments above are resolved.</p>
              ) : !confirming ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    setError('');
                    setConfirming(true);
                  }}
                >
                  <label>
                    Amount paid ₹{' '}
                    <input
                      inputMode="decimal"
                      required
                      value={amount}
                      onInput={(e) => setAmount((e.target as HTMLInputElement).value)}
                    />
                  </label>{' '}
                  <label>
                    Mode{' '}
                    <select
                      value={mode}
                      onChange={(e) =>
                        setMode((e.target as HTMLSelectElement).value as PaymentMode)
                      }
                    >
                      {(['cash', 'upi', 'bank', 'card', 'other'] as const).map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </label>{' '}
                  <label>
                    Reference{' '}
                    <input
                      value={reference}
                      onInput={(e) => setReference((e.target as HTMLInputElement).value)}
                    />
                  </label>{' '}
                  <button type="submit">Review</button>{' '}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await saveDraft();
                        setMessage('Draft saved on this device.');
                      })
                    }
                  >
                    Save draft
                  </button>
                  {draft && (
                    <>
                      {' '}
                      <button
                        type="button"
                        onClick={() =>
                          void run(async () => {
                            await discardFinancialDraft(draft.id);
                            await refreshParty();
                          })
                        }
                      >
                        Discard draft
                      </button>
                    </>
                  )}
                </form>
              ) : (
                <div aria-label="Confirm payment">
                  <p>
                    Record a payment <strong>already made</strong> to{' '}
                    <strong>{party?.partyName}</strong> on {businessDate} by {mode}
                    {reference && ` (ref ${reference})`}.
                  </p>
                  <p>
                    Total {rupees(pl.amountPaise)} · allocated to bills {rupees(allocTotal)} ·
                    remaining advance {rupees(Number(pl.amountPaise) - allocTotal)}
                  </p>
                  <button class="primary" disabled={busy} onClick={() => void submitRecord()}>
                    Confirm and record
                  </button>{' '}
                  <button disabled={busy} onClick={() => setConfirming(false)}>
                    Back
                  </button>
                </div>
              )}
            </section>
          )}

          <section hidden={view !== 'history'}>
            <h2>Payment history</h2>
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Assigned</th>
                  <th>Advance left</th>
                  <th>Mode</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <PaymentRow
                    key={p.id}
                    p={p}
                    bills={bills}
                    canPost={canPost && unresolved.length === 0}
                    isOwner={isOwner}
                    busy={busy}
                    onAllocate={(billId, amt) =>
                      void oneOff('supplier.allocate.v1', {
                        paymentId: p.id,
                        allocations: [{ purchaseBillId: billId, amountPaise: toPaiseText(amt) }],
                      })
                    }
                    onVoid={(reason) =>
                      void oneOff('supplier.void.v1', { paymentId: p.id, reason })
                    }
                    onRelease={(allocationId, reason) =>
                      void oneOff('supplier.release.v1', { allocationId, reason })
                    }
                  />
                ))}
              </tbody>
            </table>
          </section>

          {view === 'ledger' && shopId && partyId && businessDate && (
            <section class="supplier-ledger">
              <h2>Ledger (this shop)</h2>
              <SupplierStatement
                key={`${shopId}:${partyId}`}
                shopId={shopId}
                partyId={partyId}
                supplierName={allParties.find((p) => p.id === partyId)?.name ?? ''}
                businessDate={businessDate}
                phone={allParties.find((p) => p.id === partyId)?.phone ?? null}
              />
            </section>
          )}
          <RejectedCopy shopId={shopId} partyId={partyId} onCopied={() => void refreshParty()} />
        </div>
      )}
    </main>
  );
}

function PaymentRow(props: {
  p: SupplierPayment;
  bills: SupplierBill[];
  canPost: boolean;
  isOwner: boolean;
  busy: boolean;
  onAllocate: (billId: string, rupeesText: string) => void;
  onVoid: (reason: string) => void;
  onRelease: (allocationId: string, reason: string) => void;
}) {
  const { p } = props;
  const [allocs, setAllocs] = useState<Awaited<ReturnType<typeof listSupplierAllocations>> | null>(
    null,
  );
  const left = p.amount_paise - p.allocated_paise;
  const ask = (label: string) => {
    const r = prompt(`${label} — reason (required)`);
    return r && r.trim() ? r.trim() : null;
  };
  return (
    <>
      <tr>
        <td>{p.business_date}</td>
        <td>{rupees(p.amount_paise)}</td>
        <td>{rupees(p.allocated_paise)}</td>
        <td>{rupees(left)}</td>
        <td>
          {p.mode}
          {p.reference && ` · ${p.reference}`}
        </td>
        <td>{p.status}</td>
        <td>
          <button onClick={() => void listSupplierAllocations(p.id).then(setAllocs)}>Bills</button>
          {p.status === 'POSTED' && props.canPost && left > 0 && (
            <>
              {' '}
              <button
                disabled={props.busy}
                onClick={() => {
                  const open = props.bills.filter((b) => b.outstanding_paise > 0);
                  const bill = prompt(
                    `Allocate advance to which bill?\n${open.map((b) => b.bill_no ?? b.purchase_bill_id).join(', ')}`,
                  );
                  const target = open.find(
                    (b) => (b.bill_no ?? b.purchase_bill_id) === bill?.trim(),
                  );
                  const amt = target && prompt('Amount ₹ to allocate');
                  if (target && amt) props.onAllocate(target.purchase_bill_id, amt);
                }}
              >
                Allocate advance
              </button>
            </>
          )}
          {p.status === 'POSTED' && props.isOwner && (
            <>
              {' '}
              <button
                disabled={props.busy}
                onClick={() => {
                  const r = ask('Void this payment record');
                  if (r) props.onVoid(r);
                }}
              >
                Void
              </button>
            </>
          )}
        </td>
      </tr>
      {allocs &&
        allocs.map((a) => (
          <tr key={a.id} class="sub">
            <td colSpan={2}>
              → bill{' '}
              {props.bills.find((b) => b.purchase_bill_id === a.purchase_bill_id)?.bill_no ??
                a.purchase_bill_id.slice(0, 8)}
            </td>
            <td>{rupees(a.amount_paise)}</td>
            <td>{a.effective_date}</td>
            <td />
            <td>{a.status}</td>
            <td>
              {a.status === 'POSTED' && props.isOwner && (
                <button
                  disabled={props.busy}
                  onClick={() => {
                    const r = ask('Release this bill match (cash stays recorded)');
                    if (r) props.onRelease(a.id, r);
                  }}
                >
                  Release
                </button>
              )}
            </td>
          </tr>
        ))}
    </>
  );
}

function RejectedCopy(props: { shopId: string; partyId: string; onCopied: () => void }) {
  const [hint, setHint] = useState('');
  return (
    <details class="recovery-tools">
      <summary>Correct a rejected payment</summary>
      <p class="hint">
        A rejected payment is never re-sent. To fix and resubmit one, enter its request id:{' '}
        <input
          aria-label="Rejected request id"
          value={hint}
          onInput={(e) => setHint((e.target as HTMLInputElement).value)}
        />{' '}
        <button
          onClick={() =>
            void copyRejectedFinancialAttempt(hint.trim())
              .then(props.onCopied)
              .catch((e) => alert(errorText(e)))
          }
        >
          Copy to new draft
        </button>
      </p>
    </details>
  );
}
