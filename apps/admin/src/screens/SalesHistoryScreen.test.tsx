// @vitest-environment jsdom
// The invoice opens over the list: what goes wrong there is said there, and what is due is always read now.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import type { ReceiptDoc } from '../lib/shareImage';

const api = vi.hoisted(() => ({
  getDefaultShopId: vi.fn(async () => 'shop'),
  getShopBusinessDate: vi.fn(async () => '2026-12-24'),
  getSession: vi.fn(async () => ({ user: { id: 'u' } })),
  getCurrentMembership: vi.fn(async () => ({ tenantId: 't', role: 'owner', shopIds: ['shop'] })),
  onAuthStateChange: vi.fn(),
  getShopDayReconciliation: vi.fn(async () => null),
  getDayBook: vi.fn(async () => []),
  getAgingReportV2: vi.fn(async () => ({ accounts: [], totals: {} })),
  listCustomers: vi.fn(async () => [
    { id: 'a', name: 'Asha', phone: null },
    { id: 'b', name: 'Bina', phone: null },
  ]),
  listRecentSales: vi.fn(),
  listOpenRemarks: vi.fn(async () => []),
  listDocumentRemarks: vi.fn(async () => []),
  listSaleDues: vi.fn(),
  getSaleReceipt: vi.fn(),
  voidSale: vi.fn(),
  getShopSettings: vi.fn(async () => ({ name: 'Shop' })),
  getShopContact: vi.fn(async () => ({ phone: '', receiptFooter: '' })),
}));
const shared = vi.hoisted(() => ({ doc: null as unknown }));
vi.mock('@dsb-pro/adapters', async (original) => ({ ...(await original<object>()), ...api }));
vi.mock('../lib/shareImage', async (original) => ({
  ...(await original<object>()),
  shareReceiptImage: vi.fn(async (doc: unknown) => ((shared.doc = doc), 'shared')),
}));
const { SalesHistoryScreen } = await import('./SalesHistoryScreen');

const sale = (id: string, customer: string) => ({
  id: `s-${id}`,
  doc_no: `INV-${id}`,
  bill_code: null,
  business_date: '2026-12-24',
  customer_id: customer,
  status: 'FINALIZED',
  invoice_type: 'gst_included',
  subtotal_paise: 10000,
  tax_paise: 0,
  discount_paise: 0,
  round_off_paise: 0,
  total_paise: 10000,
});
const receipt = (id: string, customer: string) => ({
  invoice: sale(id, customer),
  lines: [],
  payments: [],
});
const host = document.createElement('div');
const settle = () => act(async () => new Promise((r) => setTimeout(r, 5)));
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent!.includes(text))!;
const tap = async (text: string) => {
  await act(async () => button(text).click());
  await settle();
};
const sheet = () => host.querySelector('[aria-label="Invoice detail"]');
beforeEach(async () => {
  document.body.append(host);
  vi.clearAllMocks();
  shared.doc = null;
  vi.stubGlobal('confirm', () => true);
  api.listRecentSales.mockResolvedValue([sale('1', 'a'), sale('2', 'b')]);
  api.listSaleDues.mockImplementation(
    async (ids: string[]) => new Map(ids.map((i) => [i, '4000'])),
  );
  api.getSaleReceipt.mockImplementation(async (id: string) =>
    id === 's-1' ? receipt('1', 'a') : receipt('2', 'b'),
  );
  await act(async () => render(<SalesHistoryScreen />, host));
  await vi.waitFor(() => expect(button('INV-1')).toBeTruthy());
  await settle();
});
afterEach(async () => {
  await act(async () => render(null, host));
  host.remove();
  vi.unstubAllGlobals();
});

test('a refused void is said on the invoice, which stays open', async () => {
  await tap('INV-1');
  api.voidSale.mockRejectedValue(new Error('void posted returns before voiding the sale'));
  await tap('Void sale');
  expect(api.voidSale).toHaveBeenCalledTimes(1);
  expect(sheet()!.querySelector('[role="alert"]')!.textContent).toContain('void posted returns');
  expect(host.querySelectorAll('[role="alert"]')).toHaveLength(1);
});

test('the last invoice tapped is the one that opens, whichever answer comes first', async () => {
  let slow!: (v: unknown) => void;
  api.getSaleReceipt.mockImplementationOnce(() => new Promise((r) => (slow = r)));
  await tap('INV-1');
  await tap('INV-2');
  expect(sheet()!.textContent).toContain('Invoice INV-2');
  await act(async () => slow(receipt('1', 'a')));
  await settle();
  expect(sheet()!.textContent).toContain('Invoice INV-2');
});

test('money taken on another phone counts: due is read again on opening and for the image', async () => {
  expect(button('INV-1').textContent).toContain('₹40.00 due');
  api.listSaleDues.mockImplementation(
    async (ids: string[]) => new Map(ids.map((i) => [i, '1500'])),
  );
  await tap('INV-1');
  expect(host.querySelector('[data-testid="sale-receivable"]')!.textContent).toBe(
    'Receivable₹15.00',
  );
  api.listSaleDues.mockImplementation(async (ids: string[]) => new Map(ids.map((i) => [i, '0'])));
  await tap('WhatsApp');
  await vi.waitFor(() => expect(shared.doc).toBeTruthy());
  const totals = (shared.doc as ReceiptDoc).totals.map((t) => t.left);
  // No money is on the invoice itself: a return or a later payment settled it.
  expect(totals.at(-1)).toBe('Nothing due');
  expect(totals).not.toContain('Balance due');
  // The page says what the customer was told.
  expect(host.querySelector('[data-testid="sale-receivable"]')!.textContent).toBe(
    'Nothing due₹0.00',
  );
});

test('an invoice voided on another phone goes out as void', async () => {
  await tap('INV-1');
  const now = receipt('1', 'a');
  api.getSaleReceipt.mockResolvedValue({ ...now, invoice: { ...now.invoice, status: 'VOID' } });
  await tap('WhatsApp');
  await vi.waitFor(() => expect(shared.doc).toBeTruthy());
  expect((shared.doc as ReceiptDoc).title).toContain('VOID');
  expect(sheet()!.textContent).not.toContain('Void sale');
});

test('a due that could not be read again is not shown as if it were known', async () => {
  api.listSaleDues.mockRejectedValue(new Error('no connection'));
  await tap('INV-1');
  expect(host.querySelector('[data-testid="sale-receivable"]')).toBeNull();
  expect(sheet()!.textContent).toContain('What is due could not be read. Open the invoice again.');
  expect(sheet()!.textContent).not.toContain('Record Payment');
});

test("the list's late answer does not replace what was read on opening", async () => {
  let late!: (v: Map<string, string>) => void;
  api.listSaleDues.mockImplementationOnce(() => new Promise((r) => (late = r)));
  await act(async () => render(null, host));
  await act(async () => render(<SalesHistoryScreen />, host));
  await vi.waitFor(() => expect(button('INV-1')).toBeTruthy());
  await settle();
  api.listSaleDues.mockImplementation(async (ids: string[]) => new Map(ids.map((i) => [i, '0'])));
  await tap('INV-1');
  const due = () => host.querySelector('[data-testid="sale-receivable"]')!.textContent;
  expect(due()).toContain('₹0.00');
  await act(async () =>
    late(
      new Map([
        ['s-1', '4000'],
        ['s-2', '700'],
      ]),
    ),
  );
  await settle();
  expect(due()).toContain('₹0.00');
  expect(button('INV-2').textContent).toContain('₹7.00 due'); // the others still get theirs
});

test('without an answer on what is due, no image goes to the customer', async () => {
  await tap('INV-1');
  api.listSaleDues.mockRejectedValue(new Error('no connection'));
  await tap('WhatsApp');
  expect(shared.doc).toBeNull();
  expect(sheet()!.textContent).toContain('The image could not be shared: no connection');
});
