import { beforeEach, expect, test, vi } from 'vitest';
const from = vi.hoisted(() => vi.fn());
vi.mock('./client', () => ({ getSupabaseClient: () => ({ from }) }));
import { DAY_ROWS, getDayEntries, getExpensesByCategory } from './dayEntries';

/** Answers each table with its pages in turn, and keeps the filters it was asked with. */
function tables(answers: Record<string, unknown[][] | { message: string }>) {
  const asked: Record<string, unknown[][]> = {};
  from.mockImplementation((name: string) => {
    const calls = (asked[name] ??= []);
    const q: Record<string, unknown> = {};
    for (const n of ['select', 'eq', 'is', 'gte', 'lte', 'order', 'limit', 'range'])
      q[n] = (...args: unknown[]) => (calls.push([n, ...args]), q);
    q.then = (ok: (v: unknown) => void) => {
      const a = answers[name];
      ok(
        Array.isArray(a)
          ? { data: a.shift() ?? [], error: null }
          : { data: null, error: a ?? null },
      );
    };
    return q;
  });
  return asked;
}
const doc = (id: string, no: string | null, paise: string, name?: string) => ({
  id,
  no,
  paise,
  who: name ? { name } : null,
});
const pay = (id: string, kind: string, direction: string, paise: string, name?: string) => ({
  id,
  kind,
  direction,
  paise,
  mode: 'upi',
  reference: null,
  parties: kind === 'party' && name ? { name } : null,
  customers: kind === 'customer' && name ? { name } : null,
});
beforeEach(() => from.mockReset());

test("the day's lists take the rows the server's figures count, so each adds up to its figure", async () => {
  const asked = tables({
    purchase_bills: [[doc('b1', 'GT-1', '9007199254740993', 'Gupta'), doc('b2', null, '500')]],
    purchase_returns: [[doc('pr1', 'PR-1', '300', 'Gupta')]],
    sale_invoices: [[doc('s1', 'INV-1', '900')]],
    sale_returns: [[doc('sr1', 'SR-1', '100', 'Ravi')]],
    payments: [
      [
        pay('p1', 'party', 'out', '400', 'Gupta'),
        pay('p2', 'party', 'in', '50', 'Gupta'),
        pay('p3', 'customer', 'in', '700', 'Ravi'),
        pay('p4', 'walkin', 'out', '20'),
      ],
    ],
    expenses: [
      [
        {
          id: 'e1',
          paise: '85000',
          category: 'Electricity',
          description: 'Nov bill',
          mode: 'cash',
        },
      ],
    ],
  });
  const day = await getDayEntries('shop', '2026-12-24');
  expect(day.bills.map((e) => [e.who, e.note, e.paise, e.kind])).toEqual([
    ['Gupta', 'GT-1', '9007199254740993', 'bill'],
    [null, '', '500', 'bill'],
    ['Gupta', 'PR-1', '-300', 'return'],
  ]);
  expect(day.sales.map((e) => e.paise)).toEqual(['900', '-100']);
  expect(day.paid.map((e) => [e.paise, e.kind])).toEqual([
    ['400', 'payment'],
    ['-50', 'refund'],
  ]);
  expect(day.received.map((e) => [e.who, e.paise, e.kind])).toEqual([
    ['Ravi', '700', 'payment'],
    [null, '-20', 'refund'],
  ]);
  expect(day.expenses).toEqual([
    { id: 'e1', who: 'Electricity', note: 'CASH · Nov bill', paise: '85000', kind: 'expense' },
  ]);
  expect(day.cut).toBe(false);
  for (const [table, calls] of Object.entries(asked)) {
    expect(calls).toContainEqual(['eq', 'shop_id', 'shop']);
    expect(calls).toContainEqual(['eq', 'business_date', '2026-12-24']);
    expect(calls).toContainEqual([
      'eq',
      'status',
      table === 'sale_invoices' ? 'FINALIZED' : 'POSTED',
    ]);
  }
  // Stock close is not in the Sold figure, so it is not in its list.
  expect(asked.sale_invoices).toContainEqual(['is', 'summary_kind', null]);
});

test('a full list says it was cut; a table that cannot be read fails the day', async () => {
  tables({ sale_invoices: [Array.from({ length: DAY_ROWS }, (_, i) => doc(`s${i}`, 'x', '1'))] });
  expect((await getDayEntries('shop', '2026-12-24')).cut).toBe(true);
  tables({ payments: { message: 'boom' } });
  await expect(getDayEntries('shop', '2026-12-24')).rejects.toThrow('boom');
});

test('expenses by category: every page is added up, exactly, biggest first', async () => {
  const row = (category: string, paise: string) => ({ category, paise });
  const asked = tables({
    expenses: [
      Array.from({ length: 500 }, () => row('Tea', '1')),
      [row('Labour', '9007199254740993'), row('Tea', '1'), row('Rent', '501')],
    ],
  });
  expect(await getExpensesByCategory('shop', '2026-12-01', '2026-12-24')).toEqual([
    ['Labour', '9007199254740993'],
    ['Rent', '501'],
    ['Tea', '501'],
  ]);
  expect(asked.expenses!.filter((c) => c[0] === 'range')).toEqual([
    ['range', 0, 499],
    ['range', 500, 999],
  ]);
  expect(asked.expenses).toContainEqual(['gte', 'business_date', '2026-12-01']);
  expect(asked.expenses).toContainEqual(['lte', 'business_date', '2026-12-24']);
});
