import { describe, expect, it } from 'vitest';
import type { AiDraft, AiDraftLine, Item } from '@dsb-pro/adapters';
import { aiDraftToPurchaseDraft } from './aiDraftImport';
import {
  addLineAsCard,
  asksUnit,
  billFromCards,
  cardDrafts,
  cardsFromDraft,
  isBlankCard,
  pickUnit,
  readInUnit,
  summarizeBill,
  withCreatedItem,
  withItem,
  type BillCard,
} from './billCards';
import { readMatches, validRead, type BillRead } from './billRead';
import type { UsualItem } from './usualItems';

const piece = { id: 'p', name: 'Toy 20', unit1: 'Pcs' } as unknown as Item;
const carton = {
  id: 'c',
  name: 'Toy 80',
  unit1: 'Ctn',
  unit2: 'Pcs',
  conv1: 20,
} as unknown as Item;
const draft: AiDraft = {
  id: '11111111-1111-4111-8111-111111111111',
  tenant_id: 't',
  shop_id: 's',
  supplier_id: null,
  proposed_supplier_name: null,
  bill_no: null,
  bill_date: '2026-12-23',
  printed_total_paise: 560000,
  paid_cash_marked: false,
  ai_note: null,
  status: 'in_review',
  version: 2,
  purchase_bill_id: null,
  review_note: null,
  created_at: '',
};
const line = (o: Partial<AiDraftLine>): AiDraftLine => ({
  id: 'l',
  draft_id: draft.id,
  draft_version: 2,
  line_no: 1,
  item_id: null,
  proposed_item_name: null,
  unit_level: 1,
  qty: 20,
  unit_price_paise: 14000,
  printed_line_total_paise: 280000,
  source_text: 'TAARAA toy 20-00',
  confidence: 30,
  flags: ['name_unclear'],
  received_qty: null,
  proposed_item: null,
  ...o,
});
const open = (lines: AiDraftLine[], items: Item[] = [piece, carton]) => {
  const d = aiDraftToPurchaseDraft(draft, lines, items, [], '2026-12-24', 1);
  return { d, cards: cardsFromDraft(d) };
};

describe('a line whose name could not be read', () => {
  it('stays on the bill as not ready: it is never skipped as an empty row', () => {
    const { d, cards } = open([line({}), line({ line_no: 2, source_text: 'TAAY toy 80-00' })]);
    expect(cards.map(isBlankCard)).toEqual([false, false]);
    const bill = billFromCards(cards);
    expect(bill.lines).toEqual([]);
    expect(bill.problems.map((p) => p.message)).toEqual(['Choose the item.', 'Choose the item.']);
    expect(summarizeBill(bill, 2)).toMatchObject({ ready: 0, notReady: 2, blank: 0 });
    expect(d.cart).toEqual([]);
    expect(d.printedTotalPaise).toBe(560000);
    expect(d.expectedTotalPaise).toBeUndefined();
    // Adding another item goes below it, not over it.
    expect(
      addLineAsCard(cards, { item: piece, unitLevel: 1, qty: '1', unitPricePaise: 100 }),
    ).toHaveLength(3);
  });
  it('picks nothing by itself, also when the reader had a guess', () => {
    const { cards } = open([
      line({
        proposed_item: { guess_item_id: 'p' },
        photo_strip: { page: 1, top: 10, bottom: 15 },
      }),
    ]);
    expect(cards[0]).toMatchObject({ item: null, search: '', qty: '', price: '' });
    expect(cards[0]!.read).toEqual({
      text: 'TAARAA toy 20-00',
      qty: '20',
      price: '140',
      totalPaise: 280000,
      guessId: 'p',
      strip: { page: 1, top: 10, bottom: 15 },
    });
  });
  it('one unit: naming the item completes the line', () => {
    const c = withItem(open([line({})]).cards[0]!, piece);
    expect(c).toMatchObject({ qty: '20', price: '140', unitLevel: 1, costMode: 'unit' });
    expect(billFromCards([c]).itemsTotalPaise).toBe(280000);
  });
  it('more units: the figures wait until the unit is named, whatever unit is usual', () => {
    const c = withItem(open([line({})]).cards[0]!, carton, 2);
    expect(c).toMatchObject({ qty: '', price: '' });
    expect(asksUnit(c)).toBe(true);
    expect(billFromCards([c]).problems).toHaveLength(1);
    const asPieces = pickUnit(c, 2);
    expect(asPieces).toMatchObject({ unitLevel: 2, qty: '20', price: '140' });
    // The wrong chip was tapped: the paper's figures follow to the right unit.
    expect(pickUnit(asPieces, 1)).toMatchObject({ unitLevel: 1, qty: '20', price: '140' });
    // Typed over by the owner: those were for the old unit and go, as on any line.
    expect(pickUnit({ ...asPieces, qty: '18' }, 1)).toMatchObject({ qty: '', price: '' });
  });
  it('another item picked instead asks the unit again; figures typed by the owner are kept', () => {
    const c = readInUnit(withItem(open([line({})]).cards[0]!, carton), 1);
    expect(withItem(c, { ...carton, id: 'x' })).toMatchObject({ qty: '', price: '' });
    expect(withItem(c, piece)).toMatchObject({ qty: '20', price: '140', unitLevel: 1 });
    const typed: BillCard = { ...open([line({})]).cards[0]!, qty: '18' };
    expect(withItem(typed, piece)).toMatchObject({ qty: '18', price: '' });
  });
  it('a new item created for it gets the figures the same way', () => {
    const c = open([line({})]).cards[0]!;
    expect(withCreatedItem(c, piece, false)).toMatchObject({ qty: '20', price: '140' });
    expect(asksUnit(withCreatedItem(c, carton, true))).toBe(true);
  });
  it('survives saving and reopening the bill', () => {
    const { cards } = open([line({ photo_strip: { page: 1, top: 10, bottom: 15 } })]);
    const again = cardsFromDraft({ ...open([]).d, cards: cardDrafts(cards) });
    expect(again[0]!.read).toEqual(cards[0]!.read);
    expect(isBlankCard(again[0]!)).toBe(false);
  });
});

describe('other lines the paper does not settle', () => {
  it('a known item with no unit written asks for the unit', () => {
    const { cards, d } = open([line({ item_id: 'c', flags: ['unit_unclear'] })]);
    expect(cards[0]).toMatchObject({ item: carton, qty: '', price: '' });
    expect(asksUnit(cards[0]!)).toBe(true);
    expect(d.cart).toEqual([]);
    expect(d.aiNote).toContain('does not say which unit');
  });
  it('a new item with no units keeps its figures on the line', () => {
    const { cards } = open([line({ proposed_item_name: 'Toy 80', flags: [] })]);
    expect(cards[0]).toMatchObject({ item: null, search: 'Toy 80', qty: '' });
    expect(cards[0]!.read).toMatchObject({ qty: '20', price: '140' });
  });
  it('a quantity nobody could read stays empty beside the amount', () => {
    const { cards } = open([line({ item_id: 'p', flags: ['qty_unclear'], qty: 1 })]);
    expect(cards[0]).toMatchObject({ item: piece, qty: '', price: '2800.00', costMode: 'total' });
    expect(billFromCards(cards).problems).toHaveLength(1);
    expect(billFromCards([{ ...cards[0]!, qty: '20' }]).lines[0]).toMatchObject({
      unitPricePaise: 14000,
    });
    const both = open([line({ flags: ['name_unclear', 'qty_unclear'], qty: 1 })]).cards[0]!;
    expect(withItem(both, piece)).toMatchObject({ qty: '', price: '2800.00', costMode: 'total' });
  });
});

describe('what is offered for an unclear name', () => {
  const read: BillRead = { text: 'x', qty: '20', price: '140', totalPaise: 280000 };
  const row = (o: Partial<UsualItem>): UsualItem =>
    ({
      itemId: 'c',
      unitLevel: 2,
      unitName: 'Pcs',
      conv1: 20,
      conv2: null,
      unitPricePaise: 14000,
      ...o,
    }) as UsualItem;
  it('the guess first, then this supplier’s items at nearly the same rate', () => {
    const near = { ...piece, id: 'n' };
    const list = [piece, carton, near];
    const rows = [
      row({ itemId: 'n', unitLevel: 1, unitName: 'Pcs', conv1: null, unitPricePaise: 14500 }),
      row({}),
    ];
    const got = readMatches({ ...read, guessId: 'p' }, rows, list, new Set());
    expect(got.map((m) => m.item.id)).toEqual(['p', 'c', 'n']);
    expect(got[0]!.row).toBeUndefined();
    expect(readMatches(read, rows, list, new Set(['c'])).map((m) => m.item.id)).toEqual(['n']);
  });
  it('not an item at another rate, an unknown item, or one whose unit changed since', () => {
    expect(readMatches(read, [row({ unitPricePaise: 15000 })], [carton], new Set())).toEqual([]);
    expect(readMatches(read, [row({})], [], new Set())).toEqual([]);
    expect(readMatches(read, [row({ unitName: 'Dozen' })], [carton], new Set())).toEqual([]);
    expect(readMatches({ ...read, price: '' }, [row({})], [carton], new Set())).toEqual([]);
  });
  it('a damaged saved line is refused', () => {
    expect(validRead(undefined)).toBe(true);
    expect(validRead(read)).toBe(true);
    expect(validRead(null)).toBe(false);
    expect(validRead({ ...read, qty: 20 })).toBe(false);
    expect(validRead({ ...read, strip: { page: 1 } })).toBe(false);
  });
});
