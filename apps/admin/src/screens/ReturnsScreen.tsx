import { errorString } from '../lib/friendlyError';
import { formatQuantity } from '@dsb-pro/core';
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  listRecentReturns,
  type PostedReturn,
  type ReturnDisposition,
  type ReturnSource,
  type ReturnType,
  type ReturnableLine,
} from '@dsb-pro/adapters';
import { ScrollTable } from '../components/ScrollTable';
import { rupees } from '../lib/money';
import { offlineToday, shopToday } from '../lib/businessDay';
import { roundOffLabel } from '../lib/money';
import {
  getOfflineRuntimeIdentity,
  getOfflineReturnSources,
  getOfflineReturnLines,
  listOfflineReturns,
  postReturnResilient,
  refreshOfflineReturnSources,
  recordLocalReturnVoid,
  voidReturnResilient,
  hasPendingReturnVoid,
  waitForOfflineRuntime,
} from '../lib/offlineSync';
import type { OfflineReturnRecord } from '@dsb-pro/sync';
import { PageHead } from '../components/Kit';
import { dayText } from '../lib/dayText';

const money = (paise: number) => rupees(paise);
const dispositions: { value: ReturnDisposition; label: string }[] = [
  { value: 'RETURN_TO_SELLABLE', label: 'Return to sellable stock' },
  { value: 'DAMAGED', label: 'Damaged' },
  { value: 'EXPIRED', label: 'Expired' },
  { value: 'SUPPLIER_RETURN', label: 'Send to supplier' },
];
type DraftLine = { sourceLineId: string; qty: string; disposition: ReturnDisposition };

/** Smallest units in one of the units sold or bought. */
const perUnit = (base: number, qty: number) => Math.round((base / qty) * 1000) / 1000;

export function ReturnsScreen() {
  const [shopId, setShopId] = useState('');
  const [businessDate, setBusinessDate] = useState('');
  const dateTyped = useRef(false);
  const [type, setType] = useState<ReturnType>('SALE');
  const [sources, setSources] = useState<ReturnSource[]>([]);
  const [sourceId, setSourceId] = useState('');
  const [lines, setLines] = useState<ReturnableLine[]>([]);
  const [draft, setDraft] = useState<DraftLine[]>([]);
  const [notes, setNotes] = useState('');
  const [recent, setRecent] = useState<PostedReturn[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [clientId, setClientId] = useState(() => crypto.randomUUID());
  const [localReturns, setLocalReturns] = useState<OfflineReturnRecord[]>([]);
  const [voidPending, setVoidPending] = useState(false);

  async function refreshRecent(shop: string) {
    setLocalReturns(await listOfflineReturns());
    setVoidPending(await hasPendingReturnVoid());
    if (navigator.onLine)
      try {
        const rows = await listRecentReturns(shop);
        setRecent(rows);
        await Promise.all(
          rows.filter((row) => row.status === 'VOID').map((row) => recordLocalReturnVoid(row.id)),
        );
      } catch {
        /* Local queue remains available during a degraded connection. */
      }
  }
  async function refreshSources(nextType: ReturnType) {
    setSources(await getOfflineReturnSources(nextType));
    setSourceId('');
    setLines([]);
    setDraft([]);
  }
  useEffect(() => {
    void (async () => {
      try {
        await waitForOfflineRuntime();
        const shop = getOfflineRuntimeIdentity()!.shopId;
        setShopId(shop);
        void shopToday(shop)
          .catch(() => offlineToday())
          .then((d) => setBusinessDate((typed) => typed || d));
        if (navigator.onLine)
          try {
            await refreshOfflineReturnSources();
          } catch {
            /* Use the last synced source documents. */
          }
        await Promise.all([refreshSources('SALE'), refreshRecent(shop)]);
      } catch (e) {
        setError(errorString(e));
      }
    })();
  }, []);
  useEffect(() => {
    if (!shopId) return;
    const refresh = () => {
      void refreshRecent(shopId);
      void getOfflineReturnSources(type)
        .then(setSources)
        .catch(() => undefined);
    };
    window.addEventListener('dsb-sync-state', refresh);
    return () => window.removeEventListener('dsb-sync-state', refresh);
  }, [shopId, type]);

  async function changeType(next: ReturnType) {
    setType(next);
    setError('');
    setMessage('');
    if (shopId) await refreshSources(next);
  }
  async function loadLines(next: string) {
    const rows = await getOfflineReturnLines(type, next);
    setLines(rows);
    setDraft(
      rows.map((row) => ({
        sourceLineId: row.id,
        qty: '',
        disposition: type === 'SALE' ? 'RETURN_TO_SELLABLE' : 'SUPPLIER_RETURN',
      })),
    );
  }
  async function changeSource(next: string) {
    setSourceId(next);
    setError('');
    setMessage('');
    if (!next) {
      setLines([]);
      setDraft([]);
      return;
    }
    try {
      await loadLines(next);
    } catch (e) {
      setError(errorString(e));
    }
  }
  function patchLine(id: string, change: Partial<DraftLine>) {
    setDraft((rows) => rows.map((row) => (row.sourceLineId === id ? { ...row, ...change } : row)));
  }

  async function submit(ev: Event) {
    ev.preventDefault();
    if (busy || !shopId || !sourceId) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const selected = draft.flatMap((row) => {
        const qty = Number(row.qty);
        return Number.isFinite(qty) && qty > 0
          ? [{ sourceLineId: row.sourceLineId, qty, disposition: row.disposition }]
          : [];
      });
      if (!selected.length) throw new Error('Enter a return quantity for at least one item.');
      for (const row of selected) {
        const source = lines.find((line) => line.id === row.sourceLineId);
        if (!source || row.qty > source.remaining_qty)
          throw new Error(
            `Return quantity exceeds the remaining quantity for ${source?.item_name_snapshot ?? 'an item'}.`,
          );
      }
      // A page left open overnight still shows yesterday: unless the date was typed, ask again.
      const date = dateTyped.current
        ? businessDate
        : await shopToday(shopId, businessDate).catch(() => offlineToday(businessDate));
      setBusinessDate(date);
      const result = await postReturnResilient({
        type,
        sourceId,
        shopId,
        businessDate: date,
        clientId,
        lines: selected,
        notes: notes.trim() || undefined,
      });
      if (result.status === 'REJECTED') {
        setClientId(crypto.randomUUID());
        await Promise.all([loadLines(sourceId), refreshRecent(shopId)]);
        throw new Error(
          `${result.rejectionReason}. Provisional stock effect reversed; review the refreshed quantities.`,
        );
      }
      if (result.status === 'VOID') {
        setClientId(crypto.randomUUID());
        await Promise.all([loadLines(sourceId), refreshRecent(shopId)]);
        throw new Error(
          'This return was voided at the server. Do not pay cash; its provisional stock effect was removed.',
        );
      }
      setClientId(crypto.randomUUID());
      setNotes('');
      setMessage(
        result.status === 'QUEUED'
          ? `Return ${result.provisionalDocNo} recorded provisionally. Refund pending confirmation — do not hand over cash. Stock disposition is provisional; server rejection reverses it.`
          : type === 'SALE'
            ? 'Sale return posted. Cash refund and customer balance were calculated by the server.'
            : 'Purchase return posted. Supplier ledger and stock were updated by the server.',
      );
      await Promise.all([loadLines(sourceId), refreshRecent(shopId)]);
    } catch (e) {
      setError(errorString(e));
    } finally {
      setBusy(false);
    }
  }

  async function undo(row: PostedReturn) {
    if (
      !confirm(
        `Void return ${row.doc_no}? Its money and stock effects will be reversed without deleting history.`,
      )
    )
      return;
    setBusy(true);
    setError('');
    try {
      if (!navigator.onLine)
        throw new Error(
          'Voiding a confirmed return requires reconnecting so its refund can be reversed safely.',
        );
      await voidReturnResilient(row.return_type, row.id);
      setMessage(`Return ${row.doc_no} voided; stock confirmation saved on this till.`);
      await refreshOfflineReturnSources();
      await refreshRecent(shopId);
      if (sourceId) await loadLines(sourceId);
    } catch (e) {
      setError(errorString(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main class="page wide">
      <PageHead title="Returns" />
      <p class="hint">
        Returns are separate immutable documents. The server calculates amounts, refund limits,
        stock movements and ledger entries.
      </p>
      <p class="hint">
        Offline: accept the goods and note the provisional credit; tell the customer cash is
        available after reconnect and server confirmation. Only the latest 100 synced source
        documents of each type are available offline. Pending sales must sync first.
      </p>
      {voidPending && (
        <p class="alert">
          Void confirmation pending — stock is unconfirmed. Billing and new returns are blocked
          until reconnect; do not act on previously displayed stock or refund amounts.
        </p>
      )}
      {error && (
        <p role="alert" class="alert">
          {error}
        </p>
      )}
      {message && (
        <p role="status" class="success">
          {message}
        </p>
      )}
      <section class="card">
        <h2>Post a return</h2>
        <form class="form2" onSubmit={submit}>
          <div class="form2">
            <label class="half">
              Return type
              <select
                disabled={busy}
                value={type}
                onChange={(e) =>
                  void changeType((e.currentTarget as HTMLSelectElement).value as ReturnType)
                }
              >
                <option value="SALE">Customer sale return</option>
                <option value="PURCHASE">Supplier purchase return</option>
              </select>
            </label>
            <label class="half">
              Business date
              <input
                type="date"
                required
                disabled={busy}
                value={businessDate}
                onInput={(e) => {
                  dateTyped.current = true;
                  setBusinessDate((e.currentTarget as HTMLInputElement).value);
                }}
              />
            </label>
            <label>
              Source document
              <select
                required
                disabled={busy}
                value={sourceId}
                onChange={(e) => void changeSource((e.currentTarget as HTMLSelectElement).value)}
              >
                <option value="">Choose…</option>
                {sources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.doc_no} · {dayText(source.business_date)} · {money(source.total_paise)}
                    {source.customer_name
                      ? ` · ${source.customer_name}`
                      : source.party_name
                        ? ` · ${source.party_name}`
                        : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {lines.length > 0 && (
            <ScrollTable>
              <table class="row-cards">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th class="num">Sold/bought</th>
                    <th class="num">Already returned</th>
                    <th>Return qty</th>
                    <th>Disposition</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line) => {
                    const row = draft.find((x) => x.sourceLineId === line.id);
                    return (
                      <tr key={line.id}>
                        <td class="lead">
                          {line.item_name_snapshot}
                          {line.free_text && (
                            <small class="muted"> · not in the item list, cannot be returned</small>
                          )}
                        </td>
                        <td class="num" data-label="Sold/bought">
                          {formatQuantity(line.qty)} {line.unit_name_snapshot}
                          {/* Two lines of one item may be cartons of 120 and of 144. */}
                          {line.base_qty > 0 &&
                            Number(line.base_qty) !== Number(line.qty) &&
                            !/ of [\d.]+$/.test(line.unit_name_snapshot) && (
                              <small class="muted">
                                {' '}
                                × {formatQuantity(String(perUnit(line.base_qty, line.qty)))}
                              </small>
                            )}
                        </td>
                        <td class="num" data-label="Already returned">
                          {formatQuantity(line.returned_qty)}
                        </td>
                        <td class="half" data-label="Return qty">
                          <input
                            aria-label={`Return quantity for ${line.item_name_snapshot}`}
                            type="number"
                            min="0"
                            max={line.remaining_qty}
                            step="0.000001"
                            disabled={line.remaining_qty <= 0 || busy}
                            value={row?.qty ?? ''}
                            onInput={(e) =>
                              patchLine(line.id, {
                                qty: (e.currentTarget as HTMLInputElement).value,
                              })
                            }
                          />
                        </td>
                        <td class="half" data-label="Goods go to">
                          <select
                            aria-label={`Disposition for ${line.item_name_snapshot}`}
                            disabled={line.remaining_qty <= 0 || busy}
                            value={row?.disposition}
                            onChange={(e) =>
                              patchLine(line.id, {
                                disposition: (e.currentTarget as HTMLSelectElement)
                                  .value as ReturnDisposition,
                              })
                            }
                          >
                            {dispositions.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ScrollTable>
          )}
          <label>
            Notes
            <textarea
              value={notes}
              onInput={(e) => setNotes((e.currentTarget as HTMLTextAreaElement).value)}
            />
          </label>
          <button
            class="primary"
            disabled={busy || !sourceId || !lines.some((line) => line.remaining_qty > 0)}
          >
            {busy ? 'Posting…' : 'Post return'}
          </button>
        </form>
      </section>
      <section class="card">
        <h2>This till’s return queue</h2>
        {!localReturns.length ? (
          <p>No locally recorded returns.</p>
        ) : (
          <ul>
            {localReturns.map((row) => (
              <li key={row.clientId}>
                {row.officialDocNo ?? row.provisionalDocNo} ·{' '}
                {row.status === 'VOID'
                  ? 'Voided — refund and stock reversed'
                  : row.status === 'QUEUED'
                    ? 'Refund pending confirmation — no cash payout'
                    : row.status === 'REJECTED'
                      ? `Rejected: ${row.rejectionReason}. Provisional stock reversed.`
                      : row.payload.type === 'SALE'
                        ? `Confirmed: ${money(row.cashRefundPaise!)} cash · ${money(row.balanceCreditPaise!)} balance (server calculated)`
                        : 'Confirmed supplier credit'}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section class="card">
        <h2>Recent returns</h2>
        {!recent.length ? (
          <p>No returns posted.</p>
        ) : (
          <ScrollTable>
            <table class="row-cards">
              <thead>
                <tr>
                  <th>Document</th>
                  <th>Type</th>
                  <th>Date</th>
                  <th>Total</th>
                  <th>Refund / balance</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {recent.map((row) => (
                  <tr key={`${row.return_type}:${row.id}`}>
                    <td class="lead">{row.doc_no}</td>
                    <td>{row.return_type}</td>
                    <td>{dayText(row.business_date)}</td>
                    <td class="amt">
                      {money(row.total_paise)}
                      {/* Already inside the total: the return that completes a rounded bill reverses it. */}
                      {roundOffLabel(row.round_off_paise) && (
                        <>
                          <br />
                          <small class="muted">{roundOffLabel(row.round_off_paise)}</small>
                        </>
                      )}
                    </td>
                    <td>
                      {row.return_type === 'SALE'
                        ? `${money(row.cash_refund_paise ?? 0)} cash · ${money(row.balance_credit_paise ?? 0)} balance`
                        : 'Supplier credit'}
                    </td>
                    <td>{row.status}</td>
                    <td>
                      {row.status === 'POSTED' && (
                        <button
                          type="button"
                          disabled={busy || !navigator.onLine}
                          onClick={() => void undo(row)}
                        >
                          Void
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollTable>
        )}
      </section>
    </main>
  );
}
