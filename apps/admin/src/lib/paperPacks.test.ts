import { describe, expect, it } from 'vitest';
import type { AiDraft, AiDraftLine, Item } from '@dsb-pro/adapters';
import { aiDraftToPurchaseDraft } from './aiDraftImport';
import { evaluateCard, linePieces, pickUnit, withCreatedItem, withItem } from './billCards';
import { readMatches } from './billRead';
import type { UsualItem } from './usualItems';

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

// The fresh review of 28 Dec.
describe('what a second look found', () => {
  const stock = (c: ReturnType<typeof open>) => {
    const r = evaluateCard(c);
    return r.kind === 'ok' ? linePieces(r.line) : null;
  };
  const text = '?? 10-0 pkt 55.50/Kg 27,750';
  const asPacks = { unit_level: 1 as const, qty: 10, unit_price_paise: 277500, source_text: text };
  it('an unclear line already counted in packs: each holds what the rate says, not 1 kg', () => {
    const c = open({ ...asPacks, flags: ['name_unclear'] });
    expect(stock(withItem(c, bag))).toBe(500);
    expect(stock(withItem(c, kg))).toBe(500);
  });
  it('an unclear line in kg: the same', () => {
    const c = open({ unit_level: 1, source_text: text, flags: ['name_unclear'] });
    expect(withItem(c, bag)).toMatchObject({ qty: '10', price: '2775', pack: 50 });
  });
  it('the size a new item came with stands: loose goods beside the packs are no bigger pack', () => {
    expect(open({ ...NEW, qty: 110, unit_price_paise: 5550, printed_line_total_paise: 610500, source_text: 'Chana 2 bag 10 kg 55.50' })).toMatchObject({ qty: '110', unitLevel: 2, proposed: { conv1: '50' } }); // prettier-ignore
  });
  it('Kg is tapped on a line placed in packs: 500 kg, not 10', () => {
    const c = withItem(open({ ...asPacks, flags: ['name_unclear'] }), bag);
    const k = pickUnit(c, 2);
    expect(k).toMatchObject({ qty: '500', price: '55.5', unitLevel: 2 });
    expect(pickUnit(k, 1)).toMatchObject({ qty: '10', price: '2775', pack: 50 });
  });
  it('the owner makes the item with packs of 25 kg: their size stands', () => {
    const c = open({ ...asPacks, flags: ['name_unclear'] });
    const made = {
      id: 'n',
      name: 'Chini',
      unit1: 'Pkt',
      unit2: 'Kg',
      conv1: 25,
    } as unknown as Item;
    expect(stock(withCreatedItem(c, made, false))).toBe(250);
    expect(stock(withCreatedItem(c, { ...made, conv1: 50 }, false))).toBe(500);
  });
  it('a size that the figures on the paper disprove is not taken', () => {
    const o = { ...asPacks, item_id: 'bag', flags: [] };
    const wrong = open({ ...o, proposed_item: { holds: 5, holds_unit: 'Kg' } });
    expect(wrong.pack).toBe(50);
    expect(wrong.read?.state).toBe('shown');
    // Left out, the paper still says it.
    expect(open(o)).toMatchObject({ qty: '10', pack: 50 });
    // Nothing on the paper to test it with: another size than the item's own is compared with the photo.
    const bare = open({
      ...o,
      source_text: 'CHINI 10 pkt',
      proposed_item: { holds: 50, holds_unit: 'Kg' },
    });
    expect(bare.pack).toBe(50);
    expect(bare.read?.state).toBe('shown');
  });
  it('the money never changes: an amount that is not quantity × rate leaves the line as read', () => {
    const c = open({ ...NEW, qty: 1000, unit_price_paise: 5580, printed_line_total_paise: 5590000, source_text: 'CHINI 20-0 pkt 55.80/Kg' }); // prettier-ignore
    expect(c).toMatchObject({ qty: '1000', price: '55.8' });
  });
  it('an item never gets the same unit twice', () => {
    const c = open({
      ...NEW,
      unit_level: 1,
      proposed_item: { unit1: 'Kg', unit2: 'Pkt', conv1: 4 },
    });
    const p = c.proposed!;
    expect(new Set([p.unit1, p.unit2, p.unit3].filter(Boolean)).size).toBe(p.unit3 ? 3 : 2);
  });
  it('items bought by the kg before are still offered by their rate', () => {
    const c = open({ ...asPacks, flags: ['name_unclear'] });
    const row = { itemId: 'bag', name: 'Chini', unitLevel: 2, unitName: 'Kg', conv1: 26, conv2: null, unitPricePaise: 5540 } as UsualItem; // prettier-ignore
    expect(readMatches(c.read!, [row], items, new Set()).map((m) => m.item.id)).toEqual(['bag']);
  });
});

it('goods that were weighed: an item of the list gets the kg, marked, never its own pack size', () => {
  // 1,999 kg in 40 packs at 30.00
  const o = {
    unit_level: 1 as const,
    qty: 40,
    unit_price_paise: 149925,
    printed_line_total_paise: 5997000,
    source_text: 'CHINI 40-0 pkt 30.00/Kg 59,970.00',
    item_id: 'bag',
    flags: [],
  };
  const c = open(o);
  expect(c).toMatchObject({ qty: '1999', price: '30', unitLevel: 2 });
  expect(c.read?.state).toBe('shown');
  // Fewer came: which of them is not known, so it is only marked.
  expect(open({ ...o, received_qty: 38 }).read?.state).toBe('shown');
});
/** The same line in every form a reader has sent it: in kg, in packs, with and without what one holds. */
it('whatever form it comes in, the weight and the money are those of the paper', () => {
  let seed = 28;
  const pick = (from: number, to: number) => {
    seed = (seed * 48271) % 2147483647;
    return from + (seed % (to - from + 1));
  };
  const wrong: string[] = [];
  for (let k = 0; k < 1500; k++) {
    const n = pick(1, 40);
    const size = [5, 10, 12.5, 20, 25, 26, 29, 30, 50][pick(0, 8)]!;
    const rate = pick(1500, 20000);
    // Now and then the goods were weighed: no round packs then.
    const weight = n * size + (k % 5 === 0 ? pick(1, 4) : 0);
    const paid = Math.round(weight * rate);
    const text = `CHINI ${n}-0 pkt ${(rate / 100).toFixed(2)}/Kg ${(paid / 100).toFixed(2)}`;
    const inKg = { qty: weight, unit_price_paise: rate, flags: [] as string[] };
    const inPkt = { unit_level: 1 as const, qty: n, unit_price_paise: Number.isInteger(paid / n) ? paid / n : 0, flags: [] as string[] }; // prettier-ignore
    const holds = { holds: weight / n, holds_unit: 'Kg' };
    const units = { unit1: 'Bag', unit2: 'Kg', conv1: weight / n };
    const fresh = { proposed_item_name: 'Chini' };
    const unclear = { flags: ['name_unclear'] };
    const forms: Record<string, [Partial<AiDraftLine>, Item?]> = {
      'new, kg': [{ ...inKg, ...fresh, proposed_item: { ...units, conv1: size } }],
      'new, sold by the kg': [{ ...inKg, ...fresh, unit_level: 1, proposed_item: { unit1: 'Kg' } }],
      'new, packs': [{ ...inPkt, ...fresh, proposed_item: units }],
      'listed, kg': [{ ...inKg, item_id: 'bag' }],
      'listed, packs and size': [{ ...inPkt, item_id: 'bag', proposed_item: holds }],
      'listed, sold by the kg': [{ ...inKg, unit_level: 1, item_id: 'kg' }],
      'unclear in kg, bag tapped': [{ ...inKg, ...unclear, unit_level: 1 }, bag],
      'unclear in kg, kg tapped': [{ ...inKg, ...unclear, unit_level: 1 }, kg],
      'unclear in packs, bag tapped': [{ ...inPkt, ...unclear }, bag],
      'unclear in packs, kg tapped': [{ ...inPkt, ...unclear }, kg],
      'unclear with size, bag tapped': [{ ...inPkt, ...unclear, proposed_item: holds }, bag],
      'unclear with size, kg tapped': [{ ...inPkt, ...unclear, proposed_item: holds }, kg],
    };
    for (const [form, [o, tapped]] of Object.entries(forms)) {
      let c = open({
        source_text: text,
        printed_line_total_paise: paid,
        proposed_item: null,
        ...o,
      });
      if (tapped) c = withItem(c, tapped);
      // Still asked for: nothing on the line, so nothing wrong.
      if (!c.qty && !c.price) continue;
      const u = c.item ?? c.proposed!;
      const inIt = c.unitLevel === 1 && u.unit2 ? Number(c.pack ?? u.conv1) : 1;
      const money = Math.round(
        Number(c.price) * 100 * (c.costMode === 'total' ? 1 : Number(c.qty)),
      );
      if (Math.abs(Number(c.qty) * inIt - weight) > 0.02 || Math.abs(money - paid) > 1)
        wrong.push(`${form}: ${text} -> ${c.qty} x ${inIt} for ${money}`);
    }
  }
  expect(wrong.slice(0, 12)).toEqual([]);
});
