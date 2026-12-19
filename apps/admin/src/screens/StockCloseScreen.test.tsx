// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { StockCloseScreen } from './StockCloseScreen';

const api = vi.hoisted(() => ({
  getDefaultShopId: vi.fn().mockResolvedValue('shop'),
  getShopBusinessDate: vi.fn().mockResolvedValue('2026-12-19'),
  listItems: vi.fn(),
  listStock: vi.fn(),
  listAllCurrentPrices: vi.fn(),
  postStockCloseOutcome: vi.fn(),
}));
vi.mock('@dsb-pro/adapters', () => api);

let host: HTMLDivElement;
beforeEach(() => {
  localStorage.clear();
  host = document.createElement('div');
  document.body.appendChild(host);
  api.listItems.mockResolvedValue([
    {
      id: 'salt',
      name: 'Prime Salt 1kg',
      unit1: 'Bag',
      unit2: 'Pkt',
      unit3: null,
      conv1: 25,
      conv2: null,
    },
    {
      id: 'tea',
      name: 'Tea 250g',
      unit1: 'pkt',
      unit2: null,
      unit3: null,
      conv1: null,
      conv2: null,
    },
  ]);
  api.listStock.mockResolvedValue([
    { item_id: 'salt', qty_base: 50 },
    { item_id: 'tea', qty_base: 5 },
  ]);
  api.listAllCurrentPrices.mockResolvedValue([
    { item_id: 'salt', kind: 'retail', unit_level: 2, price_paise: 1000 },
  ]);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  render(null, host);
  host.remove();
  vi.restoreAllMocks();
});
const input = (label: string) =>
  host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
async function type(el: HTMLInputElement, v: string) {
  await act(async () => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const postButton = () =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === 'Post stock close')!;

test('owner, 19 Dec: count → sold at estimated retail, found stock, takings check, one retry-safe post', async () => {
  await act(async () => render(<StockCloseScreen />, host));
  await vi.waitFor(() => expect(input('Counted Prime Salt 1kg')).toBeTruthy());
  await type(input('Counted Prime Salt 1kg'), '20');
  expect(host.textContent).toContain('Sold 30 Pkt');
  expect(input('Amount Prime Salt 1kg').placeholder).toBe('300.00');
  await type(input('Counted Tea 250g'), '7');
  expect(host.textContent).toContain('Found 2 (missing purchase?)');
  expect(host.textContent).toContain('sales ₹300.00 (some estimated)');
  await type(host.querySelector<HTMLInputElement>('.close-summary input[type="number"]')!, '250');
  expect(host.querySelector('[data-testid="takings-gap"]')!.textContent).toContain(
    '₹50.00 above your takings (20%)',
  );

  api.postStockCloseOutcome.mockResolvedValueOnce({ kind: 'unknown', message: 'offline' });
  await act(async () => postButton().click());
  const sent = api.postStockCloseOutcome.mock.calls[0][0];
  expect(sent.lines).toEqual([
    {
      item_id: 'salt',
      expected_base: 50,
      counted_base: 20,
      damaged_base: 0,
      amount_paise: 30000,
      estimated: true,
    },
    {
      item_id: 'tea',
      expected_base: 5,
      counted_base: 7,
      damaged_base: 0,
      amount_paise: 0,
      estimated: true,
    },
  ]);
  // No answer: only Retry is offered, with the same request id.
  const retry = [...host.querySelectorAll('button')].find(
    (b) => b.textContent === 'Retry stock close',
  )!;
  api.postStockCloseOutcome.mockResolvedValueOnce({
    kind: 'committed',
    value: { stockCountId: 'c1', saleInvoiceId: 's1' },
  });
  await act(async () => retry.click());
  expect(api.postStockCloseOutcome.mock.calls[1][0].clientId).toBe(sent.clientId);
  await vi.waitFor(() => expect(host.textContent).toContain('Stock close posted for 2026-12-19'));
});

test('an item sold with no retail price needs a typed amount; a moved stock figure asks for a recount', async () => {
  await act(async () => render(<StockCloseScreen />, host));
  await vi.waitFor(() => expect(input('Counted Tea 250g')).toBeTruthy());
  await type(input('Counted Tea 250g'), '3');
  expect(host.textContent).toContain('Type the ₹ sold for: Tea 250g');
  expect(postButton().disabled).toBe(true);
  await type(input('Amount Tea 250g'), '100');
  expect(postButton().disabled).toBe(false);
  api.postStockCloseOutcome.mockResolvedValueOnce({
    kind: 'rejected',
    code: 'P0001',
    message: 'DSB_STOCK_CHANGED: stock changed since the count was shown',
  });
  await act(async () => postButton().click());
  await vi.waitFor(() =>
    expect(host.textContent).toContain('Stock changed while you were counting'),
  );
  expect(api.postStockCloseOutcome.mock.calls[0][0].lines[0].amount_paise).toBe(10000);
});

test('review: searching only narrows the view; every entered count is still posted', async () => {
  await act(async () => render(<StockCloseScreen />, host));
  await vi.waitFor(() => expect(input('Counted Prime Salt 1kg')).toBeTruthy());
  await type(input('Counted Prime Salt 1kg'), '20');
  await type(host.querySelector<HTMLInputElement>('input[type="search"]')!, 'tea');
  expect(input('Counted Prime Salt 1kg')).toBeNull();
  await type(input('Counted Tea 250g'), '5');
  expect(host.textContent).toContain('2 items counted');
  api.postStockCloseOutcome.mockResolvedValueOnce({
    kind: 'committed',
    value: { stockCountId: 'c', saleInvoiceId: 's' },
  });
  await act(async () => postButton().click());
  expect(
    api.postStockCloseOutcome.mock.calls[0][0].lines.map((l: { item_id: string }) => l.item_id),
  ).toEqual(['salt', 'tea']);
});
