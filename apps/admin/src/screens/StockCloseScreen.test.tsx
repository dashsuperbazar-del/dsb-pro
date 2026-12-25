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
  await vi.waitFor(() => expect(api.postStockCloseOutcome).toHaveBeenCalled());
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
  await vi.waitFor(() => expect(api.postStockCloseOutcome).toHaveBeenCalled());
  expect(
    api.postStockCloseOutcome.mock.calls[0][0].lines.map((l: { item_id: string }) => l.item_id),
  ).toEqual(['salt', 'tea']);
});

test('audit, 22 Dec: counts survive the screen being closed, and are gone once posted', async () => {
  await act(async () => render(<StockCloseScreen />, host));
  await vi.waitFor(() => expect(input('Counted Prime Salt 1kg')).toBeTruthy());
  await type(input('Counted Prime Salt 1kg'), '20');
  await act(async () => render(null, host)); // at once, before the save timer
  await act(async () => render(<StockCloseScreen />, host));
  await vi.waitFor(() => expect(input('Counted Prime Salt 1kg')?.value).toBe('20'));
  expect(host.textContent).toContain('Sold 30 Pkt');
  api.postStockCloseOutcome.mockResolvedValueOnce({
    kind: 'committed',
    value: { saleInvoiceId: 's' },
  });
  await act(async () => postButton().click());
  await vi.waitFor(() => expect(host.textContent).toContain('Stock close posted'));
  await act(async () => render(null, host));
  await act(async () => render(<StockCloseScreen />, host));
  await vi.waitFor(() => expect(input('Counted Prime Salt 1kg')).toBeTruthy());
  expect(input('Counted Prime Salt 1kg').value).toBe('');
});
test('audit, 22 Dec: a purchase posted after the count is never recorded as sold', async () => {
  await act(async () => render(<StockCloseScreen />, host));
  await vi.waitFor(() => expect(input('Counted Tea 250g')).toBeTruthy());
  await type(input('Counted Tea 250g'), '5');
  await act(async () => render(null, host));
  // 50 more arrive on a bill before the owner comes back to the screen.
  api.listStock.mockResolvedValue([
    { item_id: 'salt', qty_base: 50 },
    { item_id: 'tea', qty_base: 55 },
  ]);
  await act(async () => render(<StockCloseScreen />, host));
  await vi.waitFor(() =>
    expect(host.textContent).toContain('Stock was 5 when you counted, now 55'),
  );
  expect(host.textContent).not.toContain('Sold 50');
  expect(postButton().disabled).toBe(true);
  // Counted with the new goods on the shelf: 55, nothing sold.
  await type(input('Counted Tea 250g'), '55');
  expect(host.textContent).toContain('No change');
  expect(postButton().disabled).toBe(false);
});

const button = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent?.startsWith(text))!;
const open = async () => {
  await act(async () => render(<StockCloseScreen />, host));
  await vi.waitFor(() => expect(input('Counted Prime Salt 1kg')).toBeTruthy());
};
const posted = { kind: 'committed', value: { stockCountId: 'c', saleInvoiceId: 's' } };

test('review: counts posted while the screen was being left never come back as unposted', async () => {
  await open();
  await type(input('Counted Prime Salt 1kg'), '20');
  let answer!: (v: unknown) => void;
  api.postStockCloseOutcome.mockReturnValueOnce(new Promise((r) => (answer = r)));
  await act(async () => postButton().click());
  await vi.waitFor(() => expect(api.postStockCloseOutcome).toHaveBeenCalledTimes(1));
  await act(async () => render(null, host));
  await act(async () => answer(posted));
  await open();
  expect(input('Counted Prime Salt 1kg').value).toBe('');
});
test('review: a retry after reopening clears the posted counts, even when the list cannot load', async () => {
  await open();
  await type(input('Counted Prime Salt 1kg'), '20');
  api.postStockCloseOutcome.mockResolvedValueOnce({ kind: 'unknown', message: 'no answer' });
  await act(async () => postButton().click());
  await vi.waitFor(() => expect(button('Retry stock close')).toBeTruthy());
  await act(async () => render(null, host));
  api.listItems.mockRejectedValueOnce(new Error('offline'));
  await act(async () => render(<StockCloseScreen />, host));
  await vi.waitFor(() => expect(button('Retry stock close')).toBeTruthy());
  api.postStockCloseOutcome.mockResolvedValueOnce(posted);
  await act(async () => button('Retry stock close').click());
  // What was sent, not what this freshly opened screen shows.
  await vi.waitFor(() => expect(host.textContent).toContain('sales ₹300.00 recorded'));
  // And the list it loads afterwards is a normal one: new counts are kept.
  await vi.waitFor(() => expect(input('Counted Tea 250g')).toBeTruthy());
  expect(input('Counted Prime Salt 1kg').value).toBe('');
  await type(input('Counted Tea 250g'), '4');
  await act(async () => render(null, host));
  await open();
  expect(input('Counted Tea 250g').value).toBe('4');
  expect(input('Counted Prime Salt 1kg').value).toBe('');
});
test('review: a second window left open does not write posted counts back', async () => {
  await open();
  await type(input('Counted Prime Salt 1kg'), '20');
  await act(async () => void window.dispatchEvent(new Event('pagehide')));
  localStorage.removeItem('dsb-stock-close-draft:shop'); // posted from the first window
  await act(async () => void window.dispatchEvent(new Event('pagehide')));
  await act(async () => render(null, host));
  await open();
  expect(input('Counted Prime Salt 1kg').value).toBe('');
});
test('review: a count is held back when stock moved and came back to the same figure', async () => {
  const at = (salt: number) => [
    { item_id: 'salt', qty_base: 50, updated_at: salt },
    { item_id: 'tea', qty_base: 5, updated_at: 1 },
  ];
  api.listStock.mockResolvedValue(at(1));
  await open();
  await type(input('Counted Prime Salt 1kg'), '20');
  // Closed on another phone and bought again while this screen stayed open: 50 once more.
  api.listStock.mockResolvedValue(at(2));
  await act(async () => postButton().click());
  await vi.waitFor(() => expect(host.textContent).toContain('it is 50 again'));
  expect(api.postStockCloseOutcome).not.toHaveBeenCalled();
  expect(postButton().disabled).toBe(true);
  // Keeping the old count says what it records.
  expect(button('Keep 20').textContent).toBe('Keep 20: records 30 as sold');
  await act(async () => button('Keep 20').click());
  expect(postButton().disabled).toBe(false);
});
test('review: ₹ typed for an earlier stock figure is dropped when the item is counted again', async () => {
  await open();
  await type(input('Counted Prime Salt 1kg'), '20');
  await type(input('Amount Prime Salt 1kg'), '450');
  await act(async () => render(null, host));
  api.listStock.mockResolvedValue([{ item_id: 'salt', qty_base: 80 }]);
  await open();
  await type(input('Counted Prime Salt 1kg'), '70');
  expect(input('Amount Prime Salt 1kg').value).toBe('');
  expect(input('Amount Prime Salt 1kg').placeholder).toBe('100.00');
});
test('review: damaged goods typed without a count block posting instead of being dropped', async () => {
  await open();
  await type(input('Counted Prime Salt 1kg'), '20');
  await type(input('Damaged Tea 250g'), '2');
  expect(host.textContent).toContain('Type the count for: Tea 250g');
  expect(postButton().disabled).toBe(true);
  await type(input('Damaged Tea 250g'), '');
  expect(postButton().disabled).toBe(false);
});
test('review: old counts show their age and can be cleared', async () => {
  await open();
  await type(input('Counted Prime Salt 1kg'), '20');
  expect(host.querySelector('[data-testid="draft-age"]')?.textContent).toContain(
    'Counts not posted yet',
  );
  await act(async () => button('Clear all').click());
  expect(input('Counted Prime Salt 1kg').value).toBe('');
  await act(async () => render(null, host));
  await open();
  expect(input('Counted Prime Salt 1kg').value).toBe('');
});
test('review: a count of an item corrected since is said and blocks posting, never left out in silence', async () => {
  await open();
  await type(input('Counted Prime Salt 1kg'), '20');
  await type(input('Counted Tea 250g'), '4');
  await act(async () => render(null, host));
  // Tea was corrected on another screen: a new item took its place.
  const list = await api.listItems();
  api.listItems.mockResolvedValue(
    list.map((i: { id: string }) => (i.id === 'tea' ? { ...i, id: 'tea2' } : i)),
  );
  await open();
  expect(host.textContent).toContain(
    'Changed, archived or put in a billing group after you counted: Tea 250g (4).',
  );
  expect(postButton().disabled).toBe(true);
  await act(async () => button('Remove').click());
  expect(host.textContent).not.toContain('Changed or archived');
  expect(input('Counted Prime Salt 1kg').value).toBe('20');
});

test('items of a billing group are not counted here: their bills would be sold twice', async () => {
  const [salt, tea] = await api.listItems();
  api.listItems.mockResolvedValue([
    { ...salt, id: 'g', name: 'Tea group', is_group: true },
    salt,
    { ...tea, group_id: 'g' },
    { ...tea, id: 'left', name: 'Green tea', group_id: null, left_group_id: 'g' },
  ]);
  await act(async () => render(<StockCloseScreen />, host));
  await vi.waitFor(() => expect(input('Counted Prime Salt 1kg')).toBeTruthy());
  expect(input('Counted Tea 250g')).toBeNull();
  expect(input('Counted Tea group')).toBeNull();
  expect(input('Counted Green tea')).toBeNull();
  expect(host.textContent).toContain(
    '2 items are billed in a group, or left one, and counted in Stock Manager',
  );
});
