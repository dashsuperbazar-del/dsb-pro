import { beforeEach, expect, test, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ from: vi.fn(), membership: vi.fn() }));
vi.mock('./client', () => ({ getSupabaseClient: () => ({ from: mocks.from }) }));
vi.mock('./tenancy', () => ({ getCurrentMembership: mocks.membership }));
import { LEDGER_PAGE, listLastSupplierPayments, listLedgerPayments } from './ledgerPayments';
import { listSupplierBillLines } from './purchases';
import { listCustomerBalances, listCustomers } from './sales';
import { listSupplierBills, listSupplierPayments } from './supplierPayments';

/** A query that takes any filter and answers the given pages, one per await. */
function table(...pages: { data?: unknown[]; error?: unknown }[]) {
  const q: Record<string, ReturnType<typeof vi.fn>> & { then?: unknown } = {};
  for (const n of ['select', 'eq', 'gte', 'is', 'in', 'order', 'limit', 'range'])
    q[n] = vi.fn(() => q);
  q.then = (ok: (v: unknown) => void) => ok({ data: null, error: null, ...pages.shift() });
  mocks.from.mockReturnValue(q);
  return q;
}
const pay = (id: string, over: object = {}) => ({
  id,
  business_date: '2026-12-20',
  created_at: 'x',
  amount_paise: '9007199254740993',
  mode: 'upi',
  reference: null,
  direction: 'out',
  kind: 'party',
  party_id: 'p1',
  customer_id: null,
  parties: { name: 'Mohit' },
  customers: null,
  ...over,
});
beforeEach(() => {
  vi.resetAllMocks();
  mocks.membership.mockResolvedValue({ role: 'owner', shopIds: ['shop'] });
});

test('payments: posted ones of the shop only, exact money, named; one extra row says there are more', async () => {
  const q = table({
    data: Array.from({ length: LEDGER_PAGE + 1 }, (_, i) => pay(`a${i}`)),
  });
  const page = await listLedgerPayments({ shopId: 'shop', from: '2026-12-18', direction: 'out' });
  expect(q.eq!.mock.calls).toEqual([
    ['shop_id', 'shop'],
    ['status', 'POSTED'],
    ['direction', 'out'],
  ]);
  expect(q.gte).toHaveBeenCalledWith('business_date', '2026-12-18');
  expect(q.range).toHaveBeenCalledWith(0, LEDGER_PAGE);
  expect(page.rows).toHaveLength(LEDGER_PAGE);
  expect(page.more).toBe(true);
  expect(page.rows[0]).toMatchObject({ who: 'Mohit', amount_paise: '9007199254740993' });
});

test('payments: All and Both add no filter; a walk-in or archived party has no name; errors throw', async () => {
  const q = table(
    { data: [pay('a', { parties: null }), pay('b', { kind: 'walkin', parties: null })] },
    { error: { message: 'boom' } },
  );
  const read = { shopId: 'shop', from: null, direction: 'both' as const, offset: 30 };
  const page = await listLedgerPayments(read);
  expect(q.gte).not.toHaveBeenCalled();
  expect(q.eq!.mock.calls.map((c) => c[0])).toEqual(['shop_id', 'status']);
  expect(q.range).toHaveBeenCalledWith(30, 30 + LEDGER_PAGE);
  expect(page).toMatchObject({ more: false, rows: [{ who: null }, { who: null }] });
  await expect(listLedgerPayments(read)).rejects.toThrow('boom');
});

test('last paid: the newest date per supplier; "never" is only said when every payment was read', async () => {
  table({
    data: [
      { party_id: 'a', business_date: '2026-12-20' },
      { party_id: 'b', business_date: '2026-12-19' },
      { party_id: 'a', business_date: '2026-11-01' },
    ],
  });
  const all = await listLastSupplierPayments('shop');
  expect([...all.last]).toEqual([
    ['a', '2026-12-20'],
    ['b', '2026-12-19'],
  ]);
  expect(all.since).toBeNull();
  table({
    data: Array.from({ length: 500 }, () => ({ party_id: 'a', business_date: '2026-06-01' })),
  });
  expect((await listLastSupplierPayments('shop')).since).toBe('2026-06-01');
});

test('bill lines: every page is read, each line under its own bill, a failed page is an error', async () => {
  const line = (bill: string, n: number) => ({ purchase_bill_id: bill, line_no: n });
  table(
    { data: Array.from({ length: 500 }, (_, i) => line('b1', i)) },
    { data: [line('b1', 500), line('b2', 1)] },
  );
  const lines = await listSupplierBillLines('shop', ['b1', 'b2', 'b3']);
  expect([...lines].map(([id, l]) => [id, l.length])).toEqual([
    ['b1', 501],
    ['b2', 1],
    ['b3', 0], // asked and empty (a quick bill), not missing
  ]);
  table(
    { data: Array.from({ length: 500 }, (_, i) => line('b1', i)) },
    { error: { message: 'x' } },
  );
  await expect(listSupplierBillLines('shop', ['b1'])).rejects.toThrow();
  mocks.membership.mockResolvedValue({ role: 'cashier', shopIds: ['shop'] });
  await expect(listSupplierBillLines('shop', ['b1'])).rejects.toThrow(/restricted/);
});

test('customer balances past the row cap are all read, so nobody is shown as owing nothing', async () => {
  const q = table(
    { data: Array.from({ length: 500 }, (_, i) => ({ customer_id: `c${i}`, balance_paise: 1 })) },
    { data: [{ customer_id: 'c500', balance_paise: 700 }] },
  );
  expect(await listCustomerBalances()).toHaveLength(501);
  expect(q.range!.mock.calls).toEqual([
    [0, 499],
    [500, 999],
  ]);
});

test('one supplier with more bills or payments than one read returns: all of them are read', async () => {
  const many = (n: number, extra: object = {}) => Array.from({ length: n }, () => ({ ...extra }));
  table({ data: many(500) }, { data: many(3) });
  expect(await listSupplierBills('shop', 'p')).toHaveLength(503);
  const row = {
    payment_allocations: [
      { purchase_bill_id: 'b', amount_paise: 60, status: 'POSTED' },
      { purchase_bill_id: 'b', amount_paise: 5, status: 'RELEASED' },
    ],
    opening_settlements: [{ amount_paise: 40, status: 'POSTED' }],
  };
  table({ data: many(500, row) }, { data: many(1, row) });
  const payments = await listSupplierPayments('shop', 'p');
  expect(payments).toHaveLength(501);
  // Settled against an opening balance counts as assigned, but belongs to no bill.
  expect(payments[0]).toEqual({
    allocated_paise: 100,
    bills: [{ purchase_bill_id: 'b', amount_paise: 60 }],
  });
  table({ data: many(500) }, { error: { message: 'boom' } });
  await expect(listSupplierBills('shop', 'p')).rejects.toThrow();
});

test('customers past the row cap are all listed: one who owes is never missing from the list', async () => {
  const q = table(
    { data: Array.from({ length: 500 }, (_, i) => ({ id: `c${i}`, name: 'A' })) },
    { data: [{ id: 'c500', name: 'Z' }] },
  );
  expect((await listCustomers()).at(-1)).toMatchObject({ name: 'Z' });
  expect(q.range!.mock.calls).toEqual([
    [0, 499],
    [500, 999],
  ]);
});
