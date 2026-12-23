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
});
afterEach(() => {
  act(() => render(null, host));
  host.remove();
});

// 23 Dec: the screen never shows its date, so a page left open overnight posted yesterday's in silence.
test('a stock count is dated on posting; a retry keeps the date it was first sent with', async () => {
  api.getShopBusinessDate.mockResolvedValue('2026-12-22');
  api.postStockCountOutcome.mockResolvedValue({ kind: 'unknown', message: 'no answer' });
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
  const dates = () => api.postStockCountOutcome.mock.calls.map((c) => c[0].businessDate);
  api.getShopBusinessDate.mockResolvedValue('2026-12-23');
  await act(async () => counted.form!.requestSubmit());
  await vi.waitFor(() => expect(dates()).toEqual(['2026-12-23']));
  await vi.waitFor(() => expect(host.textContent).toContain('Not confirmed'));
  api.getShopBusinessDate.mockResolvedValue('2026-12-24');
  await act(async () => counted.form!.requestSubmit());
  await vi.waitFor(() => expect(dates()).toEqual(['2026-12-23', '2026-12-23']));
});
