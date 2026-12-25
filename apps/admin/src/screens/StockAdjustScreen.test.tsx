// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { StockAdjustScreen } from './StockAdjustScreen';

const api = vi.hoisted(() => ({
  getDefaultShopId: vi.fn(async () => 'shop'),
  getShopBusinessDate: vi.fn(),
  listItems: vi.fn(async () => [{ id: 'i1', name: 'Tea', unit1_name: 'pc' }]),
  listStock: vi.fn(async () => [{ item_id: 'i1', qty_base: 5 }]),
  postStockCountOutcome: vi.fn(),
}));
vi.mock('@dsb-pro/adapters', () => api);
vi.mock('../lib/offlineSync', () => ({ getOfflineBusinessDate: vi.fn(async () => null) }));

const host = document.createElement('div');
beforeEach(() => {
  document.body.append(host);
  localStorage.clear();
  api.postStockCountOutcome.mockReset();
});
afterEach(() => {
  act(() => render(null, host));
  host.remove();
});

async function openAndCount() {
  await act(async () => render(<StockAdjustScreen />, host));
  await vi.waitFor(() => expect(host.querySelector('option[value="i1"]')).not.toBeNull());
  const item = host.querySelector('option[value="i1"]')!.closest('select')!;
  await act(async () => {
    item.value = 'i1';
    item.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const counted = host.querySelector<HTMLInputElement>('form input')!;
  await act(async () => {
    counted.value = '4';
    counted.dispatchEvent(new Event('input', { bubbles: true }));
  });
  return counted;
}
const dates = () => api.postStockCountOutcome.mock.calls.map((c) => c[0].businessDate);
// 23 Dec: the screen never shows its date, so a page left open overnight posted yesterday's in silence.
test('a stock count is dated on posting; a retry keeps the date it was first sent with', async () => {
  api.getShopBusinessDate.mockResolvedValue('2026-12-22');
  api.postStockCountOutcome.mockResolvedValue({ kind: 'unknown', message: 'no answer' });
  const counted = await openAndCount();
  api.getShopBusinessDate.mockResolvedValue('2026-12-23');
  await act(async () => counted.form!.requestSubmit());
  await vi.waitFor(() => expect(dates()).toEqual(['2026-12-23']));
  await vi.waitFor(() => expect(host.textContent).toContain('Not confirmed'));
  api.getShopBusinessDate.mockResolvedValue('2026-12-24');
  await act(async () => counted.form!.requestSubmit());
  await vi.waitFor(() => expect(dates()).toEqual(['2026-12-23', '2026-12-23']));
});

test('a count posted when the date cannot be asked is never dated before the phone’s day', async () => {
  api.getShopBusinessDate.mockResolvedValue('2020-01-02');
  api.postStockCountOutcome.mockResolvedValue({ kind: 'unknown', message: 'no answer' });
  const counted = await openAndCount();
  api.getShopBusinessDate.mockRejectedValue(new TypeError('Failed to fetch'));
  await act(async () => counted.form!.requestSubmit());
  await vi.waitFor(() => expect(dates()).toHaveLength(1));
  expect(dates()[0]! > '2026-01-01').toBe(true);
});

test.each([
  ['in a billing group', { group_id: 'g' }],
  ['that left one and was not counted since', { group_id: null, left_group_id: 'g' }],
])('of an item %s only what was seen lost is taken off, never what is left', async (_, link) => {
  api.getShopBusinessDate.mockResolvedValue('2026-12-22');
  api.listItems.mockResolvedValue([
    { id: 'g', name: 'Biscuits 5', is_group: true },
    { id: 'i1', name: 'Butter', ...link },
  ] as never);
  api.postStockCountOutcome.mockResolvedValue({ kind: 'unknown', message: 'no answer' });
  const counted = await openAndCount();
  expect(host.querySelector('option[value="g"]')).toBeNull(); // a group has no stock to adjust
  const reasons = [...host.querySelectorAll('option')].map((o) => o.textContent);
  expect(reasons).not.toContain('physical count');
  expect(reasons).not.toContain('found extra');
  expect(host.textContent).toContain('Billed as Biscuits 5');
  expect(host.textContent).toContain('How many to take off');
  await act(async () => {
    counted.value = '0';
    counted.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => counted.form!.requestSubmit());
  expect(host.textContent).toContain('Enter how many to take off.');
  expect(api.postStockCountOutcome).not.toHaveBeenCalled();
  await act(async () => {
    counted.value = '4';
    counted.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => counted.form!.requestSubmit());
  await vi.waitFor(() => expect(api.postStockCountOutcome).toHaveBeenCalled());
  expect(api.postStockCountOutcome.mock.calls[0]![0].lines).toEqual([
    { item_id: 'i1', taken_off: 4, reason: 'damaged' },
  ]);
  // The retry shows and sends the reason it was first sent with.
  await vi.waitFor(() => expect(host.textContent).toContain('Not confirmed'));
  await act(async () => counted.form!.requestSubmit());
  await vi.waitFor(() => expect(api.postStockCountOutcome).toHaveBeenCalledTimes(2));
  const [first, again] = api.postStockCountOutcome.mock.calls.map((c) => c[0]);
  expect(again).toEqual(first);
});
