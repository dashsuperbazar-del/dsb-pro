import { useEffect, useState } from 'preact/hooks';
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
  getAiDraftPhoto,
} from '@dsb-pro/adapters';
import { aiPhotoToBillDocument } from '../lib/aiDraftPhoto';
import { aiDraftToPurchaseDraft, paiseText } from '../lib/aiDraftImport';
import { savePurchaseDraft, type SavedPurchaseDraft } from '../lib/purchaseDraft';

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
  onOpen: (saved: SavedPurchaseDraft) => void;
}) {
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

  if (!drafts.length && !error) return null;

  async function open(d: AiDraft) {
    // The newest copy holds the owner's latest edits (the screen saves its own copy as they type).
    const mine = props.existing
      .filter((s) => s.draft.clientId === d.id)
      .sort((a, b) => b.draft.savedAt - a.draft.savedAt)[0];
    if (mine) {
      props.onOpen(mine);
      return;
    }
    setBusy(d.id);
    try {
      const version = await startAiDraftReview(d.id);
      const lines = await listAiDraftLines({ id: d.id, version });
      const draft = aiDraftToPurchaseDraft(
        { ...d, version },
        lines,
        props.items,
        props.parties,
        props.today,
        Date.now(),
      );
      // The AI's bill photo comes along as a normal New Bill photo. A photo problem never blocks the draft.
      let photoNote = '';
      try {
        const photo = await getAiDraftPhoto(d.id);
        if (photo) {
          const doc = await aiPhotoToBillDocument(photo, {
            tenantId: d.tenant_id,
            shopId: d.shop_id,
            clientId: d.id,
            scope: props.draftPrefix,
          });
          draft.documents = [doc];
          draft.document = doc;
        }
      } catch (e) {
        photoNote = `The bill photo could not be attached (${(e as Error).message}); add it by hand.`;
      }
      const key = savePurchaseDraft(props.draftPrefix, 'ai-draft', draft);
      if (photoNote) setError(photoNote);
      props.onOpen({ key, draft });
      setTick((t) => t + 1);
    } catch (e) {
      setError(`Could not open the draft: ${(e as Error).message}`);
    } finally {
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
      setError(`Could not reject: ${(e as Error).message}`);
    } finally {
      setBusy('');
    }
  }

  return (
    <details class="card drafts-space" aria-label="AI drafts" open>
      <summary>AI drafts ({drafts.length})</summary>
      <p class="hint">
        Bills read by the AI. Open one in New Bill to check every item and price, then post it.
        Nothing is recorded until you post.
      </p>
      {error && <p role="alert">{error}</p>}
      {drafts.map((d) => (
        <div class="context-actions" key={d.id}>
          <span>
            {d.status === 'in_review' ? 'In review · ' : ''}
            {props.parties.find((p) => p.id === d.supplier_id)?.name ??
              d.proposed_supplier_name ??
              'no supplier'}{' '}
            · {d.bill_no || 'no bill no.'} · {d.bill_date ?? 'no date'}
            {d.printed_total_paise != null ? ` · ₹${paiseText(d.printed_total_paise)}` : ''}
          </span>
          <button
            type="button"
            disabled={props.disabled || !!busy || !props.draftPrefix}
            onClick={() => void open(d)}
          >
            Open in New Bill
          </button>
          <button type="button" disabled={props.disabled || !!busy} onClick={() => void reject(d)}>
            Reject
          </button>
        </div>
      ))}
    </details>
  );
}
