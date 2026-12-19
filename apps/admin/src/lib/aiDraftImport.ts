import type { AiDraft, AiDraftLine, Item, Party } from '@dsb-pro/adapters';
import type { PurchaseDraft } from './purchaseDraft';
import type { BillCardDraft } from './billCards';

/** Paise → rupees as the New Bill form types them ("125", "12.5"); null/blank stays blank. */
export function paiseText(p: number | null | undefined): string {
  if (p == null || !Number.isFinite(p)) return '';
  const r = (p / 100).toFixed(2);
  return r.replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
}
function qtyText(n: number): string {
  return String(Number(n.toFixed(6)));
}
const text = (v: unknown) => (typeof v === 'number' ? paiseText(v) : '');

/**
 * Turns an AI draft into a normal saved New Bill draft (posting identity = the AI draft id), so the owner
 * reviews it with every New Bill feature and post_purchase_v2's client_id later links the bill back. Nothing
 * is decided here: unknown items stay unpicked with the bill's wording typed in, a short delivery takes the
 * received quantity and says so in the notes, and every AI flag is written into the notes for the owner.
 */
export function aiDraftToPurchaseDraft(
  draft: AiDraft,
  lines: AiDraftLine[],
  items: Item[],
  parties: Party[],
  today: string,
  now: number,
): PurchaseDraft {
  const notes: string[] = [];
  const cards: BillCardDraft[] = lines.map((l) => {
    const item = l.item_id ? (items.find((i) => i.id === l.item_id) ?? null) : null;
    const name = item?.name ?? l.proposed_item_name ?? l.source_text ?? `line ${l.line_no}`;
    const unitOk =
      item && (l.unit_level === 1 ? item.unit1 : l.unit_level === 2 ? item.unit2 : item.unit3);
    const received = l.received_qty != null && l.received_qty < l.qty ? l.received_qty : null;
    if (received != null)
      notes.push(`${name}: billed ${qtyText(l.qty)}, received ${qtyText(received)}`);
    if (!item) notes.push(`${name}: new item, pick or create it`);
    else if (!unitOk)
      notes.push(
        `${name}: billed ${qtyText(l.qty)} in unit ${l.unit_level} at ₹${paiseText(l.unit_price_paise)}, enter qty and rate`,
      );
    if (l.flags.length) notes.push(`${name}: ${l.flags.join(', ')}`);
    const p = l.proposed_item ?? {};
    const retail = unitOk || !item ? text(p.retail_paise ?? p.retailPaise) : '';
    const ws = unitOk || !item ? text(p.wholesale_paise ?? p.wholesalePaise) : '';
    const level = (unitOk ? l.unit_level : 1) as 1 | 2 | 3;
    return {
      item: unitOk ? item : null,
      search: unitOk ? '' : name,
      unitLevel: level,
      // A unit the item does not have: nothing is guessed (a pack price must never become a piece price).
      qty: unitOk ? qtyText(received ?? l.qty) : '',
      price: unitOk ? paiseText(l.unit_price_paise) : '',
      costMode: 'unit',
      ...(retail || ws
        ? { sale: { level, ...(retail ? { retail } : {}), ...(ws ? { wsPrice: ws } : {}) } }
        : {}),
    };
  });
  const supplier =
    draft.supplier_id && parties.some((p) => p.id === draft.supplier_id) ? draft.supplier_id : '';
  if (!supplier && draft.proposed_supplier_name)
    notes.unshift(`Supplier on bill: ${draft.proposed_supplier_name}`);
  if (draft.paid_cash_marked) notes.unshift('Bill marked paid in cash');
  if (draft.printed_total_paise != null)
    notes.push(`Bill total printed: ₹${paiseText(draft.printed_total_paise)}`);
  if (draft.ai_note) notes.push(draft.ai_note);
  return {
    version: 2,
    clientId: draft.id,
    savedAt: now,
    supplier,
    billNo: draft.bill_no ?? '',
    businessDate: draft.bill_date ?? today,
    discount: '',
    extra: '',
    cart: cards.flatMap((c) =>
      c.item && c.price
        ? [
            {
              item: c.item,
              unitLevel: c.unitLevel,
              qty: c.qty,
              unitPricePaise: Math.round(Number(c.price) * 100),
            },
          ]
        : [],
    ),
    search: '',
    lineItem: null,
    unitLevel: 1,
    qty: '',
    price: '',
    editingLine: null,
    cards,
    // Payment type is the owner's choice: a "paid" mark on the paper only becomes a note.
    paymentType: 'credit',
    // Owner, 19 Dec: the AI's notes stay out of the bill's own notes (shown folded while checking).
    notes: '',
    aiNote: notes.join('. ').slice(0, 2000),
  };
}
