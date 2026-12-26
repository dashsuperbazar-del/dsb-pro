import { describe, expect, it } from 'vitest';
import { parseQuickEntry, parseSmartEntry } from '@dsb-pro/core';
import {
  convertQty,
  levelForWord,
  lineAmountPaise,
  multiplyQty,
  quickTotal,
  resolveQuick,
  resolveSmart,
  switchKind,
  type QbItem,
  type QbPrice,
} from './quickSale';

const sugar: QbItem = { id: 's', name: 'Sugar', unit1: 'kg', unit2: null, unit3: null };
const kurkure: QbItem = { id: 'k', name: 'Kurkure 12', unit1: 'dz', unit2: 'pc', unit3: null };
const items = [sugar, kurkure];
const prices: QbPrice[] = [
  { kind: 'retail', unit_level: 1, shop_id: null, price_paise: 6000 },
  { kind: 'wholesale', unit_level: 1, shop_id: 'shop', price_paise: 5500 },
];
const ctx = { shopId: 'shop', kind: 'retail' as const, defaultLevel: () => 1 as const };
const parse = (t: string) => parseQuickEntry(t, items)!;

describe('Quick Bill helpers', () => {
  it('converts typed units exactly', () => {
    expect(convertQty('500', 'g', 'kg')).toBe('0.5');
    expect(convertQty('2', 'dz', 'pc')).toBe('24');
    expect(convertQty('5', 'pc', 'dz')).toBeNull(); // 5/12 is not exact
    expect(convertQty('1', 'kg', 'l')).toBeNull();
  });
  it('picks the unit level for a typed word', () => {
    expect(levelForWord(sugar, 'g', '500')).toEqual({ level: 1, qty: '0.5' });
    expect(levelForWord(kurkure, 'pcs', '3')).toEqual({ level: 2, qty: '3' });
    expect(levelForWord(sugar, 'pkt', '1')).toBeNull();
  });
  it('resolves "sugar 500g", "sugar 20rs" and refuses unknown items or missing prices', () => {
    expect(resolveQuick(parse('sugar 500g'), prices, ctx)).toEqual({
      ok: true,
      line: { itemId: 's', unitLevel: 1, qty: '0.5', priceKind: 'retail', discountPaise: 0 },
    });
    const amt = resolveQuick(parse('sugar 20rs'), prices, ctx);
    expect(amt).toMatchObject({ ok: true, line: { qty: '0.333' } });
    expect(amt.ok && amt.note).toContain('= ₹19.98');
    expect(resolveQuick(parse('soap 2'), prices, ctx)).toMatchObject({ ok: false });
    expect(resolveQuick(parse('sugar 2'), [], ctx)).toMatchObject({
      ok: false,
      reason: 'Sugar has no retail price.',
    });
    expect(resolveQuick(parse('sugar 2 pkt'), prices, ctx)).toMatchObject({ ok: false });
  });
  it('wholesale uses the shop price', () => {
    expect(resolveQuick(parse('sugar 1'), prices, { ...ctx, kind: 'wholesale' })).toMatchObject({
      ok: true,
      line: { priceKind: 'wholesale' },
    });
  });
  it('line amounts and totals match the POS (sum, then round-off)', () => {
    const l = {
      itemId: 's',
      unitLevel: 1 as const,
      qty: '0.333',
      priceKind: 'retail' as const,
      discountPaise: 0,
    };
    expect(lineAmountPaise(l, 6000)).toBe(1998);
    expect(lineAmountPaise({ ...l, discountPaise: 100 }, 6000)).toBe(1898);
    expect(
      lineAmountPaise(
        {
          ...l,
          itemId: '',
          qty: '1',
          freeText: { name: 'Misc', taxRateBp: 0, unitPricePaise: 4550 },
        },
        null,
      ),
    ).toBe(4550);
    expect(quickTotal([1998, 4550])).toEqual({
      subtotalPaise: 6548,
      roundOffPaise: -48,
      totalPaise: 6500,
      complete: true,
    });
    expect(quickTotal([1998, null]).complete).toBe(false);
  });
  it('switching kind keeps lines that have no price of that kind', () => {
    const lines = [
      {
        itemId: 's',
        unitLevel: 1 as const,
        qty: '1',
        priceKind: 'retail' as const,
        discountPaise: 0,
      },
      {
        itemId: 'k',
        unitLevel: 1 as const,
        qty: '1',
        priceKind: 'retail' as const,
        discountPaise: 0,
      },
    ];
    const r = switchKind(lines, 'wholesale', (l) => l.itemId === 's');
    expect(r.kept).toBe(1);
    expect(r.lines.map((l) => l.priceKind)).toEqual(['wholesale', 'retail']);
  });
  it('× multiplies exactly or refuses', () => {
    expect(multiplyQty('0.5', '3')).toBe('1.5');
    expect(multiplyQty('2', '12')).toBe('24');
    expect(multiplyQty('0.0005', '0.0005')).toBeNull();
  });
});

describe('smart entry bar → cart lines (Q13, DSB money rules)', () => {
  const smart = items.map((i) => ({ ...i, unit: i.unit1 }));
  const lines = (t: string) => {
    const r = parseSmartEntry(t, smart);
    if (r.kind !== 'lines') return r.kind;
    return r.lines.map((e) => resolveSmart(e, prices, ctx));
  };
  it('₹X of rounds the quantity DOWN (line ≤ ₹X)', () => {
    expect(lines('sugar 20rs')).toMatchObject([{ ok: true, line: { qty: '0.333' } }]);
  });
  it('a typed price is refused without allowTyped; a unit the item is not sold in is refused', () => {
    expect(lines('sugar 2kg @58')).toMatchObject([{ ok: false }]);
    expect(lines('sugar 2kg total 100')).toMatchObject([{ ok: false }]);
    expect(lines('sugar 3 dz')).toMatchObject([{ ok: false }]);
  });
  it('discounts: ₹ off and % off rounded down; never ≥ the line', () => {
    expect(lines('sugar 2kg -10')).toMatchObject([{ ok: true, line: { discountPaise: 1000 } }]);
    expect(lines('kurkure 12 3 -5%')).toMatchObject([
      { ok: true, line: { discountPaise: expect.any(Number) } },
    ]);
    expect(lines('sugar 1kg -1000')).toMatchObject([{ ok: false }]);
  });
  it('several items at once; ambiguous names ask', () => {
    expect(lines('sugar 2kg, kurkure 12 1dz')).toMatchObject([{ ok: true }, { ok: true }]);
    const two = [
      ...smart,
      { id: 'k14', name: 'Kurkure 14', unit1: 'dz', unit2: null, unit3: null, unit: 'dz' },
    ];
    expect(parseSmartEntry('kurkure 2', two).kind).toBe('choose');
  });
  it('review 2: caps, whole pieces, box unit', () => {
    expect(lines('sugar 99999999999999kg')).toMatchObject([{ ok: false }]);
    expect(lines('kurkure 12 1.5 pc')).toMatchObject([{ ok: false }]);
    expect(lines('kurkure 12 2')).toMatchObject([{ ok: true, line: { qty: '2' } }]);
  });
});

describe('₹ price rule (owner/manager): typed rate and line total', () => {
  const smart = items.map((i) => ({ ...i, unit: i.unit1 }));
  const own = { ...ctx, allowTyped: true };
  const one = (t: string, p: readonly QbPrice[] = prices) => {
    const r = parseSmartEntry(t, smart);
    if (r.kind !== 'lines') throw new Error(r.kind);
    return resolveSmart(r.lines[0]!, p, own);
  };
  const amount = (t: string) => {
    const r = one(t);
    if (!r.ok) throw new Error(r.reason);
    return lineAmountPaise(r.line, null);
  };
  it('"59 rupaye kilo" is the unit price; the note shows the list price', () => {
    const r = one('cheeni 4 kg 500 59 rupaye kilo');
    expect(r).toMatchObject({
      ok: true,
      line: { qty: '4.5', typedPricePaise: 5900, discountPaise: 0 },
    });
    if (r.ok) expect(r.note).toBe('typed ₹59.00/kg (list ₹60.00)');
    expect(amount('cheeni 4 kg 500 59 rupaye kilo')).toBe(26550);
  });
  it('a line total is exact to the paisa, whatever the quantity', () => {
    for (const [t, want] of [
      ['cheeni 4 kg 500 total 265', 26500],
      ['sugar 3 kg total 100', 10000],
      ['sugar 0.333 kg kul 20', 2000],
      ['sugar 7 kg 59 ka', 5900],
      ['kurkure 12 3 total 157', 15700],
    ] as const)
      expect(amount(t), t).toBe(want);
    const r = one('cheeni 4 kg 500 total 265');
    expect(r).toMatchObject({ ok: true, line: { typedPricePaise: 5889, discountPaise: 1 } });
  });
  it('an item with no list price can still be sold at a typed price', () => {
    expect(one('sugar 2 kg @50', [])).toMatchObject({ ok: true, line: { typedPricePaise: 5000 } });
    const r = one('sugar 2 kg @50', []);
    if (r.ok) expect(r.note).toContain('no list price');
  });
  it('refused: a rate for another unit, a price with rupees or a discount', () => {
    expect(one('sugar 500 g @59')).toMatchObject({ ok: false });
    expect(one('sugar 500 g @59/kg')).toMatchObject({
      ok: true,
      line: { qty: '0.5', typedPricePaise: 5900 },
    });
    expect(one('sugar 2 kg @59 -5')).toMatchObject({ ok: false });
    expect(one('kurkure 12 2 dz @50/pc')).toMatchObject({ ok: false });
    // a bare "@50" on an item sold in dz and pc: which one? refused; said with the unit it is fine
    expect(one('kurkure 12 2 @50')).toMatchObject({ ok: false });
    expect(one('kurkure 12 2 dz @50')).toMatchObject({ ok: true, line: { typedPricePaise: 5000 } });
    expect(one('sugar 2 kg total 100')).toMatchObject({ ok: true, line: { typedTotal: true } });
    expect(one('sugar 2 kg @50')).not.toMatchObject({ line: { typedTotal: true } });
  });
  it('typed lines keep their price when the bill switches retail/wholesale', () => {
    const r = one('sugar 2 kg @59');
    if (!r.ok) throw new Error(r.reason);
    const out = switchKind([r.line], 'wholesale', () => true);
    expect(out.lines[0]).toEqual({ ...r.line, priceKind: 'wholesale' });
    expect(out.lines[0]!.typedPricePaise).toBe(5900);
  });
});

describe('carton sizes (0109)', () => {
  const parle: QbItem = { id: 'p', name: 'Parle G', unit1: 'CTN', unit2: 'PC', unit3: null };
  const rows: QbPrice[] = [
    { kind: 'wholesale', unit_level: 1, shop_id: 'shop', price_paise: 60000 },
    { kind: 'wholesale', unit_level: 2, shop_id: 'shop', price_paise: 550 },
    { kind: 'wholesale', unit_level: 1, shop_id: 'shop', price_paise: 72000, pack: 144 },
  ];
  const at = (text: string, pack?: number, list = rows) =>
    resolveQuick(parseQuickEntry(text, [parle])!, list, {
      shopId: 'shop',
      kind: 'wholesale',
      defaultLevel: () => 1,
      ...(pack ? { pack } : {}),
    });
  it('a carton line says its size; pieces never do', () => {
    expect(at('parle g 2', 144)).toMatchObject({ ok: true, line: { unitLevel: 1, pack: 144 } });
    const pieces = at('parle g 5pc', 144);
    expect(pieces).toMatchObject({ ok: true, line: { unitLevel: 2 } });
    expect(pieces.ok && 'pack' in pieces.line).toBe(false);
    const own = at('parle g 2');
    expect(own.ok && 'pack' in own.line).toBe(false);
  });
  // 26 Dec 2026: "parle g 2 ctn" answered "Parle G is not sold in ctn".
  it('cartons are billed as cartons, however the word is typed or said', () => {
    const smart = (text: string, item: QbItem = parle, pack?: number) => {
      const r = parseSmartEntry(text, [{ ...item, unit: 'pc' }]);
      if (r.kind !== 'lines') throw new Error(`${text}: ${r.kind}`);
      return resolveSmart(r.lines[0]!, rows, {
        shopId: 'shop',
        kind: 'wholesale',
        defaultLevel: () => 2,
        allowTyped: true,
        ...(pack ? { pack } : {}),
      });
    };
    for (const text of [
      'parle g 2 ctn',
      '2 carton parle g',
      'parle g 2 cartons',
      '2 peti parle g',
      'parle g do peti',
      'parle g 2 पेटी',
      'parle g 2 case',
    ])
      expect(smart(text), text).toMatchObject({ ok: true, line: { unitLevel: 1, qty: '2' } });
    expect(smart('parle g 2 ctn', parle, 144)).toMatchObject({ ok: true, line: { pack: 144 } });
    // The unit may be stored as "Carton"; half a carton is not sold, and a rate is per carton.
    const named = { ...parle, unit1: 'Carton' };
    expect(smart('parle g 2 ctn', named)).toMatchObject({ ok: true, line: { unitLevel: 1 } });
    expect(smart('parle g 1.5 ctn', named)).toMatchObject({ ok: false });
    expect(smart('parle g 2 ctn @610/ctn', named)).toMatchObject({
      ok: true,
      line: { unitLevel: 1, typedPricePaise: 61000 },
    });
    // An item with both keeps them apart, and a unit it does not have is still refused.
    const both = { ...parle, unit1: 'Case', unit2: 'CTN' };
    expect(smart('parle g 2 ctn', both)).toMatchObject({ ok: true, line: { unitLevel: 2 } });
    expect(smart('parle g 2 case', both)).toMatchObject({ ok: true, line: { unitLevel: 1 } });
    expect(smart('parle g 2 box')).toMatchObject({ ok: false });
  });
  it('a size with no price is said by its size, never billed at the price of another', () => {
    expect(at('parle g 2', 144, rows.slice(0, 2))).toMatchObject({
      ok: false,
      reason: 'Parle G (CTN of 144) has no wholesale price.',
    });
  });
});
