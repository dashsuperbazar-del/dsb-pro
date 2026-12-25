// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { ReturnsScreen } from './ReturnsScreen';

const api = vi.hoisted(() => ({
  getShopBusinessDate: vi.fn(),
  listRecentReturns: vi.fn(),
}));
vi.mock('@dsb-pro/adapters', () => api);
const offline = vi.hoisted(() => ({
  getOfflineRuntimeIdentity: vi.fn(() => ({ shopId: 'shop' })),
  getOfflineBusinessDate: vi.fn(async () => '2026-10-20'),
  getOfflineReturnSources: vi.fn(async () => []),
  getOfflineReturnLines: vi.fn(async () => []),
  listOfflineReturns: vi.fn(async () => []),
  postReturnResilient: vi.fn(),
  refreshOfflineReturnSources: vi.fn(async () => undefined),
  recordLocalReturnVoid: vi.fn(async () => undefined),
  voidReturnResilient: vi.fn(),
  hasPendingReturnVoid: vi.fn(async () => false),
  waitForOfflineRuntime: vi.fn(async () => undefined),
}));
vi.mock('../lib/offlineSync', () => offline);

const host = document.createElement('div');
const row = (id: string, total: number, roundOff: number) => ({
  id,
  doc_no: id,
  business_date: '2026-10-20',
  status: 'POSTED',
  total_paise: total,
  round_off_paise: roundOff,
  created_at: '2026-10-20T10:00:00Z',
  return_type: 'PURCHASE',
});
beforeEach(() => {
  document.body.append(host);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});
afterEach(() => {
  act(() => render(null, host));
  host.remove();
  vi.restoreAllMocks();
});

test('a purchase return that completes a rounded bill shows its round off, so the total adds up', async () => {
  // Items ₹100.49, bill rounded down by ₹0.49 → the completing return takes back ₹100.00.
  api.listRecentReturns.mockResolvedValue([row('PR-1', 10000, -49), row('PR-2', 5025, 0)]);
  await act(async () => render(<ReturnsScreen />, host));
  await vi.waitFor(() => expect(host.textContent).toContain('PR-2'));
  const cells = (doc: string) =>
    [...host.querySelectorAll('tr')].find((tr) => tr.textContent!.startsWith(doc))!.textContent!;
  expect(cells('PR-1')).toContain('₹100.00');
  expect(cells('PR-1')).toContain('Round off −₹0.49');
  expect(cells('PR-2')).not.toContain('Round off');
});

// 23 Dec: the last sync's date came first even online, so a return could be dated days ago.
test('a return is dated by the server while online, and never by an old last sync offline', async () => {
  api.listRecentReturns.mockResolvedValue([]);
  api.getShopBusinessDate.mockResolvedValue('2026-12-23');
  const date = () => host.querySelector<HTMLInputElement>('input[type="date"]')?.value;
  await act(async () => render(<ReturnsScreen />, host));
  await vi.waitFor(() => expect(date()).toBe('2026-12-23'));
  act(() => render(null, host));
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  offline.getOfflineBusinessDate.mockResolvedValue('2020-01-02');
  await act(async () => render(<ReturnsScreen />, host));
  await vi.waitFor(() => expect(date()).toMatch(/^20/));
  expect(date()! > '2026-01-01').toBe(true);
});

test('a Returns page left open overnight posts today; a typed date stays', async () => {
  api.listRecentReturns.mockResolvedValue([]);
  api.getShopBusinessDate.mockResolvedValue('2026-12-22');
  offline.getOfflineReturnSources.mockResolvedValue([
    {
      id: 's1',
      doc_no: 'S-1',
      business_date: '2026-12-22',
      total_paise: 1000,
      status: 'FINALIZED',
    },
  ] as never);
  offline.getOfflineReturnLines.mockResolvedValue([
    { id: 'l1', item_name_snapshot: 'Tea', qty: 2, remaining_qty: 2, unit: 'pc', rate_paise: 500 },
  ] as never);
  offline.postReturnResilient.mockResolvedValue({ status: 'SYNCED' });
  await act(async () => render(<ReturnsScreen />, host));
  const date = () => host.querySelector<HTMLInputElement>('input[type="date"]')!;
  await vi.waitFor(() => expect(date().value).toBe('2026-12-22'));
  const type = (el: HTMLInputElement, value: string) =>
    act(async () => {
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
  const send = async () => {
    await vi.waitFor(() => expect(host.querySelector('option[value="s1"]')).not.toBeNull());
    const source = host.querySelector('option[value="s1"]')!.closest('select')!;
    await act(async () => {
      source.value = 's1';
      source.dispatchEvent(new Event('change', { bubbles: true }));
    });
    const qty = () =>
      host.querySelector<HTMLInputElement>('input[aria-label="Return quantity for Tea"]')!;
    await vi.waitFor(() => expect(qty()).not.toBeNull());
    await type(qty(), '1');
    await act(async () => qty().form!.requestSubmit());
  };
  api.getShopBusinessDate.mockResolvedValue('2026-12-23');
  await send();
  await vi.waitFor(() => expect(offline.postReturnResilient).toHaveBeenCalledTimes(1));
  expect(offline.postReturnResilient.mock.calls[0]![0].businessDate).toBe('2026-12-23');
  await type(date(), '2026-12-01');
  await send();
  await vi.waitFor(() => expect(offline.postReturnResilient).toHaveBeenCalledTimes(2));
  expect(offline.postReturnResilient.mock.calls[1]![0].businessDate).toBe('2026-12-01');
});

test('two lines of one item say how many pieces each carton holds', async () => {
  offline.getOfflineReturnSources.mockResolvedValue([
    { id: 'b1', doc_no: 'P-1', business_date: '2026-12-22', total_paise: 1000, status: 'POSTED' },
  ] as never);
  const line = { item_name_snapshot: 'Parle G', unit_name_snapshot: 'CTN', returned_qty: 0 };
  offline.getOfflineReturnLines.mockResolvedValue([
    { ...line, id: 'l1', qty: 2, base_qty: 240, remaining_qty: 2 },
    { ...line, id: 'l2', qty: 1, base_qty: 144, remaining_qty: 1 },
    { ...line, id: 'l3', qty: 7, base_qty: 7, remaining_qty: 7, unit_name_snapshot: 'PC' },
  ] as never);
  await act(async () => render(<ReturnsScreen />, host));
  await vi.waitFor(() => expect(host.querySelector('option[value="b1"]')).not.toBeNull());
  const source = host.querySelector('option[value="b1"]')!.closest('select')!;
  await act(async () => {
    source.value = 'b1';
    source.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await vi.waitFor(() =>
    expect(
      [...host.querySelectorAll('[data-label="Sold/bought"]')].map((c) => c.textContent),
    ).toEqual(['2 CTN × 120', '1 CTN × 144', '7 PC']),
  );
});
