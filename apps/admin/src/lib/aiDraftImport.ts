import type { AiDraft, AiDraftLine, Item, Party } from '@dsb-pro/adapters';
import type { PurchaseDraft } from './purchaseDraft';
import {
  paperFigures,
  unitNameAt,
  withItem,
  type BillCardDraft,
  type ProposedUnits,
} from './billCards';
import { newItemProblem } from './newItem';
import { partyNamed } from './partyNames';
import { readFromLine } from './billRead';

/** Paise → rupees as the New Bill form types them ("125", "12.5"); null/blank stays blank. */
export function paiseText(p: number | null | undefined): string {
  if (p == null || !Number.isFinite(p)) return '';
  const r = (p / 100).toFixed(2);
  return r.replace(/\.00$/, '').replace(/(\.\d)0$/, '$1');
}
function qtyText(n: number): string {
  return String(Number(n.toFixed(6)));
}
/** The new item's units as the AI read them, or null unless they are complete and hold the line's unit. */
function proposedUnits(l: AiDraftLine, name: string): ProposedUnits | null {
  const p = l.proposed_item;
  if (!p || typeof p !== 'object') return null;
  const out: Record<string, string> = {};
  for (const k of ['unit1', 'unit2', 'conv1', 'unit3', 'conv2'] as const) {
    const v = p[k];
    if (v == null || v === '') continue;
    const number = k === 'conv1' || k === 'conv2';
    if (number ? typeof v !== 'number' : typeof v !== 'string') return null;
    out[k] = String(v).trim();
  }
  const units = { ...out, level: l.unit_level } as ProposedUnits;
  if (!units[`unit${l.unit_level}` as 'unit1'] || newItemProblem({ name, ...units })) return null;
  return units;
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
    // 0105: a quantity nobody could read is never filled in; the line's amount is.
    const lost = l.flags.includes('qty_unclear');
    const read = readFromLine(
      l,
      lost ? '' : qtyText(l.received_qty ?? l.qty),
      paiseText(l.unit_price_paise),
    );
    const says = `${lost ? 'quantity not clear' : read.qty} × ₹${read.price || '?'}`;
    // A name nobody could read: the figures are kept beside the paper's own line; nothing is picked.
    if (l.flags.includes('name_unclear')) {
      notes.push(`Line ${l.line_no} “${read.text}”: name not clear, ${says}, pick the item`);
      return { item: null, search: '', unitLevel: 1, qty: '', price: '', costMode: 'unit', read };
    }
    const item = l.item_id ? (items.find((i) => i.id === l.item_id) ?? null) : null;
    // The name is clear, the unit the quantity is in is not written: asked for, never guessed.
    if (item && l.flags.includes('unit_unclear')) {
      notes.push(`${item.name}: ${says}, the bill does not say which unit`);
      const blank: BillCardDraft = {
        item: null,
        search: '',
        unitLevel: 1,
        qty: '',
        price: '',
        costMode: 'unit',
        read,
      };
      return withItem(blank, item);
    }
    const name = item?.name ?? l.proposed_item_name ?? l.source_text ?? `line ${l.line_no}`;
    const unitOk =
      item && (l.unit_level === 1 ? item.unit1 : l.unit_level === 2 ? item.unit2 : item.unit3);
    const proposed = !item && !l.item_id ? proposedUnits(l, name) : null;
    const known = !!unitOk || !!proposed;
    const p = l.proposed_item ?? {};
    const retail = text(p.retail_paise ?? p.retailPaise);
    const ws = text(p.wholesale_paise ?? p.wholesalePaise);
    // Prices are per the line's unit: with that unit unknown they are only told, never filled in (a pack's
    // ₹260 would become the bag's price).
    const told = known
      ? ''
      : `${retail ? `, sale price ₹${retail}` : ''}${ws ? `, wholesale ₹${ws}` : ''}`;
    const received = l.received_qty != null && l.received_qty < l.qty ? l.received_qty : null;
    if (received != null)
      notes.push(`${name}: billed ${qtyText(l.qty)}, received ${qtyText(received)}`);
    // Matched by the AI but missing here (archived, or merged): calling it "new" would invite a duplicate.
    if (!item && l.item_id)
      notes.push(
        `${name}: the matched item is no longer in your list, billed ${qtyText(l.qty)} in unit ${l.unit_level} at ₹${paiseText(l.unit_price_paise)}${told}, pick the right one`,
      );
    else if (proposed)
      notes.push(
        `${name}: new item, billed ${qtyText(l.qty)} ${unitNameAt(proposed, proposed.level)} at ₹${paiseText(l.unit_price_paise)}, check it and save it`,
      );
    else if (!item)
      notes.push(
        `${name}: new item, billed ${qtyText(l.qty)} at ₹${paiseText(l.unit_price_paise)}${told}, pick or create it`,
      );
    else if (!unitOk)
      notes.push(
        `${name}: billed ${qtyText(l.qty)} in unit ${l.unit_level} at ₹${paiseText(l.unit_price_paise)}${told}, enter qty and rate`,
      );
    if (l.flags.length) notes.push(`${name}: ${l.flags.join(', ')}`);
    const level = (known ? l.unit_level : 1) as 1 | 2 | 3;
    return {
      item: unitOk ? item : null,
      search: name,
      unitLevel: level,
      // A unit the item does not have: nothing is guessed (a pack price must never become a piece price).
      qty: known && !lost ? qtyText(received ?? l.qty) : '',
      price: known ? paiseText(l.unit_price_paise) : '',
      costMode: 'unit',
      ...(known && lost ? paperFigures(read) : {}),
      ...(known && (retail || ws)
        ? { sale: { level, ...(retail ? { retail } : {}), ...(ws ? { wsPrice: ws } : {}) } }
        : {}),
      ...(proposed ? { proposed } : {}),
      // Its unit is not known: the figures wait on the line for the unit, instead of hiding in the note.
      ...(known ? {} : { read }),
    };
  });
  // The AI's choice, or a party added since with exactly the name on the bill. A near match is only offered.
  const supplierText = draft.proposed_supplier_name?.trim() ?? '';
  const supplier = draft.supplier_id
    ? parties.some((p) => p.id === draft.supplier_id)
      ? draft.supplier_id
      : ''
    : (partyNamed(supplierText, parties)?.id ?? '');
  if (supplierText) notes.unshift(`Supplier on bill: ${supplierText}`);
  if (!supplier && draft.supplier_id)
    notes.unshift('The supplier chosen for this bill is no longer in your supplier list');
  if (draft.paid_cash_marked) notes.unshift('Bill marked paid in cash');
  if (draft.printed_total_paise != null)
    notes.push(`Bill total printed: ₹${paiseText(draft.printed_total_paise)}`);
  if (draft.ai_note) notes.push(draft.ai_note);
  return {
    version: 2,
    clientId: draft.id,
    savedAt: now,
    supplier,
    ...(supplierText ? { supplierText } : {}),
    ...(draft.printed_total_paise != null ? { printedTotalPaise: draft.printed_total_paise } : {}),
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
    // Never shortened: for some lines the billed figures are written only here.
    aiNote: notes.join('. '),
  };
}
