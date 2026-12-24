import { describe, expect, it } from 'vitest';
import { costAt, deskRows, parsePriceText, priceSeries, saveAll, type DeskItem } from './priceDesk';
import { derivePrices, unitLine } from './priceDesk';

const box: DeskItem = {
  id: 'b',
  name: 'Biscuit',
  sku: null,
  unit1: 'box',
  unit2: 'pc',
  unit3: null,
  conv1: 12,
  conv2: null,
};
const sugar: DeskItem = {
  id: 's',
  name: 'Sugar',
  sku: null,
  unit1: 'kg',
  unit2: null,
  unit3: null,
  conv1: null,
  conv2: null,
};
const newItem: DeskItem = { ...sugar, id: 'n', name: 'Zz new' };

describe('price desk', () => {
  it('cost per unit level: own row first, else converted (box 120 → pc 10)', () => {
    const p = [{ item_id: 'b', kind: 'cost_last', unit_level: 1, price_paise: 12000 }];
    expect(costAt(box, p, 1)).toBe(12000);
    expect(costAt(box, p, 2)).toBe(1000);
    expect(
      costAt(box, [...p, { item_id: 'b', kind: 'cost_last', unit_level: 2, price_paise: 990 }], 2),
    ).toBe(990);
    expect(costAt(sugar, p, 1)).toBeNull();
  });
  it('missing sale price first; margin on last cost; below cost marked per kind', () => {
    const rows = deskRows(
      [sugar, box, newItem],
      [
        { item_id: 'b', kind: 'cost_last', unit_level: 1, price_paise: 12000 },
        { item_id: 'b', kind: 'retail', unit_level: 2, price_paise: 1250 },
        { item_id: 'b', kind: 'wholesale', unit_level: 2, price_paise: 900 },
        { item_id: 's', kind: 'retail', unit_level: 1, price_paise: 6000 },
      ],
    );
    expect(rows.map((r) => [r.item.name, r.missing])).toEqual([
      ['Zz new', true],
      ['Biscuit', false],
      ['Sugar', false],
    ]);
    const pc = rows[1]!.cells[1]!;
    expect(pc).toMatchObject({
      unit: 'pc',
      costPaise: 1000,
      retail: 1250,
      marginBp: 2000,
      belowCost: ['wholesale'],
    });
  });
  it('price text', () => {
    expect(parsePriceText('₹1,250.5')).toBe(125050);
    expect(parsePriceText(' ')).toBeNull();
    expect(parsePriceText('0')).toBe('Price must be above zero.');
    expect(parsePriceText('abc')).toBe('Not a valid price.');
  });
  it('save all: a failure is reported on its row and does not stop the rest', async () => {
    const edits = [1, 2, 3].map((n) => ({
      itemId: `i${n}`,
      kind: 'retail' as const,
      level: 1 as const,
      pricePaise: n,
    }));
    const r = await saveAll(edits, async (e) => {
      if (e.itemId === 'i2') throw new Error('refused');
    });
    expect(r.map((x) => [x.edit.itemId, x.ok, x.error])).toEqual([
      ['i1', true, undefined],
      ['i2', false, 'refused'],
      ['i3', true, undefined],
    ]);
  });
  it('series oldest first, one kind+level', () => {
    expect(
      priceSeries(
        [
          {
            item_id: 's',
            kind: 'retail',
            unit_level: 1,
            price_paise: 6200,
            effective_from: '2026-11-02T10:00:00Z',
          },
          {
            item_id: 's',
            kind: 'retail',
            unit_level: 1,
            price_paise: 6000,
            effective_from: '2026-10-01T10:00:00Z',
          },
          {
            item_id: 's',
            kind: 'wholesale',
            unit_level: 1,
            price_paise: 5800,
            effective_from: '2026-10-05T10:00:00Z',
          },
        ],
        'retail',
        1,
      ),
    ).toEqual([
      { date: '2026-10-01', paise: 6000 },
      { date: '2026-11-02', paise: 6200 },
    ]);
  });
});

describe('last purchase cost', () => {
  it('is rounded only at the unit shown, so a big pack never turns a profit into a loss', async () => {
    const { costInUnit } = await import('./priceDesk');
    const box = { unit1: 'Box', unit2: 'Pcs', unit3: null, conv1: 1000, conv2: null };
    // 5000 Pcs for ₹1,732.50 = ₹0.3465 each: a Box cost ₹346.50 (1000 × ₹0.35 would say ₹350).
    expect(costInUnit(box, 173250 / 5000, 2, 1)).toBe(34650);
    expect(costInUnit(box, 173250 / 5000, 2, 2)).toBe(35);
    expect(costInUnit(box, 34650, 1, 2)).toBe(35);
    const three = { unit1: 'Case', unit2: 'Box', unit3: 'Pc', conv1: 6, conv2: 10 };
    expect([1, 2, 3].map((to) => costInUnit(three, 1000, 2, to))).toEqual([6000, 1000, 100]);
  });
  it('replaces a hand-set cost row only for bought items', async () => {
    const { withPurchaseCosts } = await import('./priceDesk');
    const out = withPurchaseCosts(
      [
        { item_id: 'a', kind: 'cost_last', unit_level: 1, price_paise: 100 },
        { item_id: 'b', kind: 'cost_last', unit_level: 1, price_paise: 200 },
        { item_id: 'a', kind: 'retail', unit_level: 1, price_paise: 150 },
      ],
      [{ itemId: 'a', unitLevel: 2, costPaise: 9 }],
    );
    expect(out).toEqual([
      { item_id: 'b', kind: 'cost_last', unit_level: 1, price_paise: 200 },
      { item_id: 'a', kind: 'retail', unit_level: 1, price_paise: 150 },
      { item_id: 'a', kind: 'cost_last', unit_level: 2, price_paise: 9 },
    ]);
  });
});

describe('U4 unit line and derived prices', () => {
  const pack = {
    id: 'b',
    name: 'Boroplus',
    sku: null,
    unit1: 'pack',
    unit2: 'pcs',
    unit3: null,
    conv1: 10,
    conv2: null,
  };
  const kg = {
    id: 'p',
    name: 'Protex',
    sku: null,
    unit1: 'Kg',
    unit2: 'Gms',
    unit3: null,
    conv1: 1000,
    conv2: null,
  };
  it('describes the conversion', () => {
    expect(unitLine(pack)).toBe('1 pack = 10 pcs');
    expect(unitLine({ ...pack, unit2: null, conv1: null })).toBe('Sold per pack');
  });
  it('derives the other unit both ways', () => {
    expect(derivePrices(pack, 2, 500)).toEqual([{ level: 1, paise: 5000, approx: false }]);
    expect(derivePrices(pack, 1, 4500)).toEqual([{ level: 2, paise: 450, approx: false }]);
  });
  it('marks a rounded gram price approximate', () => {
    expect(derivePrices(kg, 1, 15500)).toEqual([{ level: 2, paise: 16, approx: true }]);
  });
});

it('stockText splits smallest-unit stock into the item units', async () => {
  const { stockText, profitAt } = await import('./priceDeskCard');
  const jar = {
    id: 'j',
    name: 'B',
    sku: null,
    unit1: 'Jar',
    unit2: 'Pcs',
    unit3: null,
    conv1: 48,
    conv2: null,
  };
  expect(stockText(jar, 106)).toBe('2 Jar 10 Pcs');
  expect(stockText(jar, 0)).toBe('0 Pcs');
  expect(stockText(jar, -3)).toBe('-3 Pcs');
  expect(stockText({ ...jar, unit2: null, conv1: null }, 5)).toBe('5 Jar');
  const box = { ...jar, unit1: 'Box', unit2: 'Strip', unit3: 'Tab', conv1: 10, conv2: 15 };
  expect(stockText(box, 165)).toBe('1 Box 1 Strip');
  expect(stockText({ ...box, conv2: null }, 120)).toBe('120 Tab');
  expect(stockText(jar, 143.9999999)).toBe('3 Jar');
  expect(profitAt(1000, 875)).toEqual({ paise: 125, marginBp: 1250 });
  expect(profitAt(null, 875)).toBeNull();
});
