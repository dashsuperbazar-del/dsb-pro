import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  getPurchaseDetail,
  getPurchaseExtras,
  QUICK_BILL_CHARGE,
  type Item,
  type PurchaseExtras,
} from '@dsb-pro/adapters';
import { formatQuantity, type PurchasePaymentType } from '@dsb-pro/core';
import { BackClose } from '../lib/backClose';
import { PAYMENT_LABEL } from '../lib/billExtras';
import { readLocalDocument } from '../lib/billDocumentStore';
import { dayText, whenText } from '../lib/dayText';
import {
  comparedUnit,
  editPaymentType,
  pairAgrees,
  pairLines,
  paymentNotKept,
  type ComparedLine,
  type DuplicateMatch,
} from '../lib/duplicateBill';
import { errorText } from '../lib/friendlyError';
import { rupees } from '../lib/money';
import { listOfflinePurchases } from '../lib/offlineSync';
import { cartonOf } from '../lib/packs';
import { BillDocumentPreview } from './BillDocumentPreview';
import { Sheet } from './Kit';

export type SavedBill = {
  detail: Awaited<ReturnType<typeof getPurchaseDetail>>;
  extras: PurchaseExtras;
};
/** What the user decided: another bill (post it), back to the form, the same bill (drop this entry, or put its items
 * into the saved quick bill). Nothing is posted or removed by the sheet itself. */
export type DuplicateAnswer =
  | { kind: 'different' }
  | { kind: 'back' }
  | { kind: 'remove'; label: string }
  | { kind: 'add'; saved: SavedBill };
/** A photo that may still be on this phone (then with where it is kept there), else on the server. */
type SheetPhoto = { path: string; scope?: string; id?: string };
/** The bill being entered, as shown beside the saved one. */
export type EnteredBill = {
  supplierName: string;
  billNo: string | null;
  businessDate: string;
  totalPaise: number | null;
  lines: ComparedLine[];
  photos: SheetPhoto[];
  /** 'edit': a posted bill is being corrected, so there is no entry to remove or to add. */
  as: 'new' | 'quick' | 'edit';
  paymentType: PurchasePaymentType;
};
type Shown = {
  lines: ComparedLine[];
  enteredAt: string | number;
  photos: SheetPhoto[];
  /** The saved bill holds only a total (quick bill): its items are still to be added. */
  quick: boolean;
  paid: PurchasePaymentType;
  saved: SavedBill | null;
};

const lineText = (l: ComparedLine | null) =>
  l
    ? `${formatQuantity(l.qty)} ${l.unit}${l.pack ? ` of ${l.pack}` : ''} × ${rupees(l.unitPricePaise)}`
    : '—';

/** From the phone when it is there (a bill or an entry that was not sent yet), else from the server. */
function SheetPhotoView({ photo, name }: { photo: SheetPhoto; name: string }) {
  const [own, setOwn] = useState<Blob | null | undefined>(photo.id ? undefined : null);
  useEffect(() => {
    let live = true;
    if (photo.id)
      void readLocalDocument(photo.scope ?? '', photo.id)
        .catch(() => null)
        .then((b) => live && setOwn(b));
    return () => {
      live = false;
    };
  }, []);
  return own === undefined ? null : (
    <BillDocumentPreview {...(own ? { blob: own } : { path: photo.path })} name={name} />
  );
}

/** Owner, 26 Dec: "it should let you open that duplicate bill, so you check on the go if it is the same bill". */
export function DuplicateBillSheet({
  shopId,
  items,
  matches,
  entered,
  canAddItems,
  onAnswer,
}: {
  shopId: string;
  items: Item[];
  matches: DuplicateMatch[];
  entered: EnteredBill;
  canAddItems: boolean;
  onAnswer: (a: DuplicateAnswer) => void;
}) {
  const [at, setAt] = useState(0);
  const [shown, setShown] = useState<Shown | null>(null);
  const [error, setError] = useState('');
  const [tries, setTries] = useState(0);
  const match = matches[at]!;
  const bill = match.bill;
  useEffect(() => {
    let live = true;
    setShown(null);
    setError('');
    void (async () => {
      try {
        // A bill still waiting on this phone is not on the server yet: its own record is shown.
        const queued = (await listOfflinePurchases(shopId).catch(() => [])).find(
          (r) => r.clientId === bill.id,
        );
        if (queued) {
          const sent = (queued.request.lines ?? []) as {
            unitPricePaise?: number;
            unitLevel?: 1 | 2 | 3;
            pack?: number;
          }[];
          if (live)
            setShown({
              lines: queued.lines.map((l, i) => {
                const item = items.find((x) => x.id === l.itemId);
                const s = sent[i];
                return {
                  itemId: l.itemId,
                  name: l.itemName,
                  qty: String(l.qty),
                  ...(item && s?.unitLevel
                    ? comparedUnit(item, s.unitLevel, s.pack)
                    : { unit: l.unitName, pack: null }),
                  unitPricePaise: s?.unitPricePaise ?? 0,
                };
              }),
              enteredAt: queued.createdAt,
              photos: queued.documents.map((d) => ({
                path: d.path,
                scope: queued.documentScope,
                id: d.id,
              })),
              quick: false,
              paid: (queued.request.paymentType as PurchasePaymentType | undefined) ?? 'credit',
              saved: null,
            });
          return;
        }
        const [detail, extras] = await Promise.all([
          getPurchaseDetail(shopId, bill.id),
          getPurchaseExtras(shopId, bill.id),
        ]);
        if (live)
          setShown({
            lines: detail.lines.map((l) => ({
              itemId: l.item_id,
              name: l.item_name_snapshot,
              qty: l.qty,
              unit: l.unit_name_snapshot,
              pack: cartonOf(l.unit_name_snapshot, l.unit_level, l.conv1_snapshot),
              unitPricePaise: l.unit_price_paise,
            })),
            enteredAt: detail.bill.created_at,
            photos: extras.images.map((path) => ({ path })),
            quick:
              !detail.lines.length && extras.charges.some((c) => c.label === QUICK_BILL_CHARGE),
            paid: editPaymentType(extras),
            saved: { detail, extras },
          });
      } catch (e) {
        if (live) setError(errorText(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [shopId, bill.id, tries]);

  const pairs = useMemo(
    () => (shown ? pairLines(entered.lines, shown.lines) : []),
    [shown, entered.lines],
  );
  const label = bill.billNo
    ? `bill no. ${bill.billNo}`
    : `the bill of ${dayText(bill.businessDate)}`;
  const facts: [string, string, string][] = [
    ['Bill no.', entered.billNo || 'not typed', bill.billNo || 'not typed'],
    ['Date', dayText(entered.businessDate), dayText(bill.businessDate)],
    [
      'Total',
      entered.totalPaise === null ? '—' : rupees(entered.totalPaise),
      rupees(bill.totalPaise),
    ],
    [
      'Items',
      entered.as === 'quick' ? 'total only' : String(entered.lines.length),
      !shown ? '…' : shown.quick ? 'total only' : String(shown.lines.length),
    ],
    ['Payment', PAYMENT_LABEL[entered.paymentType], !shown ? '…' : PAYMENT_LABEL[shown.paid]],
    ['Entered', 'now', !shown ? '…' : whenText(new Date(shown.enteredAt).toISOString())],
  ];
  const agree = pairs.filter(pairAgrees).length;
  const toAdd = entered.as === 'new' && canAddItems && !!shown?.saved && shown.quick;
  const count = `${entered.lines.length} item${entered.lines.length === 1 ? '' : 's'}`;
  const unpaid = toAdd ? paymentNotKept(entered.paymentType, shown!.paid) : '';
  return (
    <Sheet open title="Is this the same bill?" onClose={() => onAnswer({ kind: 'back' })}>
      <BackClose onClose={() => onAnswer({ kind: 'back' })} />
      <div class="dup-bill">
        <p>
          {entered.supplierName} already has a saved bill with{' '}
          {match.reason === 'bill_no'
            ? `the same bill number${String(match.bill.totalPaise) === String(entered.totalPaise) ? '' : ', but another total'}`
            : 'the same total, 3 days or less apart'}
          . Compare them before you post.
        </p>
        {matches.length > 1 && (
          <p class="dup-pick">
            <button
              type="button"
              aria-label="Previous saved bill"
              disabled={at === 0}
              onClick={() => setAt(at - 1)}
            >
              ‹
            </button>{' '}
            Saved bill {at + 1} of {matches.length}{' '}
            <button
              type="button"
              aria-label="Next saved bill"
              disabled={at === matches.length - 1}
              onClick={() => setAt(at + 1)}
            >
              ›
            </button>
          </p>
        )}
        <table class="dup-table">
          <thead>
            <tr>
              <td />
              <th scope="col">This bill</th>
              <th scope="col">Saved bill</th>
            </tr>
          </thead>
          <tbody>
            {facts.map(([name, mine, saved]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                <td>{mine}</td>
                <td class={name === 'Entered' || saved === '…' || mine === saved ? '' : 'differs'}>
                  {saved}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {error ? (
          <p role="alert">
            The saved bill could not be opened: {error}{' '}
            <button type="button" onClick={() => setTries((n) => n + 1)}>
              Try again
            </button>
          </p>
        ) : !shown ? (
          <p role="status">Opening the saved bill…</p>
        ) : shown.quick ? (
          <p class="dup-note">
            The saved bill is a quick bill: only its total was entered, its items are still missing.
          </p>
        ) : (
          entered.as !== 'quick' && (
            <p class="dup-note" data-testid="dup-agree">
              {agree === pairs.length
                ? 'Every item is the same.'
                : `${agree} of ${pairs.length} items are the same.`}
            </p>
          )
        )}
        {shown && pairs.length > 0 && (
          <table class="dup-table" aria-label="Items of both bills">
            <tbody>
              {pairs.map((p, i) => (
                <tr key={i}>
                  <th scope="row">{p.name}</th>
                  <td>{lineText(p.mine)}</td>
                  <td class={pairAgrees(p) ? '' : 'differs'}>{lineText(p.saved)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {(entered.photos.length > 0 || (shown && shown.photos.length > 0)) && (
          <div class="dup-photos">
            <div>
              <strong>This bill</strong>
              {entered.photos.length ? (
                entered.photos.map((p) => (
                  <SheetPhotoView key={p.path} photo={p} name="This bill" />
                ))
              ) : (
                <p class="muted">No photo</p>
              )}
            </div>
            <div>
              <strong>Saved bill</strong>
              {shown?.photos.length ? (
                shown.photos.map((p) => <SheetPhotoView key={p.path} photo={p} name="Saved bill" />)
              ) : (
                <p class="muted">No photo</p>
              )}
            </div>
          </div>
        )}
        {unpaid && (
          <p class="dup-note" role="alert">
            {unpaid.trim()}
          </p>
        )}
        <div class="dup-answers">
          {entered.as !== 'edit' &&
            (toAdd ? (
              <button
                type="button"
                class="primary"
                onClick={() => onAnswer({ kind: 'add', saved: shown!.saved! })}
              >
                Same bill: put {count} into it
              </button>
            ) : (
              <button type="button" onClick={() => onAnswer({ kind: 'remove', label })}>
                Same bill: remove this entry
              </button>
            ))}
          <button type="button" onClick={() => onAnswer({ kind: 'different' })}>
            {entered.as === 'edit' ? 'Different bill: save it' : 'Different bill: post it'}
          </button>
          <button type="button" class="link" onClick={() => onAnswer({ kind: 'back' })}>
            Go back and check my entry
          </button>
        </div>
      </div>
    </Sheet>
  );
}
