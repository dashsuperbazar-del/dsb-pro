import { errorString, errorSays } from '../lib/friendlyError';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  getDayBook,
  listRecentExpenses,
  type RecentExpense,
  getDefaultShopId,
  getShopBusinessDate,
  postExpenseOutcome,
  voidExpense,
  type DayBookRow,
} from '@dsb-pro/adapters';
import { parseRupeesToPaise } from '@dsb-pro/core';
import { useAsk, useNewDay } from '../lib/businessDay';
import { rupees } from '../lib/money';
import { HomeRow } from '../components/HomeRow';
import { useUserId } from '../lib/useUserId';
import { clearPendingIntent, loadPendingIntent, savePendingIntent } from '../lib/pendingIntent';
import { PageHead } from '../components/Kit';
import { dayText } from '../lib/dayText';

const rupee = (p: number) => rupees(p);
const CATEGORIES = [
  'Rent',
  'Electricity',
  'Salary',
  'Transport',
  'Tea & snacks',
  'Repairs',
  'Other',
];

export function ExpensesScreen() {
  const userId = useUserId();
  const [recent, setRecent] = useState<RecentExpense[] | null>(null);
  const [shop, setShop] = useState('');
  const [date, setDate] = useState('');
  const [today, setToday] = useState<DayBookRow | null>(null);
  const [day, setDay] = useState('');
  // One request id per expense: a retry after a lost answer reuses it, so it is never posted twice.
  const [clientId, setClientId] = useState<string>(() => crypto.randomUUID());
  const [lastId, setLastId] = useState('');
  // After an unconfirmed attempt the exact request is frozen; Post retries it with the same id.
  const [pending, setPending] = useState<{
    date: string;
    category: string;
    description: string;
    amountPaise: number;
    mode: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  // True while the pending expense is the one typed into this form. A restored entry (from another
  // window or a reload) is not, so finishing it must not wipe what the form holds (Codex P2).
  const formHoldsPending = useRef(false);
  const [msg, setMsg] = useState('');
  // Set when this device's saved entries cannot be read: new entries stay blocked.
  const [storageBlocked, setStorageBlocked] = useState(false);

  const pendingKey = (s: string) => `dsb-pending-expense:${s}`;
  // Only the newest request may set the tile: a slow first load must not overwrite a later refresh.
  const loadSeq = useRef(0);
  async function load(shopId = shop, d = date) {
    if (!shopId || !d) return;
    const seq = ++loadSeq.current;
    const rows = await getDayBook(shopId, d, d);
    if (seq !== loadSeq.current) return;
    setToday(rows[0] ?? null);
    // The list is a convenience: a failed read leaves it out, never blocks the form or the total.
    void listRecentExpenses(shopId, 10).then(
      (r) => seq === loadSeq.current && setRecent(r),
      () => seq === loadSeq.current && setRecent(null),
    );
  }
  const ask = useAsk(setMsg);
  useEffect(() => {
    void (async () => {
      const s = await ask(getDefaultShopId);
      const d = await ask(() => getShopBusinessDate(s));
      setShop(s);
      setDate(d);
      setDay(d);
      // An expense whose outcome was never confirmed survives a reload with its request id.
      const saved = loadPendingIntent<{ req: NonNullable<typeof pending>; clientId: string }>(
        pendingKey(s),
      );
      if (!saved.ok) {
        setStorageBlocked(true);
        setMsg(saved.message);
      } else if (saved.value) {
        setPending(saved.value.req);
        setClientId(saved.value.clientId);
        setMsg('An earlier expense was not confirmed. Press "Retry same expense" to finish it.');
      }
      await load(s, d);
    })().catch((e) =>
      // Added to what is already said: an expense that is not confirmed must stay visible.
      setMsg((m) => (m ? `${m} (Totals could not load: ${errorString(e)})` : errorString(e))),
    );
  }, []);

  useNewDay(shop, day, (now) => {
    setDay(now);
    if (date !== day) return;
    setDate(now);
    setToday(null);
    void load(shop, now).catch((e) => setMsg((m) => m || errorString(e)));
  });

  async function submit(e: Event) {
    e.preventDefault();
    if (!shop || busy || storageBlocked) return;
    const form = e.currentTarget as HTMLFormElement;
    const f = new FormData(form);
    let req = pending;
    const isRetry = pending !== null;
    try {
      req ??= {
        date: String(f.get('date')),
        category: String(f.get('category')),
        description: String(f.get('description') || f.get('category')),
        amountPaise: parseRupeesToPaise(String(f.get('amount'))),
        mode: String(f.get('mode')),
      };
    } catch (err) {
      setMsg(errorString(err));
      return;
    }
    // Durable before dispatch, or not sent at all.
    try {
      savePendingIntent(pendingKey(shop), { req, clientId }, { retry: isRetry });
    } catch (err) {
      setMsg(errorSays(err));
      return;
    }
    setBusy(true);
    setMsg('');
    if (!isRetry) formHoldsPending.current = true;
    setPending(req);
    const outcome = await postExpenseOutcome({
      isRetry,
      shopId: shop,
      businessDate: req.date,
      category: req.category,
      description: req.description,
      amountPaise: req.amountPaise,
      mode: req.mode,
      reference: null,
      clientId,
    });
    if (outcome.kind === 'unknown') {
      setMsg(
        `Not confirmed: ${outcome.message}. The form is locked: press "Retry same expense" — it never posts twice.`,
      );
      setBusy(false);
      return;
    }
    if (outcome.kind === 'rejected') {
      // The database refused it and rolled back: nothing was posted, so the entry can be corrected.
      setPending(null);
      clearPendingIntent(pendingKey(shop), clientId);
      setClientId(crypto.randomUUID());
      setMsg(`Not posted: ${outcome.message}`);
      restoreNext();
      setBusy(false);
      return;
    }
    const id = outcome.value;
    // Confirmed: finish the state transition before anything else can fail.
    setLastId(id);
    setPending(null);
    clearPendingIntent(pendingKey(shop), clientId);
    setClientId(crypto.randomUUID());
    setMsg('Expense posted.');
    if (formHoldsPending.current) form.reset();
    formHoldsPending.current = false;
    restoreNext();
    setBusy(false);
    try {
      await load();
    } catch (err) {
      setMsg(`Expense posted. (Totals could not refresh: ${errorString(err)})`);
    }
  }
  // Another window's unconfirmed expense may still be stored: bring it up next, same id (VF-009).
  function restoreNext() {
    const next = loadPendingIntent<{ req: NonNullable<typeof pending>; clientId: string }>(
      pendingKey(shop),
    );
    if (next.ok && next.value) {
      formHoldsPending.current = false;
      setPending(next.value.req);
      setClientId(next.value.clientId);
      setMsg(
        (m) =>
          `${m} Another expense from this device is not confirmed yet — press "Retry same expense".`,
      );
    }
  }
  async function undo() {
    if (!lastId || busy) return;
    setBusy(true);
    try {
      await voidExpense(lastId);
      setLastId('');
      setMsg('Expense voided; the audit record was preserved.');
      await load();
    } catch (err) {
      setMsg(errorString(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main class="page wide">
      <PageHead title="Expenses" />
      {msg && <p role="status">{msg}</p>}
      <div class="money-first" aria-label="Spent today">
        <span class="money-first-label">Spent today{date ? ` · ${dayText(date)}` : ''}</span>
        <span class="money-first-value" data-testid="expenses-today-total">
          {today ? rupee(today.expenses_paise) : rupee(0)}
        </span>
      </div>
      <section class="card">
        <h2>Post expense</h2>
        <form class="form2" onSubmit={(e) => void submit(e)}>
          <fieldset class="form2" disabled={Boolean(pending)}>
            <label class="half">
              Date
              <input
                name="date"
                type="date"
                required
                value={pending?.date ?? date}
                onInput={(e) => setDate((e.currentTarget as HTMLInputElement).value)}
              />
            </label>
            <label class="half">
              Category
              <input name="category" list="expense-categories" required />
              <datalist id="expense-categories">
                {CATEGORIES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </label>
            <label>
              Description
              <input name="description" placeholder="Optional" />
            </label>
            <label class="half">
              Amount ₹
              <input name="amount" inputMode="decimal" pattern="[0-9]*[.]?[0-9]{0,2}" required />
            </label>
            <label class="half">
              Mode
              <select name="mode">
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="bank">Bank</option>
                <option value="other">Other</option>
              </select>
            </label>
          </fieldset>
          <button class="primary" disabled={busy || !shop || storageBlocked}>
            {busy ? 'Posting…' : pending ? 'Retry same expense' : 'Post expense'}
          </button>
        </form>
        {lastId && (
          <button type="button" disabled={busy} onClick={() => void undo()}>
            Void last posted expense
          </button>
        )}
      </section>
      {today && (
        <HomeRow
          name="expenses-recent"
          title="Recent expenses"
          label="Expenses today"
          userId={userId}
          count={null}
          tone="neutral"
          summary={`${rupee(today.expenses_paise)} on ${dayText(date)}`}
        >
          <h3>{dayText(date)}</h3>
          <p>
            Expenses {rupee(today.expenses_paise)} · Net cash flow{' '}
            <span class={today.net_cashflow_paise < 0 ? 'money-negative' : ''}>
              {rupee(today.net_cashflow_paise)}
            </span>
          </p>
          {recent && recent.length > 0 && (
            <ul class="plain-list" aria-label="Latest expenses">
              {recent.map((e) => (
                <li key={e.id}>
                  {dayText(e.business_date)} · {e.category}
                  {e.description && e.description !== e.category
                    ? ` — ${e.description}`
                    : ''} · <strong>{rupee(e.amount_paise)}</strong>
                </li>
              ))}
            </ul>
          )}
        </HomeRow>
      )}
    </main>
  );
}
