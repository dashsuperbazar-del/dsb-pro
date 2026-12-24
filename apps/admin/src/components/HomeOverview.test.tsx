// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';

const api = vi.hoisted(() => ({
  getAgingReportV2: vi.fn(),
  getDayBook: vi.fn(),
  getDefaultShopId: vi.fn(),
  getPurchaseRegister: vi.fn(),
  getShopBusinessDate: vi.fn(),
  getSupplierOutstanding: vi.fn(),
  getSupplierPaymentsDue: vi.fn(),
  listParties: vi.fn(),
  listPurchaseHistory: vi.fn(),
  listPurchaseSettlements: vi.fn(),
  listResetPoints: vi.fn(),
}));
vi.mock('@dsb-pro/adapters', async (original) => ({ ...(await original<object>()), ...api }));
vi.mock('./HomeSearch', () => ({ HomeSearch: () => null }));
import { HomeOverview } from './HomeOverview';

const host = document.createElement('div');
document.body.append(host);
const bill = (id: string, over: object = {}) => ({
  id,
  party_id: 'p1',
  bill_code: id.toUpperCase(),
  bill_no: null,
  business_date: '2026-12-21',
  status: 'POSTED',
  total_paise: '100000',
  ...over,
});
const settled = (status: string, outstandingPaise: string) => ({ status, outstandingPaise });
const show = async () => {
  await act(async () => render(<HomeOverview rev={0} onSearch={() => {}} />, host));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
};
const card = (text: string) =>
  [...host.querySelectorAll('.kit-doc')].find((c) => c.textContent?.includes(text));

beforeEach(() => {
  vi.resetAllMocks();
  api.getDefaultShopId.mockResolvedValue('shop');
  api.getShopBusinessDate.mockResolvedValue('2026-12-24');
  api.listResetPoints.mockResolvedValue([]);
  api.getSupplierOutstanding.mockResolvedValue([]);
  api.listParties.mockResolvedValue([{ id: 'p1', name: 'Gupta Traders' }]);
  api.getDayBook.mockResolvedValue([]);
  api.getAgingReportV2.mockResolvedValue({ accounts: [] });
  api.getPurchaseRegister.mockResolvedValue([]);
  api.getSupplierPaymentsDue.mockResolvedValue([]);
  api.listPurchaseHistory.mockResolvedValue([
    bill('a'),
    bill('b'),
    bill('c'),
    bill('d', { status: 'VOID' }),
  ]);
  api.listPurchaseSettlements.mockResolvedValue(
    new Map([
      ['a', settled('unpaid', '100000')],
      ['b', settled('partial', '25000')],
      ['c', settled('settled', '0')],
    ]),
  );
});
afterEach(() => act(() => render(null, host)));

test('recent bills say Credit, Partial or Paid, with a bar and what is due on a part-paid one', async () => {
  await show();
  expect(card('A ·')?.textContent).toContain('Credit');
  expect(card('B ·')?.textContent).toContain('Partial');
  expect(card('B ·')?.textContent).toContain('₹250.00 due');
  expect(card('B ·')?.querySelector<HTMLElement>('.kit-doc-bar > span')?.style.width).toBe('75%');
  expect(card('C ·')?.textContent).toContain('Paid');
  expect(card('C ·')?.querySelector('.kit-doc-bar')).toBeNull();
  expect(card('D ·')?.textContent).toContain('Void');
});
test('bills still show, without a word, when what is paid could not be read', async () => {
  api.listPurchaseSettlements.mockRejectedValue(new Error('offline'));
  await show();
  expect(card('A ·')?.textContent).toContain('₹1,000.00');
  expect(card('A ·')?.querySelector('.kit-badge')).toBeNull();
});
test('payments due show as one red strip that opens to the names', async () => {
  api.getSupplierPaymentsDue.mockResolvedValue([
    {
      scheduleId: 's',
      partyId: 'p1',
      partyName: 'Gupta Traders',
      dueDate: '2026-12-20',
      daysOverdue: 4,
      remainingPaise: '500000',
    },
    {
      scheduleId: 't',
      partyId: 'p2',
      partyName: 'Sharma',
      dueDate: '2026-12-24',
      daysOverdue: 0,
      remainingPaise: null,
    },
  ]);
  await show();
  const strip = host.querySelector<HTMLButtonElement>('.home-due > button')!;
  expect(strip.textContent).toContain('Payment due (2)');
  expect(host.textContent).not.toContain('4 days late');
  await act(async () => strip.click());
  expect(strip.getAttribute('aria-expanded')).toBe('true');
  expect(host.querySelector('.home-due')?.textContent).toContain('Gupta Traders · 4 days late');
  expect(host.querySelector('.home-due')?.textContent).toContain('₹5,000.00');
  expect(host.querySelector('.home-due')?.textContent).toContain('Sharma · due today');
});
test('no strip when nothing is due', async () => {
  await show();
  expect(host.querySelector('.home-due')).toBeNull();
});
test('this month by party adds the bills up, biggest first', async () => {
  api.getPurchaseRegister.mockResolvedValue([
    { party_name: 'Gupta Traders', total_paise: 100000, status: 'POSTED' },
    { party_name: 'Sharma', total_paise: 300000, status: 'POSTED' },
    { party_name: 'Gupta Traders', total_paise: 50000, status: 'POSTED' },
  ]);
  await show();
  expect(api.getPurchaseRegister).toHaveBeenCalledWith('shop', '2026-12-01', '2026-12-24');
  expect(host.querySelector('[data-testid="month-by-party"]')?.textContent).toBe(
    'Sharma₹3,000.00Gupta Traders₹1,500.00',
  );
});
test('Tools holds what used to crowd the title: Quick Bill, Calculator, Price Desk and Search', async () => {
  await show();
  const tools = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Tools'))!;
  await act(async () => tools.click());
  const links = [...host.querySelectorAll('nav[aria-label="Tools"] a')].map((a) => a.textContent);
  for (const want of ['Quick Bill', 'Calculator', 'Items Price Desk', 'Search', 'Sync'])
    expect(links.some((l) => l?.includes(want))).toBe(true);
});
