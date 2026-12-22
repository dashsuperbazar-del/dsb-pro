// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const sync = vi.hoisted(() => ({
  getDeviceItems: vi.fn(),
  getOfflineRuntimeIdentity: vi.fn(),
  waitForOfflineRuntime: vi.fn(async () => undefined),
  runSyncNow: vi.fn(async () => undefined),
}));
vi.mock('./offlineSync', () => sync);
import { peekItemLookup, resetItemLookupForTests, useItemLookup } from './itemLookup';

const me = { tenantId: 't', userId: 'u1', shopId: 's', deviceId: 'd' };
const copy = (qty: number) => ({
  key: 't:u1:s:d',
  items: [],
  stock: new Map([['rice', qty]]),
  version: String(qty),
});
const host = document.createElement('div');
const View = () => {
  const { lookup, ready } = useItemLookup();
  return <p>{lookup ? `rice ${lookup.stock.get('rice')}` : ready ? 'none' : 'asking'}</p>;
};
const wait = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));
const signal = () => window.dispatchEvent(new CustomEvent('dsb-sync-state'));
beforeEach(() => {
  resetItemLookupForTests();
  sync.getOfflineRuntimeIdentity.mockReturnValue(me);
});
afterEach(() => {
  act(() => render(null, host));
  sync.getDeviceItems.mockReset();
});

test('the last sync signal is never dropped, however close it follows the one before', async () => {
  let qty = 0;
  sync.getDeviceItems.mockImplementation(async () => copy(qty));
  await act(async () => render(<View />, host));
  await wait(5);
  expect(host.textContent).toBe('rice 0');
  signal(); // the cycle starts
  await wait(320);
  qty = 40; // stock lands and the cycle ends, well within a second
  signal();
  await wait(320);
  expect(host.textContent).toBe('rice 40');
});
test('a change that lands while a slow read is running is read again before answering', async () => {
  const slow: Array<(v: unknown) => void> = [];
  sync.getDeviceItems.mockImplementation(() => new Promise((r) => slow.push(r)));
  await act(async () => render(<View />, host));
  await wait(5);
  signal();
  await wait(320); // asked again while the first read is still going
  await act(async () => slow.shift()!(copy(0)));
  await wait(5);
  await act(async () => slow.shift()!(copy(40)));
  await wait(5);
  expect(host.textContent).toBe('rice 40');
});
test('after another account signs in, the copy in memory is not offered', async () => {
  sync.getDeviceItems.mockResolvedValue(copy(7));
  await act(async () => render(<View />, host));
  await wait(5);
  expect(peekItemLookup()).not.toBeNull();
  sync.getOfflineRuntimeIdentity.mockReturnValue({ ...me, userId: 'u2' });
  expect(peekItemLookup()).toBeNull();
});
