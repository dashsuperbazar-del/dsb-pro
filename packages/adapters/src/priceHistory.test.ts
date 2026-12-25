import { describe, expect, it, vi } from 'vitest';
import { __setSupabaseClientForTest, type DsbSupabaseClient } from './client';
import { listItemPurchasePrices, listLastPurchaseCosts, listLastPurchases } from './priceHistory';

function fake(lines: unknown[], bills: unknown[]) {
  const calls: Record<string, unknown[]> = {};
  const q = (table: string, result: unknown) => {
    const b: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'is', 'order', 'limit', 'in'])
      b[m] = (...args: unknown[]) => {
        (calls[table] ??= []).push([m, ...args]);
        return m === 'limit' || m === 'in' ? Promise.resolve({ data: result, error: null }) : b;
      };
    return b;
  };
  __setSupabaseClientForTest({
    from: vi.fn((t: string) => q(t, t === 'purchase_bill_items' ? lines : bills)),
  } as unknown as DsbSupabaseClient);
  return calls;
}
const line = (bill: string) => ({
  purchase_bill_id: bill,
  line_no: 1,
  unit_level: 1,
  unit_name_snapshot: 'case',
  qty: '2',
  base_qty: '24',
  unit_price_paise: 1000,
  line_total_paise: 2000,
  created_at: 'x',
});

describe('listItemPurchasePrices', () => {
  it('reads this shop and item only and leaves voided or unseen bills out', async () => {
    const calls = fake(
      [line('b1'), line('b2'), line('b3')],
      [
        { id: 'b1', business_date: '2026-10-01', status: 'POSTED', party_id: 'p' },
        { id: 'b2', business_date: '2026-10-02', status: 'VOID', party_id: 'p' },
      ],
    );
    const out = await listItemPurchasePrices('shop', 'item');
    expect(out).toEqual([
      expect.objectContaining({ billId: 'b1', baseQty: 24, qty: 2, lineTotalPaise: 2000 }),
    ]);
    expect(calls.purchase_bill_items).toContainEqual(['eq', 'shop_id', 'shop']);
    expect(calls.purchase_bill_items).toContainEqual(['eq', 'item_id', 'item']);
  });
  it('costs a bought unit with the discount and GST typed on its line', async () => {
    fake(
      [
        { ...line('b1'), qty: '10', unit_price_paise: 5000, line_total_paise: 52500 }, // + 5% GST
        { ...line('b1'), qty: '10', unit_price_paise: 5000, line_total_paise: 45000 }, // 10% off
        { ...line('b1'), qty: '24', unit_price_paise: 5208, line_total_paise: 125000 },
      ],
      [{ id: 'b1', business_date: '2026-10-01', status: 'POSTED', party_id: null }],
    );
    const out = await listItemPurchasePrices('shop', 'item');
    expect(out.map((r) => [r.unitPricePaise, r.costPaise])).toEqual([
      [5000, 5250],
      [5000, 4500],
      [5208, 125000 / 24], // not rounded: the screens round it at the unit they show
    ]);
  });
  it('returns nothing without asking for bills when the item was never bought', async () => {
    const calls = fake([], []);
    expect(await listItemPurchasePrices('shop', 'item')).toEqual([]);
    expect(calls.purchase_bills).toBeUndefined();
  });
  it('refuses a malformed number', async () => {
    fake(
      [{ ...line('b1'), base_qty: 'x' }],
      [{ id: 'b1', business_date: '2026-10-01', status: 'POSTED', party_id: null }],
    );
    await expect(listItemPurchasePrices('shop', 'item')).rejects.toThrow(/unexpected/);
  });
});

describe('limit', () => {
  it('voided lines do not use up the limit', async () => {
    const lines = Array.from({ length: 6 }, (_, i) => line(`b${i}`));
    const bills = lines.map((l, i) => ({
      id: l.purchase_bill_id,
      business_date: '2026-10-01',
      status: i < 3 ? 'VOID' : 'POSTED',
      party_id: null,
    }));
    fake(lines, bills);
    const out = await listItemPurchasePrices('shop', 'item', 2);
    expect(out.map((r) => r.billId)).toEqual(['b3', 'b4']);
  });
});

describe('listLastPurchases', () => {
  const rows = (answers: unknown[][]) => {
    const asked: string[][] = [];
    const filters: unknown[][] = [];
    __setSupabaseClientForTest({
      from: () => {
        const b: Record<string, unknown> = {};
        for (const m of ['select', 'eq', 'is', 'gt', 'order', 'in', 'limit'])
          b[m] = (...args: unknown[]) => {
            filters.push([m, ...args]);
            if (m === 'in') asked.push(args[1] as string[]);
            return m === 'limit' ? Promise.resolve({ data: answers.shift(), error: null }) : b;
          };
        return b;
      },
    } as unknown as DsbSupabaseClient);
    return { asked, filters };
  };
  const buy = (
    item_id: string,
    business_date: string,
    total: number,
    name = 'Gupta',
    qty = '1',
  ) => ({
    item_id,
    line_no: 1,
    unit_level: 1,
    qty,
    base_qty: String(Number(qty) * 144),
    line_total_paise: total,
    created_at: '2026-12-01',
    bill: { status: 'POSTED', business_date, party: { id: 'p', name } },
  });
  it('keeps the newest bill date per item and skips voided bills and free lines', async () => {
    const { filters } = rows([
      [buy('a', '2026-12-01', 100), buy('a', '2026-12-09', 52500, 'Gupta', '10')],
    ]);
    const out = await listLastPurchases('shop', ['a', 'b']);
    expect(out.get('a')).toMatchObject({
      costPaise: 5250,
      // A carton of 144 on that bill, whatever the item's own size is.
      per: 144,
      businessDate: '2026-12-09',
      partyName: 'Gupta',
    });
    expect(out.has('b')).toBe(false);
    expect(filters).toContainEqual(['eq', 'shop_id', 'shop']);
    expect(filters).toContainEqual(['eq', 'bill.status', 'POSTED']);
    expect(filters).toContainEqual(['gt', 'line_total_paise', 0]);
  });
  it('asks again for the items a very busy item pushed out of a full answer', async () => {
    const { asked } = rows([
      Array.from({ length: 1000 }, () => buy('a', '2026-12-09', 120)),
      [buy('b', '2026-01-02', 50)],
    ]);
    const out = await listLastPurchases('shop', ['a', 'b']);
    expect(asked).toEqual([['a', 'b'], ['b']]);
    expect(out.get('b')?.costPaise).toBe(50);
  });
  it('refuses a malformed row instead of showing a wrong cost', async () => {
    rows([[{ ...buy('a', '2026-12-09', 1), bill: null }]]);
    await expect(listLastPurchases('shop', ['a'])).rejects.toThrow(/unexpected/);
  });
});

describe('listLastPurchaseCosts', () => {
  it('gives the newest bill date per item, its cost with line discount and GST, and no voided bill', async () => {
    const l = (item_id: string, bill: string, qty: string, total: number) => ({
      item_id,
      purchase_bill_id: bill,
      unit_level: 1,
      qty,
      base_qty: String(Number(qty) * 144),
      line_total_paise: total,
      created_at: '2026-12-01',
      line_no: 1,
    });
    const answers: Record<string, unknown[]> = {
      purchase_bill_items: [
        l('a', 'old', '1', 100),
        l('a', 'new', '10', 52500),
        l('b', 'void', '1', 9),
      ],
      purchase_bills: [
        { id: 'old', status: 'POSTED', business_date: '2026-12-01' },
        { id: 'new', status: 'POSTED', business_date: '2026-12-09' },
        { id: 'void', status: 'VOID', business_date: '2026-12-10' },
      ],
    };
    const filters: unknown[][] = [];
    __setSupabaseClientForTest({
      from: (t: string) => {
        const b: Record<string, unknown> = {};
        for (const m of ['select', 'eq', 'is', 'gt', 'order', 'range', 'in'])
          b[m] = (...args: unknown[]) => {
            filters.push([m, ...args]);
            return m === 'range' || m === 'in'
              ? Promise.resolve({ data: answers[t], error: null })
              : b;
          };
        return b;
      },
    } as unknown as DsbSupabaseClient);
    expect(await listLastPurchaseCosts('shop')).toEqual([
      { itemId: 'a', unitLevel: 1, costPaise: 5250, per: 144, createdAt: '2026-12-01' },
    ]);
    expect(filters).toContainEqual(['gt', 'line_total_paise', 0]);
  });
});
