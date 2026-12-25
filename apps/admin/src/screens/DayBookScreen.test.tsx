// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const api = vi.hoisted(() => ({
  getDefaultShopId: vi.fn(),
  getShopBusinessDate: vi.fn(),
  getDayBook: vi.fn(),
  getDayEntries: vi.fn(),
  getProfitReport: vi.fn(),
  getExpensesByCategory: vi.fn(),
}));
vi.mock('@dsb-pro/adapters', async (real) => ({ ...(await real<object>()), ...api }));
import { DayBookScreen, ProfitScreen } from './DayBookScreen';

let host: HTMLElement;
const show = async (page: preact.ComponentChild) => {
  await act(async () => render(page, host));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
};
const section = (label: string) => host.querySelector(`section[aria-label="${label}"]`)!;
const totals = {
  business_date: '2026-12-24',
  sales_paise: 91400,
  purchases_paise: 356000,
  receipts_paise: 100000,
  payments_paise: 400000,
  expenses_paise: 91000,
  net_cashflow_paise: -391000,
};
const entry = (id: string, who: string | null, note: string, paise: string, kind = 'bill') => ({
  id,
  who,
  note,
  paise,
  kind,
});
beforeEach(() => {
  vi.resetAllMocks();
  document.body.innerHTML = '<div id="app"></div>';
  host = document.getElementById('app')!;
  api.getDefaultShopId.mockResolvedValue('shop');
  api.getShopBusinessDate.mockResolvedValue('2026-12-24');
  api.getDayBook.mockResolvedValue([totals]);
});
afterEach(() => render(null, host));

test("Day Book lists the day's records under the totals, each opening its own page", async () => {
  api.getDayEntries.mockResolvedValue({
    bills: [
      entry('b/1', 'Maa Tarini', 'B-4', '356000'),
      entry('r1', null, 'PR-1', '-500', 'return'),
    ],
    sales: [entry('s1', null, 'INV-3', '9000', 'sale')],
    paid: [],
    received: [entry('p1', 'Hotel', 'UPI', '-100', 'refund')],
    expenses: [entry('e1', 'Tea', 'CASH', '6000', 'expense')],
    cut: false,
  });
  await show(<DayBookScreen />);
  expect(api.getDayEntries).toHaveBeenCalledWith('shop', '2026-12-24');
  const bills = section('Purchase bills');
  expect(bills.textContent).toContain('Maa TariniB-4₹3,560.00');
  expect(bills.textContent).toContain('No supplierReturn · PR-1−₹5.00');
  const links = (s: string) =>
    [...section(s).querySelectorAll('a')].map((a) => a.getAttribute('href'));
  expect(links('Purchase bills')).toEqual(['/purchases?bill=b%2F1', '/returns']);
  expect(links('Sale invoices')).toEqual(['/sales-history?sale=s1']);
  expect(section('Sale invoices').textContent).toContain('Walk-inINV-3₹90.00');
  expect(section('Payments out (to suppliers)').textContent).toContain('No payments to suppliers');
  expect(section('Payments in (from customers)').textContent).toContain('Refund · UPI−₹1.00');
  expect(section('Expenses').textContent).toContain('Tea');
  expect(host.textContent).not.toContain('Only the newest');
});

test('lists that cannot be read leave the totals up; a cut list says so', async () => {
  api.getDayEntries.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await show(<DayBookScreen />);
  expect(host.textContent).toContain('₹3,560.00');
  await vi.waitFor(() => expect(host.querySelectorAll('[role=alert]')).toHaveLength(1));
  expect(host.querySelector('[data-testid=day-lists]')).toBeNull();
  render(null, host);
  const none = { bills: [], sales: [], paid: [], received: [], expenses: [] };
  api.getDayEntries.mockResolvedValue({ ...none, cut: true });
  await show(<DayBookScreen />);
  expect(host.textContent).toContain('Only the newest 300 of a list are shown.');
});

test('Profit shows the net margin of costed sales, expenses by category and the top items', async () => {
  api.getProfitReport.mockResolvedValue({
    summary: {
      netRevenuePaise: '500000',
      costedRevenuePaise: '400000',
      costOfGoodsPaise: '300000',
      grossProfitPaise: '100000',
      stockLossPaise: '0',
      stockLossUnknownQty: '0',
      profitAfterLossPaise: '100000',
      unknownCostItemCount: 1,
    },
    items: Array.from({ length: 12 }, (_, i) => ({
      itemId: `i${i}`,
      name: `Item ${i}`,
      netRevenuePaise: '1000',
    })),
  });
  api.getExpensesByCategory.mockResolvedValue([
    ['Electricity', '85000'],
    ['Tea', '6000'],
  ]);
  await show(<ProfitScreen />);
  expect(api.getExpensesByCategory).toHaveBeenCalledWith('shop', '2026-12-01', '2026-12-24');
  // (1,000 gross − 910 expenses) of 4,000 costed sales.
  expect(host.textContent).toContain('Expenses₹910.00');
  expect(host.textContent).toContain('₹90.00Net margin: 2.3% of the sales whose cost is known');
  expect(section('Expenses breakdown').textContent).toContain('Electricity₹850.00');
  expect(section('Top selling items').querySelectorAll('p')).toHaveLength(10);
});

test('Profit: what was lost from the shelf is taken off the net profit', async () => {
  api.getProfitReport.mockResolvedValue({
    summary: {
      netRevenuePaise: '500000',
      costedRevenuePaise: '500000',
      costOfGoodsPaise: '400000',
      grossProfitPaise: '100000',
      stockLossPaise: '1200',
      stockLossUnknownQty: '0.000000',
      profitAfterLossPaise: '98800',
      unknownCostItemCount: 0,
    },
    items: [],
  });
  api.getExpensesByCategory.mockResolvedValue([['Tea', '8800']]);
  await show(<ProfitScreen />);
  expect(host.textContent).toContain('Stock loss₹12.00');
  expect(host.textContent).toContain('Net Profit₹900.00');
});
