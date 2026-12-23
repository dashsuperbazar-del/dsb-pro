// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { localToday, offlineToday, shopToday, useNewDay } from './businessDay';

const api = vi.hoisted(() => ({ getShopBusinessDate: vi.fn() }));
vi.mock('@dsb-pro/adapters', () => api);
const offline = vi.hoisted(() => ({ getOfflineBusinessDate: vi.fn() }));
vi.mock('./offlineSync', () => offline);

let onLine = true;
beforeEach(() => {
  onLine = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => onLine);
  vi.useFakeTimers({ now: new Date(2026, 11, 23, 9, 0) });
  api.getShopBusinessDate.mockReset().mockResolvedValue('2026-12-23');
  offline.getOfflineBusinessDate.mockReset().mockResolvedValue('2026-12-20');
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test('without the server: the latest of the page, the last sync and the phone', async () => {
  expect(localToday()).toBe('2026-12-23');
  expect(await offlineToday()).toBe('2026-12-23');
  expect(await offlineToday('2026-12-22')).toBe('2026-12-23');
  expect(await offlineToday('2026-12-24')).toBe('2026-12-24');
  offline.getOfflineBusinessDate.mockResolvedValue('2026-12-25');
  expect(await offlineToday('2026-12-24')).toBe('2026-12-25');
  offline.getOfflineBusinessDate.mockRejectedValue(new Error('no saved copy'));
  expect(await offlineToday()).toBe('2026-12-23');
});

test('the server’s date wins over a phone clock that runs ahead', async () => {
  vi.setSystemTime(new Date(2026, 11, 30, 9, 0));
  expect(await shopToday('shop')).toBe('2026-12-23');
});

test('offline: the server is not asked', async () => {
  onLine = false;
  expect(await shopToday('shop')).toBe('2026-12-23');
  expect(api.getShopBusinessDate).not.toHaveBeenCalled();
});

test('no answer: gives up when the signal drops, or after 3 seconds', async () => {
  api.getShopBusinessDate.mockReturnValue(new Promise(() => undefined));
  const dropped = shopToday('shop');
  window.dispatchEvent(new Event('offline'));
  expect(await dropped).toBe('2026-12-23');
  const slow = shopToday('shop');
  await vi.advanceTimersByTimeAsync(3000);
  expect(await slow).toBe('2026-12-23');
});

test('a refusal is reported while online, and is only a missing answer once the signal is gone', async () => {
  api.getShopBusinessDate.mockRejectedValue(new Error('not allowed'));
  await expect(shopToday('shop')).rejects.toThrow('not allowed');
  api.getShopBusinessDate.mockImplementation(async () => {
    onLine = false;
    throw new TypeError('Failed to fetch');
  });
  expect(await shopToday('shop')).toBe('2026-12-23');
});

const host = document.createElement('div');
function Page({ moved, day }: { moved: (d: string) => void; day: string }) {
  useNewDay('shop', day, moved);
  return null;
}
test('a page left open overnight gets the new day once, when the shop has it too', async () => {
  const moved = vi.fn();
  await act(async () => render(h(Page, { moved, day: '2026-12-23' }), host));
  await act(async () => void (await vi.advanceTimersByTimeAsync(90_000)));
  expect(api.getShopBusinessDate).not.toHaveBeenCalled(); // same day: nothing is asked
  vi.setSystemTime(new Date(2026, 11, 24, 8, 0));
  document.dispatchEvent(new Event('visibilitychange')); // the phone's clock is ahead: the shop is still on the 23rd
  await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
  expect(moved).not.toHaveBeenCalled();
  api.getShopBusinessDate.mockRejectedValueOnce(new Error('server'));
  await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
  expect(moved).not.toHaveBeenCalled();
  api.getShopBusinessDate.mockResolvedValue('2026-12-24');
  await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
  expect(moved).toHaveBeenCalledExactlyOnceWith('2026-12-24');
  await act(async () => render(h(Page, { moved, day: '2026-12-24' }), host));
  await act(async () => void (await vi.advanceTimersByTimeAsync(90_000)));
  expect(moved).toHaveBeenCalledTimes(1);
  await act(async () => render(null, host));
});

test('offline, the new day comes from the phone', async () => {
  onLine = false;
  const moved = vi.fn();
  await act(async () => render(h(Page, { moved, day: '2026-12-22' }), host));
  await act(async () => void (await vi.advanceTimersByTimeAsync(30_000)));
  expect(moved).toHaveBeenCalledWith('2026-12-23');
  await act(async () => render(null, host));
});

test('a phone a day ahead: a slow server answer never lets the phone decide', async () => {
  const moved = vi.fn();
  vi.setSystemTime(new Date(2026, 11, 24, 9, 0));
  api.getShopBusinessDate.mockReturnValue(new Promise(() => undefined));
  await act(async () => render(h(Page, { moved, day: '2026-12-23' }), host));
  await act(async () => void (await vi.advanceTimersByTimeAsync(90_000)));
  expect(api.getShopBusinessDate).toHaveBeenCalled();
  expect(moved).not.toHaveBeenCalled();
  await act(async () => render(null, host));
});
