import { describe, expect, it } from 'vitest';
import type { AiDraft, AiDraftLine, Item } from '@dsb-pro/adapters';
import { aiDraftToPurchaseDraft } from './aiDraftImport';
import { evaluateCard, linePieces, withItem } from './billCards';

// Owner, 28 Dec: "10 pkt 50kg each, you typed 500 kg directly". Whoever read the bill, the line counts in its packs.
const bag = {
  id: 'bag', name: 'Chini', unit1: 'Bag', unit2: 'Kg', conv1: 26,
} as unknown as Item; // prettier-ignore
const kg = { id: 'kg', name: 'Dal', unit1: 'Kg' } as unknown as Item;
const ctn = {
  id: 'ctn', name: 'Biscuit', unit1: 'CTN', unit2: 'PC', conv1: 120,
} as unknown as Item; // prettier-ignore
const items = [bag, kg, ctn];
const draft = { id: 'd', supplier_id: null, bill_date: '2026-12-27' } as unknown as AiDraft;
const line = (o: Partial<AiDraftLine>) =>
  ({
    id: 'l', draft_id: 'd', draft_version: 1, line_no: 1, item_id: null, proposed_item_name: null, unit_level: 2, qty: 500,
    unit_price_paise: 5550, printed_line_total_paise: 2775000, source_text: 'CHINI 50KG 10-0 pkt 55.50/Kg', confidence: 90,
    flags: ['qty_from_amount'], received_qty: null, proposed_item: null, ...o,
  }) as AiDraftLine; // prettier-ignore
const NEW = {
  proposed_item_name: 'Chini 50kg',
  proposed_item: { unit1: 'Bag', unit2: 'Kg', conv1: 50 },
};
const open = (o: Partial<AiDraftLine>) =>
  aiDraftToPurchaseDraft(draft, [line(o)], items, [], '2026-12-28', 1).cards![0]!;

describe('kg on the line, packs on the paper', () => {
  it('a new item: 10 bags of 50 kg at ₹2,775, and nothing left to compare', () => {
    const c = open(NEW);
    expect(c).toMatchObject({ qty: '10', price: '2775', costMode: 'unit', unitLevel: 1 });
    expect(c.proposed).toMatchObject({ unit1: 'Bag', unit2: 'Kg', conv1: '50', level: 1 });
    expect(c.read).toBeUndefined();
  });
  it('a new item read as sold by the kg gets the pack as its big unit', () => {
    const c = open({ ...NEW, unit_level: 1, proposed_item: { unit1: 'Kg' } });
    expect(c).toMatchObject({ qty: '10', price: '2775' });
    expect(c.proposed).toMatchObject({ unit1: 'Pkt', unit2: 'Kg', conv1: '50', level: 1 });
  });
  it('an item of the list in bags of 26: this bill has bags of 50, the stock is the same 500 kg', () => {
    const c = open({ item_id: 'bag' });
    expect(c).toMatchObject({ qty: '10', price: '2775', unitLevel: 1, pack: 50 });
    expect(c.packOpen).toBeUndefined();
    const r = evaluateCard(c);
    expect(r.kind === 'ok' && linePieces(r.line)).toBe(500);
  });
  it('its own size is chosen as well: the size bought last never comes over it', () => {
    const c = open({ item_id: 'bag', qty: 260, printed_line_total_paise: 1443000 });
    expect(c).toMatchObject({ qty: '10', price: '1443', pack: 26 });
    expect(c.packOpen).toBeUndefined();
  });
  it('an item sold only by the kg keeps the kg', () => {
    expect(open({ item_id: 'kg', unit_level: 1 })).toMatchObject({ qty: '500', price: '55.5' });
  });
  it('an amount that does not divide evenly stays the amount', () => {
    const c = open({ ...NEW, qty: 150, source_text: 'CHINI 3-0 pkt 55.55/Kg', unit_price_paise: 5555, printed_line_total_paise: 833250 + 1 }); // prettier-ignore
    expect(c).toMatchObject({ qty: '3', costMode: 'total', price: '8332.51' });
  });
  it('a sale price per kg stays one per kg', () => {
    const c = open({ ...NEW, proposed_item: { ...NEW.proposed_item, retail_paise: 6000 } });
    expect(c.sale).toMatchObject({ level: 2, retail: '60' });
  });
  it('fewer came: both counts in packs, and only whole ones', () => {
    expect(open({ ...NEW, received_qty: 450 })).toMatchObject({ qty: '9', price: '2775' });
    expect(open({ ...NEW, received_qty: 455 })).toMatchObject({ qty: '455', unitLevel: 2 });
  });
  it.each([
    ['a loose part', { source_text: 'CHINI 10-5 pkt 55.50/Kg' }],
    ['a weight no pack has', { source_text: 'CHINI 1-0 pkt 55.50/Kg' }],
    ['packs that do not divide the weight', { source_text: 'CHINI 7-0 pkt 55.50/Kg' }],
    [
      'small packets are not the item’s own bags',
      {
        item_id: 'bag',
        qty: 25,
        unit_price_paise: 5550,
        printed_line_total_paise: 138750,
        source_text: 'CHINI 25 pkt 55.50/Kg',
      },
    ],
    ['no packs written', { source_text: 'CHINI 50KG 55.50/Kg' }],
    ['two counts', { source_text: 'CHINI 10 pkt 5 bag 55.50/Kg' }],
    ['the amount is another one', { printed_line_total_paise: 2000000 }],
    ['a quantity that is not clear', { flags: ['qty_unclear'] }],
  ])('stays as read: %s', (_, o) => {
    const c = open({ ...NEW, ...o });
    expect(c.unitLevel).toBe(2);
    expect(['500', '25', '']).toContain(c.qty);
  });
  it('cartons too, when the paper names the item’s own big unit', () => {
    const o = { item_id: 'ctn', qty: 288, unit_price_paise: 450, printed_line_total_paise: 129600 };
    expect(open({ ...o, source_text: 'BISCUIT 2 ctn 288 pcs 4.50' })).toMatchObject({
      qty: '2',
      price: '648',
      unitLevel: 1,
      pack: 144,
    });
    expect(open({ ...o, source_text: 'BISCUIT 24 pkt 288 pcs 4.50' })).toMatchObject({
      qty: '288',
    });
  });
});

describe('the reader says what one pack holds', () => {
  const packs = { unit_level: 1 as const, qty: 10, unit_price_paise: 277500, flags: [] };
  const holds = { holds: 50, holds_unit: 'Kg' };
  it('an item of the list: that size on the line', () => {
    expect(open({ ...packs, item_id: 'bag', proposed_item: holds })).toMatchObject({
      qty: '10',
      price: '2775',
      pack: 50,
    });
  });
  it('a size of another unit is never taken: 50 Kg is not 50 PC', () => {
    const c = open({ ...packs, item_id: 'ctn', proposed_item: holds });
    expect(c.pack).toBeUndefined();
    expect(c.packOpen).toBe(true);
  });
  const unclear = { ...packs, flags: ['name_unclear'], proposed_item: holds };
  it('the item is tapped: 10 bags of 50 kg go on the line, without asking the unit', () => {
    const c = withItem(open(unclear), bag);
    expect(c).toMatchObject({ qty: '10', price: '2775', unitLevel: 1, pack: 50 });
    expect(c.read?.state).toBe('placed');
  });
  it('the item tapped is sold by the kg: 500 kg for the same amount', () => {
    const c = withItem(open(unclear), kg);
    expect(c).toMatchObject({ qty: '500', price: '55.5', costMode: 'unit' });
    const r = evaluateCard(c);
    expect(r.kind === 'ok' && linePieces(r.line)).toBe(500);
  });
  it('another item is tapped by mistake first: the figures are not lost', () => {
    const c = withItem(withItem(open(unclear), kg), bag);
    expect(c).toMatchObject({ qty: '10', price: '2775', unitLevel: 1, pack: 50 });
  });
  it('an item in cartons of pieces is still asked', () => {
    expect(withItem(open(unclear), ctn)).toMatchObject({ qty: '', price: '' });
  });
});
