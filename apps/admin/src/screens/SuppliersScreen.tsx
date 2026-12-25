import { Sheet, StatGrid, StatTile } from '../components/Kit';
import { LedgerOverview, owedTotal } from '../components/LedgerOverview';
import { OwedList, type OwedRow } from '../components/OwedList';
import { SupplierBillCards } from '../components/SupplierBillCards';
import { BackClose } from '../lib/backClose';
import { dayText } from '../lib/dayText';
import { useNewDay } from '../lib/businessDay';
import { confirmNewPartyName, unpaidDays } from '../lib/partyNames';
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
  listLastSupplierPayments,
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
  listOfflineSupplierPayments,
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
  // Display-only hints for the list: when each supplier was last paid and who has a payment overdue.
  // Read separately and ignored on any failure; they never change a figure or a payment.
  const [lastPaid, setLastPaid] = useState<Awaited<
    ReturnType<typeof listLastSupplierPayments>
  > | null>(null);
  const [overdue, setOverdue] = useState<Map<string, number>>(new Map());
  // Age of the oldest and newest bill still owed per supplier (owner: bills are usually paid in 2–4 months).
  // Old-DSB ledger: '+ Payment' and 'Bulk Pay' open as sheets; ?pay=1 (Home 'Pay supplier') opens the first.
  const [payOpen, setPayOpen] = useState(
    () => new URLSearchParams(window.location.search).get('pay') === '1',
  );
  const [bulkOpen, setBulkOpen] = useState(false);
  const [unpaidAge, setUnpaidAge] = useState(new Map<string, { oldest: number; newest: number }>());
  // Goes up each time the balances were read, so the payments above them are read again too.
  const [rev, setRev] = useState(0);
  // Payments saved on this phone that the server does not have yet: no figure here includes them.
  const [unsent, setUnsent] = useState<{ count: number; paise: bigint } | null>(null);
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
    setRev((n) => n + 1);
    void loadCardHints(shop, d, m.role);
    setSnapshotAt(null);
    putSnapshot<SupplierBaseSnapshot>('suppliers', userId, shop, { summary: s, parties });
  }
  function loadCardHints(shop: string, date: string, r: Role) {
    if (r !== 'owner' && r !== 'manager') return Promise.resolve();
    const hints = [
      Promise.resolve()
        .then(() => listLastSupplierPayments(shop))
        .then(setLastPaid),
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
          const next: typeof unpaidAge = new Map();
          for (const a of r.accounts) {
            const d = unpaidDays(a.details ?? []);
            if (d) next.set(a.accountId, d);
          }
          setUnpaidAge(next);
        }),
    ];
    return Promise.allSettled(hints).then(() => undefined);
  }
  async function createSupplier(v: { name: string; phone: string; gstin: string }) {
    if (!tenantId) throw new Error('Shop data is still loading. Try again in a moment.');
    if (!confirmNewPartyName(v.name, allParties)) return;
    const before = partyRef.current;
    const made = await createParty({
      tenantId,
      name: v.name,
      phone: v.phone || undefined,
      gstin: v.gstin || undefined,
      clientId: crypto.randomUUID(),
    });
    await refreshBase();
    // Another supplier opened while this one was being saved stays open.
    if (partyRef.current === before) await changeParty(made.id);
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
    if (!shopId) return;
    let live = true;
    listOfflineSupplierPayments(shopId)
      .then((all) => {
        const waiting = all.filter((r) => r.status === 'QUEUED');
        if (live)
          setUnsent(
            waiting.length
              ? {
                  count: waiting.length,
                  paise: waiting.reduce((a, r) => a + BigInt(r.amountPaise), 0n),
                }
              : null,
          );
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [shopId, paid, rev]);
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
    // Another supplier may have been opened meanwhile: then the result says whose it is.
    const of =
      a.accountId === partyRef.current
        ? ''
        : `${allParties.find((p) => p.id === a.accountId)?.name ?? 'Another supplier'}: `;
    if (a.state === 'COMMITTED') setMessage(`${of}Recorded and confirmed by the server.`);
    else if (a.state === 'REJECTED')
      setError(`${of}Not recorded: ${a.errorMessage ?? a.errorCode}`);
    else if (a.state === 'UNKNOWN')
      setError(
        `${of}The server answer was lost. Do NOT record this payment again — use “Check status” below.`,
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
  const details = allParties.find((p) => p.id === partyId);
  const partyName = details?.name ?? party?.partyName ?? 'Supplier';
  const net = BigInt(party?.netLedgerBalance ?? 0);
  const openParty = (id: string, next: typeof view) => changeParty(id).then(() => setView(next));
  const paidText = (id: string) => {
    if (!lastPaid) return '';
    const last = lastPaid.last.get(id);
    if (last) return `Last paid: ${dayText(last)}`;
    return lastPaid.since ? `Last paid: before ${dayText(lastPaid.since)}` : 'Last paid: Never';
  };
  const owedRows: OwedRow[] = [
    ...summary.map((s) => {
      const late = overdue.get(s.partyId);
      return {
        id: s.partyId,
        name: s.partyName,
        balance: s.netLedgerBalance,
        age: unpaidAge.get(s.partyId)?.oldest,
        newest: unpaidAge.get(s.partyId)?.newest,
        meta: paidText(s.partyId),
        phone: allParties.find((p) => p.id === s.partyId)?.phone,
        extra: (late !== undefined || s.strandedAllocationsOnVoidBills > 0) && (
          <>
            {late !== undefined && (
              <span class="kit-badge credit" data-testid="supplier-overdue">
                Payment overdue · {late} day{late === 1 ? '' : 's'}
              </span>
            )}
            {s.strandedAllocationsOnVoidBills > 0 && (
              <span class="alert">
                ⚠ {s.strandedAllocationsOnVoidBills} payment(s) on void bills — owner must release
              </span>
            )}
          </>
        ),
      };
    }),
    // Suppliers with no bills or payments yet can still receive an advance.
    ...allParties
      .filter((p) => !summary.some((s) => s.partyId === p.id))
      .map((p) => ({
        id: p.id,
        name: p.name,
        phone: p.phone,
        balance: '0',
        meta: 'No bills yet',
      })),
  ];
  const unresolved = open.filter((a) => a.state !== 'READY' || a.id !== draft?.id);
  const pl = payload();
  const allocTotal = pl.allocations.reduce((s, a) => s + Number(a.amountPaise), 0);
  // The older on-page form stays only to finish a draft it saved before; new payments use the simple form.
  const legacyPay = canPost && (!!draft || confirming);

  // Said on top of what the user is looking at: behind an open popup nobody would read it.
  const notices = (
    <>
      {[error, noList || noParty].map(
        (m) =>
          m && (
            <p role="alert" class="alert">
              {m}
            </p>
          ),
      )}
      {message && <p role="status">{message}</p>}
    </>
  );
  return (
    <main class="supplier-screen">
      <div class="ledger-head">
        <h1>Daily Ledger</h1>
        <button type="button" class="kit-btn small" onClick={() => setBulkOpen(true)}>
          Bulk Pay
        </button>
        <button type="button" class="kit-btn small primary" onClick={() => setPayOpen(true)}>
          + Payment
        </button>
      </div>
      <nav class="party-tabs" aria-label="Party type">
        <a href={appRoute.suppliers} aria-current="page">
          Suppliers
        </a>
        <a href={appRoute.customers}>Customers</a>
      </nav>
      {!partyId && notices}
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

      {unsent && (
        <p class="banner warning" role="status" data-testid="unsent-payments">
          {unsent.count} payment{unsent.count === 1 ? '' : 's'} ({rupees(unsent.paise.toString())})
          saved on this phone and not sent yet. The figures below do not include{' '}
          {unsent.count === 1 ? 'it' : 'them'}: do not enter {unsent.count === 1 ? 'it' : 'them'}{' '}
          again.
        </p>
      )}
      {shopId && businessDate && (
        <LedgerOverview
          shopId={shopId}
          today={businessDate}
          rev={rev}
          side="out"
          full
          owed={owedTotal(summary.map((s) => s.netLedgerBalance))}
          balances={new Map(summary.map((s) => [s.partyId, s.netLedgerBalance]))}
          onOpen={(id) => void openParty(id, 'bills')}
        />
      )}
      {baseLoaded && snapshotAt === null && summary.length === 0 ? (
        <SupplierEmptyState
          canAdd={canPost}
          title={allParties.length ? 'No supplier bills yet' : 'No suppliers yet'}
          onCreate={createSupplier}
        />
      ) : null}
      {owedRows.length > 0 && (
        <OwedList
          title="Outstanding summary"
          label="Search supplier"
          rows={owedRows}
          owing="Nothing is due to any supplier."
          credit="with them"
          action={canPost ? 'Pay Now' : undefined}
          onAction={(id) => void openParty(id, 'payment')}
          onOpen={(id) => void openParty(id, 'bills')}
          currentId={partyId}
        />
      )}
      {baseLoaded && snapshotAt === null && summary.length > 0 && canPost && (
        <SupplierEmptyState canAdd onCreate={createSupplier} />
      )}

      {partyId && (
        <div class="party-sheet" role="dialog" aria-label="Supplier detail">
          <BackClose onClose={() => void changeParty('')} />
          <header class="ps-head">
            <h2>{partyName}</h2>
            <button
              type="button"
              class="ps-close"
              aria-label="Close supplier"
              onClick={() => void changeParty('')}
            >
              ×
            </button>
          </header>
          {notices}
          <StatGrid>
            <StatTile
              label={net < 0n ? 'Credit with supplier' : 'Outstanding'}
              value={party || baseLoaded ? rupees((net < 0n ? -net : net).toString()) : '…'}
              tone={net > 0n ? 'danger' : 'success'}
            />
            <StatTile
              label="Total purchased"
              value={
                loadedParty === partyId ? rupees(bills.reduce((a, b) => a + b.total_paise, 0)) : '…'
              }
            />
          </StatGrid>
          <p class="ps-meta">
            {[
              details?.phone ? `📞 ${details.phone}` : '',
              party && party.grossOpenBills !== party.netLedgerBalance
                ? `Open bills ${rupees(party.grossOpenBills)}`
                : '',
              party && BigInt(party.unallocatedCashAdvances) > 0n
                ? `Advance ${rupees(party.unallocatedCashAdvances)}`
                : '',
              party && BigInt(party.returnCredits) > 0n
                ? `Return credits ${rupees(party.returnCredits)}`
                : '',
              details?.gstin ? `GSTIN ${details.gstin}` : '',
              details?.address ?? '',
            ]
              .filter(Boolean)
              .join(' · ') || 'No extra info'}
          </p>
          <div class="ps-tools">
            {canPost && (
              <a
                class="kit-btn small primary"
                href={appRoute.purchases + '?new=1&supplier=' + encodeURIComponent(partyId)}
              >
                + New bill
              </a>
            )}
            {canPost && snapshotAt === null && details && (
              <>
                <PartyEditor
                  key={details.id}
                  kind="supplier"
                  initial={{
                    name: details.name,
                    phone: details.phone,
                    gstin: details.gstin,
                    address: details.address ?? null,
                  }}
                  onSave={async (v) => {
                    const saved = await updateParty({
                      id: details.id,
                      ...v,
                      existing: {
                        phone: details.phone,
                        gstin: details.gstin,
                        address: details.address,
                      },
                    });
                    await refreshBase();
                    setMessage(`Details of ${saved.name} saved.`);
                  }}
                  onArchive={async () => {
                    await archiveParty(details.id);
                    await changeParty('');
                    await refreshBase();
                    setMessage(`${details.name} archived.`);
                  }}
                />
                <PartyMergePanel
                  shopId={shopId}
                  party={{ id: details.id, name: details.name }}
                  others={allParties
                    .filter((p) => p.id !== details.id)
                    .map((p) => ({ id: p.id, name: p.name }))}
                  blockedReason={
                    open.length > 0 || draft
                      ? `A payment to ${details.name} is waiting or saved as a draft. Send or discard it first.`
                      : null
                  }
                  onMerged={async (targetId, targetName) => {
                    await changeParty(targetId);
                    await refreshBase();
                    setMessage(`${details.name} merged into ${targetName}. Nothing was deleted.`);
                    setMergedInto({ id: targetId, name: targetName });
                  }}
                />
              </>
            )}
            {shopId && mergedInto && mergedInto.id === partyId && (
              <DuplicateBillsCheck
                shopId={shopId}
                partyId={mergedInto.id}
                partyName={mergedInto.name}
              />
            )}
          </div>
          {canPost && shopId && partyId && (
            <SupplierSchedulePanel shopId={shopId} partyId={partyId} partyName={partyName} />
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

          <section hidden={view !== 'bills'}>
            <h2>Purchase ledger</h2>
            {loadedParty === partyId ? (
              <SupplierBillCards key={partyId} shopId={shopId} bills={bills} payments={payments} />
            ) : (
              <p class="muted">Loading bills…</p>
            )}
          </section>
          {/* Only to finish a payment draft saved by the older form. */}
          {legacyPay && view === 'payment' && (
            <section class="mobile-records">
              <h2>Open bills</h2>
              <button
                type="button"
                disabled={busy || confirming || !amount || unresolved.length > 0}
                onClick={autoAllocate}
              >
                Auto · oldest first
              </button>
              <table>
                <thead>
                  <tr>
                    <th>Bill</th>
                    <th>Date</th>
                    <th>Total</th>
                    <th>Returned</th>
                    <th>Paid</th>
                    <th>Outstanding</th>
                    <th>Allocate ₹</th>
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
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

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
                    Record a payment <strong>already made</strong> to <strong>{partyName}</strong>{' '}
                    on {businessDate} by {mode}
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
            {loadedParty === partyId && payments.length === 0 && (
              <p class="muted">No payments yet.</p>
            )}
            <ul class="pay-cards">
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
                  onVoid={(reason) => void oneOff('supplier.void.v1', { paymentId: p.id, reason })}
                  onRelease={(allocationId, reason) =>
                    void oneOff('supplier.release.v1', { allocationId, reason })
                  }
                />
              ))}
            </ul>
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
  const billName = (id: string) =>
    props.bills.find((b) => b.purchase_bill_id === id)?.bill_no ?? id.slice(0, 8);
  return (
    <li data-testid="supplier-payment">
      <div class="pay-card-head">
        <span>
          <strong class="num">{rupees(p.amount_paise)}</strong>{' '}
          {p.status === 'VOID' && <span class="kit-badge void">Void</span>}
          <small>
            {p.mode.toUpperCase()}
            {p.reference && ` · ${p.reference}`}
          </small>
        </span>
        <span class="ledger-side">
          {dayText(p.business_date)}
          {p.status === 'POSTED' && (
            <small>{left > 0 ? `Advance left ${rupees(left)}` : 'Fully assigned'}</small>
          )}
        </span>
      </div>
      <div class="pay-card-actions">
        <button
          type="button"
          class="kit-btn small"
          aria-expanded={!!allocs}
          onClick={() =>
            allocs ? setAllocs(null) : void listSupplierAllocations(p.id).then(setAllocs)
          }
        >
          Bills
        </button>
        {p.status === 'POSTED' && props.canPost && left > 0 && (
          <button
            type="button"
            class="kit-btn small"
            disabled={props.busy}
            onClick={() => {
              const open = props.bills.filter((b) => b.outstanding_paise > 0);
              const bill = prompt(
                `Allocate advance to which bill?\n${open.map((b) => b.bill_no ?? b.purchase_bill_id).join(', ')}`,
              );
              const target = open.find((b) => (b.bill_no ?? b.purchase_bill_id) === bill?.trim());
              const amt = target && prompt('Amount ₹ to allocate');
              if (target && amt) props.onAllocate(target.purchase_bill_id, amt);
            }}
          >
            Allocate advance
          </button>
        )}
        {p.status === 'POSTED' && props.isOwner && (
          <button
            type="button"
            class="kit-btn small"
            disabled={props.busy}
            onClick={() => {
              const r = ask('Void this payment record');
              if (r) props.onVoid(r);
            }}
          >
            Void
          </button>
        )}
      </div>
      {allocs && (
        <div class="led-bill-block">
          {allocs.length === 0 && (
            <p class="muted">
              {left > 0 ? 'Not matched to any bill.' : 'Paid an opening balance, not a bill.'}
            </p>
          )}
          <ul>
            {allocs.map((a) => (
              <li key={a.id}>
                <span>
                  Bill {billName(a.purchase_bill_id)}{' '}
                  <span class="muted">
                    {dayText(a.effective_date)}
                    {a.status !== 'POSTED' && ' · released'}
                  </span>
                </span>
                <span>
                  <span class="num">{rupees(a.amount_paise)}</span>{' '}
                  {a.status === 'POSTED' && props.isOwner && (
                    <button
                      type="button"
                      class="kit-btn small"
                      disabled={props.busy}
                      onClick={() => {
                        const r = ask('Release this bill match (cash stays recorded)');
                        if (r) props.onRelease(a.id, r);
                      }}
                    >
                      Release
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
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
