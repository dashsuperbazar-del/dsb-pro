import { describe, expect, it } from 'vitest';
import type { AiDraft, AiDraftLine, Item, Party } from '@dsb-pro/adapters';
import { aiDraftToPurchaseDraft, paiseText } from './aiDraftImport';

const item = { id: 'i1', name: 'Sugar', unit1: 'KG', unit2: 'BAG', conv1: 50 } as unknown as Item;
const party = { id: 'p1', name: 'Banti' } as unknown as Party;
const draft: AiDraft = {
  id: '11111111-1111-4111-8111-111111111111',
  tenant_id: 't',
  shop_id: 's',
  supplier_id: 'p1',
  proposed_supplier_name: null,
  bill_no: 'B7',
  bill_date: '2026-12-17',
  printed_total_paise: 125050,
  paid_cash_marked: true,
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
  item_id: 'i1',
  proposed_item_name: null,
  unit_level: 2,
  qty: 3,
  unit_price_paise: 200000,
  printed_line_total_paise: null,
  source_text: null,
  confidence: 90,
  flags: [],
  received_qty: null,
  proposed_item: null,
  ...o,
});

describe('aiDraftToPurchaseDraft', () => {
  it('keeps the draft id as posting identity and never chooses cash payment', () => {
    const d = aiDraftToPurchaseDraft(draft, [line({})], [item], [party], '2026-12-18', 1);
    expect(d.clientId).toBe(draft.id);
    expect(d.paymentType).toBe('credit');
    expect(d.notes).toBe('');
    expect(d.aiNote).toContain('paid in cash');
    expect(d.supplier).toBe('p1');
    expect(d.cards?.[0]).toMatchObject({ qty: '3', price: '2000', unitLevel: 2 });
    expect(d.aiNote).toContain('₹1250.5');
  });
  it('enters the received quantity on a short delivery and says so', () => {
    const d = aiDraftToPurchaseDraft(draft, [line({ received_qty: 2 })], [item], [party], 't', 1);
    expect(d.cards?.[0].qty).toBe('2');
    expect(d.aiNote).toContain('billed 3, received 2');
  });
  it('leaves unknown items unpicked with the bill wording; prices of an unknown unit are told', () => {
    const d = aiDraftToPurchaseDraft(
      { ...draft, supplier_id: null, proposed_supplier_name: 'X Traders' },
      [
        line({
          item_id: null,
          proposed_item_name: 'Haldi 250g',
          unit_level: 1,
          proposed_item: { retail_paise: 3000, wholesale_paise: 2800 },
        }),
      ],
      [item],
      [party],
      't',
      1,
    );
    expect(d.supplier).toBe('');
    expect(d.cards?.[0]).toMatchObject({ item: null, search: 'Haldi 250g' });
    expect(d.cards?.[0]!.sale).toBeUndefined();
    expect(d.aiNote).toContain('sale price ₹30, wholesale ₹28');
    expect(d.cart).toHaveLength(0);
    expect(d.aiNote).toContain('X Traders');
  });
  it('owner, 22 Dec: an item already in the list keeps its name in the name box', () => {
    const d = aiDraftToPurchaseDraft(draft, [line({})], [item], [party], 't', 1);
    expect(d.cards?.[0]).toMatchObject({ item: { id: 'i1' }, search: 'Sugar', price: '2000' });
  });
  it('owner, 22 Dec: a new party keeps the name written on the bill', () => {
    const d = aiDraftToPurchaseDraft(
      { ...draft, supplier_id: null, proposed_supplier_name: ' X Traders ' },
      [line({})],
      [item],
      [party],
      't',
      1,
    );
    expect(d.supplier).toBe('');
    expect(d.supplierText).toBe('X Traders');
  });
  it('a party added since with exactly that name is chosen; a near or doubled name is not', () => {
    const named = { ...draft, supplier_id: null, proposed_supplier_name: 'M. B lal Traders' };
    const p = (id: string, name: string) => ({ id, name }) as unknown as Party;
    const pick = (parties: Party[]) =>
      aiDraftToPurchaseDraft(named, [line({})], [item], parties, 't', 1).supplier;
    expect(pick([party, p('p2', 'M.b Lal traders')])).toBe('p2');
    const byName = aiDraftToPurchaseDraft(named, [], [], [p('p2', 'M.b Lal traders')], 't', 1);
    expect(byName.aiNote).toContain('Supplier on bill: M. B lal Traders');
    expect(pick([party, p('p2', 'M B lal Trader')])).toBe('');
    expect(pick([p('p2', 'M.b Lal traders'), p('p3', 'MB Lal Traders')])).toBe('');
  });
  it('a supplier or item missing from the list is said so, never called new', () => {
    const d = aiDraftToPurchaseDraft(
      { ...draft, supplier_id: 'gone' },
      [line({ item_id: 'gone', source_text: 'Chini' })],
      [item],
      [party],
      't',
      1,
    );
    expect(d.supplier).toBe('');
    expect(d.aiNote).toContain('no longer in your supplier list');
    expect(d.aiNote).toContain('Chini: the matched item is no longer in your list');
    expect(d.aiNote).not.toContain('new item');
  });
  it('formats paise', () => {
    expect(paiseText(12345)).toBe('123.45');
    expect(paiseText(null)).toBe('');
  });
});
describe('unit the item lacks', () => {
  it('leaves qty and rate blank instead of guessing', () => {
    const d = aiDraftToPurchaseDraft(draft, [line({ unit_level: 3 })], [item], [party], 't', 1);
    expect(d.cards?.[0]).toMatchObject({ item: null, qty: '', price: '' });
    expect(d.aiNote).toContain('enter qty and rate');
  });
  const newLine = (proposed: Record<string, unknown> | null, o: Partial<AiDraftLine> = {}) =>
    line({
      item_id: null,
      proposed_item_name: 'Sarvottam Atta 5kg',
      unit_level: 2,
      qty: 12,
      unit_price_paise: 23050,
      proposed_item: proposed,
      ...o,
    });
  it('a new item whose units the AI read arrives filled in: units, quantity, rate and sale prices', () => {
    const units = { unit1: 'Bag', unit2: 'Pkt', conv1: 10, retail_paise: 26000 };
    const d = aiDraftToPurchaseDraft(draft, [newLine(units)], [item], [party], 't', 1);
    expect(d.cards?.[0]).toMatchObject({
      item: null,
      search: 'Sarvottam Atta 5kg',
      unitLevel: 2,
      qty: '12',
      price: '230.5',
      sale: { level: 2, retail: '260' },
      proposed: { unit1: 'Bag', unit2: 'Pkt', conv1: '10', level: 2 },
    });
    expect(d.aiNote).toContain('Sarvottam Atta 5kg: new item, billed 12 Pkt at ₹230.5, check it');
  });
  it('units that do not hold together are never used; the billed figures are said in the note', () => {
    for (const bad of [
      null,
      { unit1: 'Bag' }, // the line is in unit 2, which is not described
      { unit1: 'Bag', unit2: 'Pkt' }, // no pack count
      { unit1: 'Bag', unit2: 'Pkt', conv1: 0 },
      { unit1: 5, unit2: 'Pkt', conv1: 10 },
    ]) {
      const c = aiDraftToPurchaseDraft(draft, [newLine(bad)], [item], [party], 't', 1);
      expect(c.cards?.[0]).toMatchObject({ qty: '', price: '', unitLevel: 1 });
      expect(c.cards?.[0]!.proposed).toBeUndefined();
      expect(c.aiNote).toContain('billed 12 at ₹230.5');
    }
  });
  it('a sale price read per an unknown unit is told, never filled in: a pack price is not the bag price', () => {
    const lines = [
      newLine({ unit1: 'Bag', retail_paise: 26000 }),
      newLine({ retail_paise: 26000 }, { item_id: 'gone' }),
    ];
    const d = aiDraftToPurchaseDraft(draft, lines, [item], [party], 't', 1);
    expect(d.cards?.map((c) => c.sale)).toEqual([undefined, undefined]);
    expect(d.aiNote?.match(/sale price ₹260/g)).toHaveLength(2);
  });
  it('a long bill keeps every billed figure, the printed total and the AI note: nothing is cut off', () => {
    const lines = Array.from({ length: 60 }, (_, i) =>
      line({
        id: `l${i}`,
        line_no: i + 1,
        item_id: null,
        proposed_item_name: `A new item with a long printed name number ${i + 1}`,
        unit_price_paise: 9900,
      }),
    );
    const out = aiDraftToPurchaseDraft(
      { ...draft, ai_note: 'Last page was faint' },
      lines,
      [item],
      [party],
      '2026-12-18',
      1,
    );
    expect(out.aiNote).toContain('number 60: new item, billed 3 at ₹99');
    expect(out.aiNote).toContain('Bill total printed: ₹1250.5');
    expect(out.aiNote).toContain('Last page was faint');
  });
  it('a matched item missing from the list is never offered as a new one', () => {
    const l = newLine({ unit1: 'Bag', unit2: 'Pkt', conv1: 10 }, { item_id: 'gone' });
    const d = aiDraftToPurchaseDraft(draft, [l], [item], [party], 't', 1);
    expect(d.cards?.[0]!.proposed).toBeUndefined();
  });
});
