import type { AiDraft, AiDraftLine, Item, Party } from '@dsb-pro/adapters';
import type { PurchaseDraft } from './purchaseDraft';
import {
  evaluateCard,
  paperFigures,
  unitNameAt,
  withItem,
  type BillCardDraft,
  type ProposedUnits,
} from './billCards';
import { newItemProblem } from './newItem';
import { partyNamed } from './partyNames';
import { packWords, readFromLine } from './billRead';
import { hasSizes } from './packs';
import { inPacks, unitWord } from './paperPacks';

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
const FLAG_WORDS: Record<string, string> = {
  unit_unclear: 'the bill does not say which unit',
  qty_unclear: 'quantity not clear',
  qty_from_amount: 'quantity worked out from the amount',
  check: 'compare it with the photo',
};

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
  const cards: BillCardDraft[] = lines.map((raw) => {
    const item = raw.item_id ? (items.find((i) => i.id === raw.item_id) ?? null) : null;
    // "10 pkt" of 50 kg: ten packs, not 500 kg.
    const { line: l, holds, saleLevel } = inPacks(raw, item);
    // 0105: a quantity nobody could read is never filled in; the line's amount is.
    const lost = l.flags.includes('qty_unclear');
    const received =
      !lost && l.received_qty != null && l.received_qty < l.qty ? l.received_qty : null;
    const came = received != null ? { billed: qtyText(l.qty) } : {};
    // A rate sent as 0 was not readable, unless the line's amount is 0 too: then it came free.
    const rate =
      l.unit_price_paise === 0 && l.printed_line_total_paise !== 0
        ? ''
        : paiseText(l.unit_price_paise);
    const paper = (more: Parameters<typeof readFromLine>[3] = {}) =>
      readFromLine(l, lost ? '' : qtyText(received ?? l.qty), rate, { ...came, ...more });
    const says = `${lost ? 'quantity not clear' : qtyText(l.qty)} × ₹${rate || '?'}${
      (lost || !rate) && l.printed_line_total_paise
        ? ` = ₹${paiseText(l.printed_line_total_paise)}`
        : ''
    }`;
    const billed = (unit = '') =>
      lost || !rate ? `${says}${unit}` : `billed ${qtyText(l.qty)}${unit} at ₹${rate}`;
    const p = l.proposed_item ?? {};
    const retail = text(p.retail_paise ?? p.retailPaise);
    const ws = text(p.wholesale_paise ?? p.wholesalePaise);
    const prices = `${retail ? `, sale price ₹${retail}` : ''}${ws ? `, wholesale ₹${ws}` : ''}`;
    const short = (name: string) => {
      if (received != null)
        // Without a rate the amount for all of them would stand nowhere: it is not the amount for what came.
        notes.push(
          `${name}: billed ${qtyText(l.qty)}${!rate && l.printed_line_total_paise ? ` for ₹${paiseText(l.printed_line_total_paise)}` : ''}, received ${qtyText(received)}`,
        );
      else if (lost && l.received_qty != null)
        notes.push(`${name}: received ${qtyText(l.received_qty)}`);
    };
    // A unit the item may not have: the figures are shown, and wait for the owner.
    const other = l.unit_level > 1 ? { otherUnit: true } : {};
    // A name nobody could read: the figures are kept beside the paper's own line; nothing is picked.
    if (l.flags.includes('name_unclear')) {
      // "2 dz" on an item sold by the piece must never become 2 pieces at the dozen's rate.
      const pack = l.flags.includes('unit_unclear') || packWords(l.source_text ?? '').length > 0;
      const name = l.proposed_item_name?.trim();
      const read = paper({
        ...(pack || holds ? { otherUnit: true } : other),
        ...(holds ? { pack: holds } : {}),
        ...(name ? { name } : {}),
      });
      short(`Line ${l.line_no}`);
      notes.push(
        `Line ${l.line_no} “${read.text}”: name not clear, ${says}${prices}, pick the item`,
      );
      return { item: null, search: '', unitLevel: 1, qty: '', price: '', costMode: 'unit', read };
    }
    // The name is clear, the unit the quantity is in is not written: asked for, never guessed.
    if (item && l.flags.includes('unit_unclear')) {
      short(item.name);
      notes.push(`${item.name}: ${says}${prices}, the bill does not say which unit`);
      const blank: BillCardDraft = {
        item: null,
        search: '',
        unitLevel: 1,
        qty: '',
        price: '',
        costMode: 'unit',
        // With one unit there is no choice to offer: "2 DOZ" of what is sold by the piece is typed by the owner.
        read: paper(item.unit2 ? other : { otherUnit: true }),
      };
      return withItem(blank, item);
    }
    const name = item?.name ?? l.proposed_item_name ?? l.source_text ?? `line ${l.line_no}`;
    const unitOk =
      item && (l.unit_level === 1 ? item.unit1 : l.unit_level === 2 ? item.unit2 : item.unit3);
    const proposed = !item && !l.item_id ? proposedUnits(l, name) : null;
    // A new item with units, but the bill does not say which one the quantity is in.
    const asks = !!proposed && l.flags.includes('unit_unclear');
    const known = (!!unitOk || !!proposed) && !asks;
    // Prices are per the line's unit: with that unit unknown they are only told, never filled in (a pack's
    // ₹260 would become the bag's price).
    const told = known ? '' : prices;
    short(name);
    // Matched by the AI but missing here (archived, or merged): calling it "new" would invite a duplicate.
    if (!item && l.item_id)
      notes.push(
        `${name}: the matched item is no longer in your list, ${billed(` in unit ${l.unit_level}`)}${told}, pick the right one`,
      );
    else if (asks) notes.push(`${name}: new item, ${says}${told}, check it and save it`);
    else if (proposed)
      notes.push(
        `${name}: new item, ${billed(` ${unitNameAt(proposed, proposed.level)}`)}, check it and save it`,
      );
    else if (!item) notes.push(`${name}: new item, ${billed()}${told}, pick or create it`);
    else if (!unitOk)
      notes.push(`${name}: ${billed(` in unit ${l.unit_level}`)}${told}, enter qty and rate`);
    if (l.flags.length) notes.push(`${name}: ${l.flags.map((f) => FLAG_WORDS[f] ?? f).join(', ')}`);
    const level = (known ? l.unit_level : 1) as 1 | 2 | 3;
    const sized =
      !!holds && !!item && level === 1 && hasSizes(item) && unitWord(item.unit2!) === unitWord(holds.unit); // prettier-ignore
    return {
      item: unitOk ? item : null,
      ...(unitOk ? (sized ? { pack: holds.size } : { packOpen: true as const }) : {}),
      search: name,
      unitLevel: level,
      // A unit the item does not have: nothing is guessed (a pack price must never become a piece price).
      qty: known && !lost ? qtyText(received ?? l.qty) : '',
      price: known ? rate : '',
      costMode: 'unit',
      ...(known && (lost || !rate) ? paperFigures(paper()) : {}),
      ...(known && (retail || ws)
        ? {
            sale: {
              level: saleLevel,
              ...(retail ? { retail } : {}),
              ...(ws ? { wsPrice: ws } : {}),
            },
          }
        : {}),
      ...(proposed ? { proposed } : {}),
      // Its unit is not known: the figures wait on the line for the unit, instead of hiding in the note. A
      // quantity that was worked out, or is missing, is shown beside the handwriting.
      ...(!known
        ? { read: paper(l.item_id ? { otherUnit: true } : asks ? {} : other) }
        : lost || l.flags.includes('qty_from_amount') || l.flags.includes('check')
          ? { read: paper({ state: 'shown' }) }
          : {}),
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
  if (draft.scan_note) notes.push(`You said: ${draft.scan_note}`);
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
    ...(draft.bill_date ? {} : { dateUnread: today }),
    discount: '',
    extra: '',
    // The older form of the lines: finished ones only, or the saved bill could not be opened again.
    cart: cards.flatMap((c) => {
      const r = evaluateCard(c);
      if (r.kind !== 'ok') return [];
      const { item, unitLevel, qty, unitPricePaise } = r.line;
      return [{ item, unitLevel, qty, unitPricePaise }];
    }),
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
