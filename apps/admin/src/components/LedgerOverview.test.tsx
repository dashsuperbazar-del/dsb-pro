// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import type { LedgerPayment, SupplierBill, SupplierPayment } from '@dsb-pro/adapters';

const api = vi.hoisted(() => ({
  getDayBookText: vi.fn(),
  getSupplierOutstanding: vi.fn(),
  listCustomerBalances: vi.fn(),
  listLedgerPayments: vi.fn(),
  listSupplierBillLines: vi.fn(),
  readBillCodes: vi.fn(),
}));
vi.mock('@dsb-pro/adapters', async (original) => ({ ...(await original<object>()), ...api }));
import { byDay, LedgerOverview, owedTotal } from './LedgerOverview';
import { OwedList, type OwedRow } from './OwedList';
import { billOrder, SupplierBillCards } from './SupplierBillCards';

const host = document.createElement('div');
document.body.append(host);
const show = (el: preact.ComponentChild) => act(async () => render(el, host));
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(text))!;
const tile = (id: string) => host.querySelector(`[data-testid="tile-${id}"]`)?.textContent;
const pay = (id: string, day: string, over: Partial<LedgerPayment> = {}): LedgerPayment => ({
  id,
  business_date: day,
  created_at: day,
  amount_paise: '100000',
  mode: 'cash',
  reference: null,
  direction: 'out',
  kind: 'party',
  party_id: 'p1',
  customer_id: null,
  who: 'Mohit',
  ...over,
});
beforeEach(() => {
  vi.resetAllMocks();
  api.getDayBookText.mockResolvedValue([
    { business_date: '2026-12-24', payments_paise: '250000', receipts_paise: '99900' },
  ]);
  api.listCustomerBalances.mockResolvedValue([
    { customer_id: 'a', balance_paise: 5000 },
    { customer_id: 'b', balance_paise: -9000 },
  ]);
  api.getSupplierOutstanding.mockResolvedValue([{ netLedgerBalance: '7000' }]);
  api.listLedgerPayments.mockResolvedValue({ rows: [], more: false });
  api.readBillCodes.mockResolvedValue(new Map());
});
afterEach(() => act(() => render(null, host)));

const page = (over: object = {}) => (
  <LedgerOverview
    shopId="shop"
    today="2026-12-24"
    rev={1}
    side="out"
    owed={123400n}
    full
    balances={new Map([['p1', '40000']])}
    onOpen={() => undefined}
    {...over}
  />
);

test('an advance of one party never hides what another owes', () => {
  expect(owedTotal(['5000', -9000, '0'])).toBe(5000n);
});

test('the four figures; today comes from the day book, an advance is not netted off', async () => {
  await show(page());
  await vi.waitFor(() => expect(tile('paid-today')).toContain('₹2,500.00'));
  expect(tile('received-today')).toContain('₹999.00');
  expect(tile('owed-suppliers')).toContain('₹1,234.00');
  expect(tile('owed-customers')).toContain('₹50.00');
  expect(host.textContent).toContain('No payments recorded for this period');
});

test('a figure that could not be read stays "…": never a zero', async () => {
  api.getDayBookText.mockRejectedValue(new Error('offline'));
  await show(page());
  await vi.waitFor(() => expect(host.textContent).toContain('Trying again…'));
  expect(tile('paid-today')).toContain('…');
  expect(tile('owed-customers')).toContain('…');
});

test('a cashier sees only what customers paid and owe, and nothing is asked that the server refuses', async () => {
  await show(page({ side: 'in', full: false }));
  await vi.waitFor(() => expect(host.textContent).toContain('No payments recorded'));
  expect(host.querySelectorAll('.kit-stat')).toHaveLength(1);
  expect(tile('owed-customers')).toContain('₹1,234.00');
  expect(api.getDayBookText).not.toHaveBeenCalled();
  expect(api.getSupplierOutstanding).not.toHaveBeenCalled();
  expect(api.listLedgerPayments.mock.calls[0]![0]).toMatchObject({ direction: 'in' });
  expect(button('Paid Out')).toBeUndefined();
});

test('period and direction choose what is read; a slow answer for another period is not shown', async () => {
  let late!: (v: unknown) => void;
  api.listLedgerPayments.mockReturnValueOnce(new Promise((r) => (late = r)));
  await show(page());
  api.listLedgerPayments.mockResolvedValue({
    rows: [pay('w', '2026-12-19', { who: 'Week Co' })],
    more: false,
  });
  await act(async () => button('This Week').click());
  await vi.waitFor(() => expect(host.textContent).toContain('Week Co'));
  await act(async () => late({ rows: [pay('t', '2026-12-24', { who: 'Today Co' })], more: false }));
  expect(host.textContent).not.toContain('Today Co');
  await act(async () => button('This Month').click());
  await act(async () => button('All').click());
  await act(async () => button('Both').click());
  expect(api.listLedgerPayments.mock.calls.map(([c]) => [c.from, c.direction])).toEqual([
    ['2026-12-24', 'out'],
    ['2026-12-18', 'out'],
    ['2026-12-01', 'out'],
    [null, 'out'],
    [null, 'both'],
  ]);
});

test('the total of a day is shown only when all of its payments are on screen', async () => {
  const rows = [pay('1', '2026-12-24'), pay('2', '2026-12-23')];
  api.listLedgerPayments.mockResolvedValueOnce({ rows, more: true });
  await show(page());
  await vi.waitFor(() => expect(host.querySelectorAll('.ledger-row')).toHaveLength(2));
  expect([...host.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
    '24 Dec 2026Out: ₹1,000.00',
    '23 Dec 2026',
  ]);
  // The next read starts at the last payment on screen, which is how it knows that nothing moved meanwhile.
  api.listLedgerPayments.mockResolvedValueOnce({
    rows: [rows[1], pay('3', '2026-12-23', { direction: 'in', amount_paise: '300' })],
    more: false,
  });
  await act(async () => button('Show older payments').click());
  await vi.waitFor(() => expect(host.querySelectorAll('.ledger-row')).toHaveLength(3));
  expect(host.querySelectorAll('h3')[1]!.textContent).toBe('23 Dec 2026Out: ₹1,000.00 · In: ₹3.00');
  expect(host.textContent).toContain('Refund · CASH'); // money back from a supplier
  expect(button('Show older payments')).toBeUndefined();
  expect(api.listLedgerPayments.mock.calls[1]![0]).toMatchObject({ offset: 1 });
});

test('payments added or voided on another phone: the list starts again, it never skips one', async () => {
  const rows = [pay('1', '2026-12-24'), pay('2', '2026-12-23')];
  api.listLedgerPayments.mockResolvedValueOnce({ rows, more: true });
  await show(page());
  await vi.waitFor(() => expect(host.querySelectorAll('.ledger-row')).toHaveLength(2));
  // Payment 1 was voided: what now follows payment 2 sits where payment 2 was, and "2" is not in the answer.
  api.listLedgerPayments.mockResolvedValueOnce({ rows: [pay('3', '2026-12-23')], more: false });
  api.listLedgerPayments.mockResolvedValueOnce({
    rows: [pay('2', '2026-12-23'), pay('3', '2026-12-23')],
    more: false,
  });
  await act(async () => button('Show older payments').click());
  await vi.waitFor(() =>
    expect([...host.querySelectorAll('h3')].map((h) => h.textContent)).toEqual([
      '23 Dec 2026Out: ₹2,000.00',
    ]),
  );
});

test('a list that could not be read again says so: the old payments never pass for current', async () => {
  api.listLedgerPayments.mockResolvedValueOnce({ rows: [pay('1', '2026-12-24')], more: false });
  await show(page());
  await vi.waitFor(() => expect(host.querySelectorAll('.ledger-row')).toHaveLength(1));
  expect(host.querySelector('[role="alert"]')).toBeNull();
  api.listLedgerPayments.mockRejectedValue(new Error('offline'));
  await show(page({ rev: 2 }));
  await vi.waitFor(() =>
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('may be out of date'),
  );
});

test('byDay adds text money exactly', () => {
  const big = { amount_paise: '9007199254740993' };
  expect(byDay([pay('1', 'd', big), pay('2', 'd', big)], false)[0]!.out).toBe(18014398509481986n);
});

const owed = (over: object = {}, rows?: OwedRow[]) => (
  <OwedList
    title="Outstanding summary"
    label="Search supplier"
    owing="Nothing is due."
    credit="with them"
    action="Pay Now"
    onAction={() => undefined}
    onOpen={() => undefined}
    currentId=""
    rows={
      rows ?? [
        { id: 'a', name: 'Small old', balance: '100', age: 90, newest: 1 },
        { id: 'b', name: 'Big new', balance: '9007199254740993', age: 2, newest: 2 },
        { id: 'c', name: 'Credit', balance: '-500' },
        { id: 'd', name: 'Clear', balance: '0' },
      ]
    }
    {...over}
  />
);
const names = (within: ParentNode = host) =>
  [...within.querySelectorAll('.owed-main > strong')].map((n) => n.textContent);

const sortBy = (value: string) =>
  act(async () => {
    const box = host.querySelector('select')!;
    box.value = value;
    box.dispatchEvent(new Event('change', { bubbles: true }));
  });

test('biggest first, or oldest first; advances stay in sight, nothing due is folded below', async () => {
  const onAction = vi.fn();
  await show(owed({ onAction }));
  expect(names()).toEqual(['Big new', 'Small old', 'Credit', 'Clear']);
  expect(host.querySelector('summary')!.textContent).toBe('Nothing due (1)');
  expect(names(host.querySelector('details')!)).toEqual(['Clear']);
  const credit = host.querySelectorAll('[data-testid="owed-row"]')[2]!;
  expect(credit.textContent).toContain('₹5.00with them');
  expect(credit.textContent).not.toContain('Pay Now');
  await sortBy('oldest');
  expect(names()).toEqual(['Small old', 'Big new', 'Credit', 'Clear']);
  await act(async () => button('Pay Now').click());
  expect(onAction).toHaveBeenCalledWith('a');
});

test('the list can start with the newest bill, or go by name', async () => {
  await show(owed());
  await sortBy('newest');
  // 'Small old' has the oldest bill of all, and also the newest one.
  expect(names()).toEqual(['Small old', 'Big new', 'Credit', 'Clear']);
  expect(host.querySelector('[data-testid="owed-row"]')!.textContent).toContain('New bill 1d ago');
  await sortBy('name');
  expect(names()).toEqual(['Big new', 'Credit', 'Small old', 'Clear']);
  expect(host.textContent).not.toContain('New bill');
});

test('customers have no bill dates here: only the amount and the name are offered', async () => {
  await show(owed({}, [{ id: 'a', name: 'Asha', balance: '100' }]));
  expect([...host.querySelectorAll('option')].map((o) => o.value)).toEqual(['high', 'name']);
});

test('a warning is never folded away, and does not hide that nothing is owed', async () => {
  await show(
    owed({}, [
      { id: 'a', name: 'Void bill', balance: '0', extra: <span>⚠ owner must release</span> },
      { id: 'b', name: 'Clear', balance: '0' },
    ]),
  );
  expect(host.querySelector('details')!.textContent).not.toContain('Void bill');
  expect(host.textContent).toContain('Nothing is due.');
});

test('search finds a phone number, however it is spaced', async () => {
  await show(
    owed({}, [
      { id: 'a', name: 'Asha', balance: '100', phone: '98765 43210' },
      { id: 'b', name: 'Bala 98', balance: '0', phone: null },
    ]),
  );
  const box = host.querySelector('input')!;
  const type = (v: string) =>
    act(async () => {
      box.value = v;
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
  await type('876 54');
  expect(names()).toEqual(['Asha']);
  await type('98');
  expect(names()).toEqual(['Asha', 'Bala 98']);
});

test('search looks through everyone, also those with nothing due', async () => {
  await show(owed());
  const box = host.querySelector('input')!;
  await act(async () => {
    box.value = 'c';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(names()).toEqual(['Clear', 'Credit']);
  await act(async () => {
    box.value = 'zz';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(host.textContent).toContain('No match for “zz”');
});

const bill = (id: string, day: string, due: number, over: Partial<SupplierBill> = {}) =>
  ({
    purchase_bill_id: id,
    bill_no: id,
    business_date: day,
    total_paise: 10000,
    returned_paise: 0,
    allocated_paise: 10000 - due,
    outstanding_paise: due,
    ...over,
  }) as SupplierBill;
const line = (bill: string, n: number) => ({
  purchase_bill_id: bill,
  line_no: n,
  item_name_snapshot: `Item ${n}`,
  unit_name_snapshot: 'Bag',
  qty: '10.500',
  line_total_paise: '1000',
});

test('unpaid bills first, oldest first; then paid ones, newest first', () => {
  const list = [
    bill('paid-old', '2026-01-01', 0),
    bill('due-new', '2026-12-01', 5),
    bill('paid-new', '2026-11-01', 0),
    bill('due-old', '2026-02-01', 5),
  ];
  expect(billOrder(list).map((b) => b.purchase_bill_id)).toEqual([
    'due-old',
    'due-new',
    'paid-new',
    'paid-old',
  ]);
});

test('a carton line names its size, a loose or single-unit line does not', async () => {
  const carton = (n: number, level: number, conv1: number | null) => ({
    ...line('B1', n),
    unit_name_snapshot: level === 1 ? 'CTN' : 'PC',
    unit_level: level,
    conv1_snapshot: conv1,
    qty: '2',
  });
  api.listSupplierBillLines.mockResolvedValue(
    new Map([
      ['B1', [carton(1, 1, 120), carton(2, 1, 144), carton(3, 2, 144), carton(4, 1, null)]],
    ]),
  );
  api.readBillCodes.mockResolvedValue(new Map());
  await show(
    <SupplierBillCards shopId="shop" bills={[bill('B1', '2026-12-01', 4000)]} payments={[]} />,
  );
  await vi.waitFor(() => expect(host.textContent).toContain('Item 1 (2 CTN of 120)'));
  expect(host.textContent).toContain('Item 2 (2 CTN of 144)');
  expect(host.textContent).toContain('Item 3 (2 PC)');
  expect(host.textContent).toContain('Item 4 (2 CTN)');
});

test('a bill shows its items, what is left and only its own posted payments', async () => {
  api.listSupplierBillLines.mockResolvedValue(
    new Map([
      ['B1', Array.from({ length: 10 }, (_, i) => line('B1', i + 1))],
      ['q', []],
    ]),
  );
  api.readBillCodes.mockResolvedValue(new Map([['q', 'PB-7']]));
  const paid = (id: string, status: string, bills: object[]) =>
    ({ id, status, mode: 'upi', business_date: '2026-12-02', bills }) as unknown as SupplierPayment;
  await show(
    <SupplierBillCards
      shopId="shop"
      bills={[bill('B1', '2026-12-01', 4000), bill('q', '2026-12-05', 10000, { bill_no: null })]}
      payments={[
        paid('x', 'POSTED', [
          { purchase_bill_id: 'B1', amount_paise: 6000 },
          { purchase_bill_id: 'other', amount_paise: 77700 },
        ]),
        paid('v', 'VOID', [{ purchase_bill_id: 'B1', amount_paise: 12300 }]),
      ]}
    />,
  );
  await vi.waitFor(() => expect(host.textContent).toContain('Item 1'));
  const [first, quick] = [...host.querySelectorAll('article')];
  expect(first!.textContent).toContain('Partial');
  expect(first!.textContent).toContain('Bal: ₹40.00');
  expect(first!.textContent).toContain('(10.5 Bag)');
  expect(first!.textContent).toContain('₹60.00 UPI');
  expect(first!.textContent).not.toContain('₹777.00');
  expect(first!.textContent).not.toContain('₹123.00');
  expect(first!.textContent).not.toContain('Item 9');
  await act(async () => button('Show all 10 items').click());
  expect(first!.textContent).toContain('Item 10');
  expect(quick!.textContent).toContain('PB-7');
  expect(quick!.textContent).toContain('Credit');
  expect(quick!.textContent).toContain('No items entered on this bill.');
});

test('items that could not be read are said to be missing, never an empty bill', async () => {
  api.listSupplierBillLines.mockRejectedValue(new Error('offline'));
  await show(
    <SupplierBillCards shopId="shop" bills={[bill('B1', '2026-12-01', 1)]} payments={[]} />,
  );
  await vi.waitFor(() => expect(host.textContent).toContain('Trying again…'));
  expect(host.textContent).not.toContain('No items entered');
});
