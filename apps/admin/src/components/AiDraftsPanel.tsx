import { errorSays } from '../lib/friendlyError';
import { useEffect, useRef, useState } from 'preact/hooks';
import { toRupeeString } from '@dsb-pro/core';
import {
  findBillForDraft,
  linkAiDraft,
  listAiDraftLines,
  listAiDrafts,
  rejectAiDraft,
  startAiDraftReview,
  type AiDraft,
  type Item,
  type Party,
  getAiDraftPhotos,
  keptAiDraftPhotos,
  leaveBillToClaude,
} from '@dsb-pro/adapters';
import { aiPhotoToBillDocument, keepBillPhoto, MISSING_PHOTOS } from '../lib/aiDraftPhoto';
import { getOfflineRuntimeIdentity } from '../lib/offlineSync';
import { giveToClaude, readUnsent } from '../lib/ownReader';
import { aiDraftToPurchaseDraft } from '../lib/aiDraftImport';
import { confirmDiscard } from '../lib/dirtyGuard';
import { BillScanBox } from './BillScanBox';
import { partyNamed } from '../lib/partyNames';
import { savePurchaseDraft, type SavedPurchaseDraft } from '../lib/purchaseDraft';

type Lists = { items: Item[]; parties: Party[] };

/**
 * AI Entries inbox (0097). "Open in New Bill" turns the AI draft into a normal saved draft whose posting
 * identity is the AI draft id, so the owner edits it with every New Bill feature and post_purchase_v2 can
 * post it only once. A draft whose bill has reached the server (online, or later from the offline queue)
 * is linked here and leaves the list. Nothing in this panel posts money or stock.
 */
export function AiDraftsPanel(props: {
  shopId: string;
  items: Item[];
  parties: Party[];
  today: string;
  draftPrefix: string;
  isOwner: boolean;
  /** Drafts already saved on this device: an opened AI draft resumes from here, keeping the owner's edits. */
  existing: SavedPurchaseDraft[];
  disabled: boolean;
  /** The suppliers, the most used first: who a photographed bill is from. */
  suppliers: Party[];
  /** Re-reads items and suppliers: a party or item added after this page loaded is otherwise unknown here. */
  onReload: () => Promise<Lists>;
  onOpen: (saved: SavedPurchaseDraft, lists: Lists) => void;
  /** An opened draft was saved, but this list was left before it could be shown: it waits in saved drafts. */
  onSaved: () => void;
}) {
  const latest = useRef(props);
  latest.current = props;
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  // Loading takes a moment: never swap the form under someone who has gone on to type another bill.
  function show(saved: SavedPurchaseDraft, lists: Lists) {
    if (mounted.current) latest.current.onOpen(saved, lists);
    else latest.current.onSaved();
  }
  const [drafts, setDrafts] = useState<AiDraft[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const list = await listAiDrafts(props.shopId, ['ai_draft', 'in_review', 'rejected']);
        // Link any draft already recorded as a bill (owner only; the server re-checks everything).
        const open: AiDraft[] = [];
        for (const d of list) {
          if (d.status !== 'ai_draft' && props.isOwner) {
            try {
              const bill = await findBillForDraft(d.id);
              if (bill) {
                await linkAiDraft(d.id, d.version, bill);
                continue;
              }
            } catch {
              // Linking is retried on the next load; the draft stays listed meanwhile.
            }
          }
          if (d.status !== 'rejected') open.push(d);
        }
        if (live) {
          setDrafts(open);
          setError('');
          const known = latest.current.parties;
          if (open.some((d) => d.supplier_id && !known.some((p) => p.id === d.supplier_id)))
            await latest.current.onReload().catch(() => undefined);
        }
      } catch {
        // Offline or not reachable: the inbox simply stays hidden until the next load.
        if (live) {
          setDrafts([]);
          if (typeof navigator === 'undefined' || navigator.onLine !== false)
            setError('AI drafts could not be loaded. Reopen this page to try again.');
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [props.shopId, props.isOwner, tick]);

  // The lists to open a draft with: read again only when the draft names something they do not hold.
  async function listsFor(supplierId: string | null, itemIds: (string | null)[]): Promise<Lists> {
    const { items, parties } = latest.current;
    const complete =
      (!supplierId || parties.some((p) => p.id === supplierId)) &&
      itemIds.every((id) => !id || items.some((i) => i.id === id));
    if (complete) return { items, parties };
    return latest.current.onReload().catch(() => ({ items, parties }));
  }

  async function open(d: AiDraft) {
    // Bill photos in the scan box above that are not sent yet would be lost.
    if (!confirmDiscard()) return;
    // The newest copy holds the owner's latest edits (the screen saves its own copy as they type).
    const mine = props.existing
      .filter((s) => s.draft.clientId === d.id)
      .sort((a, b) => b.draft.savedAt - a.draft.savedAt)[0];
    setBusy(d.id);
    try {
      if (mine) {
        const lists = await listsFor(mine.draft.supplier || null, [
          ...(mine.draft.cards ?? []).map((c) => c.item?.id ?? null),
          ...mine.draft.cart.map((l) => l.item.id),
        ]);
        // Copies opened before 22 Dec did not keep the name written on the bill.
        const name = d.proposed_supplier_name?.trim();
        if (name && !mine.draft.supplierText) {
          const draft = { ...mine.draft, supplierText: name };
          show({ key: savePurchaseDraft(props.draftPrefix, 'ai-draft', draft), draft }, lists);
        } else show(mine, lists);
        return;
      }
      const version = await startAiDraftReview(d.id);
      const lines = await listAiDraftLines({ id: d.id, version });
      const lists = await listsFor(
        d.supplier_id,
        lines.map((l) => l.item_id),
      );
      const draft = aiDraftToPurchaseDraft(
        { ...d, version },
        lines,
        lists.items,
        lists.parties,
        props.today,
        Date.now(),
      );
      // The bill's photos come along as normal New Bill photos. A photo problem never blocks opening the draft.
      const kept: string[] = [];
      let missing = '';
      try {
        for (const [i, photo] of (await getAiDraftPhotos(d.id)).entries())
          try {
            const doc = await aiPhotoToBillDocument(photo, {
              tenantId: d.tenant_id,
              shopId: d.shop_id,
              clientId: d.id,
              scope: props.draftPrefix,
            });
            draft.documents = [...(draft.documents ?? []), doc];
            draft.document ??= doc;
            for (const c of draft.cards ?? [])
              if (c.read?.strip?.page === i + 1) c.read.strip.doc = doc.id;
            kept.push(photo.id);
          } catch (e) {
            missing = errorSays(e);
          }
      } catch (e) {
        missing = errorSays(e);
      }
      // Shown in New Bill, where it stops the posting until the photo is added: this list is gone by then.
      if (missing)
        draft.documentIssue = `${MISSING_PHOTOS} could be attached (${missing.replace(/\s+/g, ' ')}); ${kept.length} came along. Check the paper bill and add the rest by hand.`;
      const key = savePurchaseDraft(props.draftPrefix, 'ai-draft', draft);
      // Unanswered, the server simply keeps its copies.
      if (kept.length) void keptAiDraftPhotos(d.id, kept).catch(() => undefined);
      show({ key, draft }, lists);
      setTick((t) => t + 1);
    } catch (e) {
      setError(`Could not open the draft: ${errorSays(e)}`);
    } finally {
      setBusy('');
    }
  }

  /** No signal: the bill is read on this phone and becomes a saved draft here, with its photos. */
  async function openUnsent(
    photos: Blob[],
    said: Parameters<typeof readUnsent>[1],
    say: (says: string) => void,
  ): Promise<() => void> {
    const { shopId, today, items, parties, draftPrefix } = latest.current;
    const tenantId = getOfflineRuntimeIdentity()?.tenantId;
    if (!tenantId || !draftPrefix) throw new Error('The app is still starting, try again');
    const got = await readUnsent({ shopId, today, items, parties, tenantId }, said, photos, say);
    if (!got) throw new Error('No item lines were found on it');
    const draft = aiDraftToPurchaseDraft(got.draft, got.lines, items, parties, today, Date.now());
    for (const [i, photo] of photos.entries()) {
      const doc = await keepBillPhoto(photo, `bill-photo-${i + 1}.webp`, {
        tenantId,
        shopId,
        clientId: got.draft.id,
        scope: draftPrefix,
      });
      draft.documents = [...(draft.documents ?? []), doc];
      draft.document ??= doc;
      for (const c of draft.cards ?? [])
        if (c.read?.strip?.page === i + 1) c.read.strip.doc = doc.id;
    }
    const saved = { key: savePurchaseDraft(draftPrefix, 'ai-draft', draft), draft };
    return () => show(saved, { items, parties });
  }

  async function toClaude(d: AiDraft) {
    if (!confirm('Drop what the app read, and let Claude read this photo?')) return;
    setBusy(d.id);
    setError('');
    try {
      await leaveBillToClaude(d.id);
      giveToClaude(props.shopId, d.id);
    } catch (e) {
      setError(`Not changed: ${errorSays(e)}`);
    } finally {
      setTick((t) => t + 1);
      setBusy('');
    }
  }

  async function reject(d: AiDraft) {
    const note = prompt('Why reject this AI draft? (kept with the draft)');
    if (!note?.trim()) return;
    setBusy(d.id);
    try {
      await rejectAiDraft(d.id, note.trim());
      setTick((t) => t + 1);
    } catch (e) {
      setError(`Could not reject: ${errorSays(e)}`);
    } finally {
      setBusy('');
    }
  }

  const scan = (
    <BillScanBox
      shopId={props.shopId}
      disabled={props.disabled}
      suppliers={props.suppliers}
      reader={props}
      onUnsent={openUnsent}
      again={tick}
      onRead={() => setTick((t) => t + 1)}
    />
  );
  if (!drafts.length && !error) return scan;
  return (
    <>
      {scan}
      <details class="card drafts-space" aria-label="AI drafts" open>
        <summary>AI drafts ({drafts.length})</summary>
        <p class="hint">
          Bills read by the app or by Claude. Open one in New Bill to check every item and price,
          then post it. Nothing is recorded until you post.
        </p>
        {error && <p role="alert">{error}</p>}
        {drafts.map((d) => (
          <div class="context-actions" key={d.id}>
            <span>
              {d.status === 'in_review' ? 'In review · ' : ''}
              {props.parties.find((p) => p.id === d.supplier_id)?.name ??
                (d.proposed_supplier_name
                  ? `${d.proposed_supplier_name}${partyNamed(d.proposed_supplier_name, props.parties) ? '' : ' (not in your list yet)'}`
                  : d.supplier_id
                    ? 'supplier not in your list'
                    : 'no supplier')}{' '}
              · {d.bill_no || 'no bill no.'} · {d.bill_date ?? 'no date'}
              {d.printed_total_paise != null ? ` · ${toRupeeString(d.printed_total_paise)}` : ''}
              {d.read_by === 'phone' && <small class="muted"> · read by the app</small>}
            </span>
            <button
              type="button"
              disabled={props.disabled || !!busy || !props.draftPrefix}
              onClick={() => void open(d)}
            >
              Open in New Bill
            </button>
            {d.read_by === 'phone' && d.status === 'ai_draft' && (
              <button
                type="button"
                disabled={props.disabled || !!busy}
                onClick={() => void toClaude(d)}
              >
                Let Claude read it
              </button>
            )}
            <button
              type="button"
              disabled={props.disabled || !!busy}
              onClick={() => void reject(d)}
            >
              Reject
            </button>
          </div>
        ))}
      </details>
    </>
  );
}
