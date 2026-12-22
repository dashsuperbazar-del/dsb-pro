// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';

// Perf gate regression (bisected to #217): the panel downloaded every item and price on each start and slowed a
// fresh phone's first sync 3-4x. It must read the device copy only, and only after a sync cycle completed.
const api = vi.hoisted(() => ({ listItems: vi.fn(), listAllCurrentPrices: vi.fn() }));
vi.mock('@dsb-pro/adapters', () => api);
const off = vi.hoisted(() => ({
  getOfflineRuntimeIdentity: vi.fn(),
  getSyncedPriceCatalog: vi.fn(),
  waitForOfflineRuntime: vi.fn(),
}));
vi.mock('../lib/offlineSync', () => off);
import { NoPricePanel } from './NoPricePanel';

const item = (id: string, name: string) => ({
  id,
  name,
  sku: null,
  unit1: 'pc',
  unit2: null,
  unit3: null,
  conv1: null,
  conv2: null,
});
const host = document.createElement('div');
beforeEach(() => {
  document.body.append(host);
  off.getOfflineRuntimeIdentity.mockReturnValue({ role: 'owner', shopId: 's' });
  off.waitForOfflineRuntime.mockResolvedValue(undefined);
});
afterEach(() => {
  render(null, host);
  host.remove();
  vi.clearAllMocks();
});
const flush = () => act(async () => new Promise((r) => setTimeout(r, 20)));

test('waits for the first sync, then lists unpriced items from the device copy (no download)', async () => {
  off.getSyncedPriceCatalog.mockResolvedValueOnce(null);
  render(<NoPricePanel />, host);
  await flush();
  expect(host.textContent).toBe('');
  off.getSyncedPriceCatalog.mockResolvedValue({
    items: [item('a', 'Atta'), item('b', 'Bread')],
    prices: [{ item_id: 'a', kind: 'retail', unit_level: 1, price_paise: 5000 }],
  });
  // Wait for the result, not a fixed time (the full suite runs in parallel and can be slow). The app says this
  // after every sync, so it is said again here: one sent before the panel listens would be lost.
  await vi.waitFor(
    async () => {
      window.dispatchEvent(new CustomEvent('dsb-sync-state'));
      await flush();
      expect(host.textContent).toContain('No sale price (1)');
    },
    { timeout: 5000 },
  );
  expect(host.textContent).toContain('Bread');
  expect(host.textContent).not.toContain('Atta');
  expect(api.listItems).not.toHaveBeenCalled();
  expect(api.listAllCurrentPrices).not.toHaveBeenCalled();
});

test('staff never load it', async () => {
  off.getOfflineRuntimeIdentity.mockReturnValue({ role: 'staff', shopId: 's' });
  render(<NoPricePanel />, host);
  await flush();
  expect(off.getSyncedPriceCatalog).not.toHaveBeenCalled();
});
