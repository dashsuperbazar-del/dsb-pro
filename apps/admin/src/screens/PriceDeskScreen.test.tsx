// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { PriceDeskScreen } from './PriceDeskScreen';

const api = vi.hoisted(() => ({
  listItems: vi.fn(),
  listAllCurrentPrices: vi.fn(),
  listLastPurchaseCosts: vi.fn().mockResolvedValue([]),
  getItemImage: vi.fn().mockResolvedValue(new Blob(['x'], { type: 'image/webp' })),
  listStock: vi.fn().mockResolvedValue([{ item_id: 'b', qty_base: 23 }]),
  setItemPrice: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@dsb-pro/adapters', () => api);
vi.mock('../lib/offlineSync', () => ({
  waitForOfflineRuntime: vi.fn().mockResolvedValue(undefined),
  getOfflineRuntimeIdentity: () => ({ role: 'owner', shopId: 'shop' }),
}));

const host = document.createElement('div');
beforeEach(() => {
  document.body.append(host);
  api.listItems.mockResolvedValue([
    {
      id: 'b',
      name: 'Boroplus',
      sku: null,
      unit1: 'pack',
      unit2: 'pcs',
      unit3: null,
      conv1: 10,
      conv2: null,
      image_path: 't/s/i/p.webp',
    },
  ]);
  // pack wholesale already set (a deal price); everything else empty
  api.listAllCurrentPrices.mockResolvedValue([
    { item_id: 'b', kind: 'wholesale', unit_level: 1, price_paise: 4000 },
  ]);
});
afterEach(async () => {
  await act(async () => render(null, host));
  host.remove();
});
test('#7: each unit shows its price as a link to the item price page; ✎ when it has none', async () => {
  await act(async () => render(<PriceDeskScreen />, host));
  await vi.waitFor(() => expect(host.textContent).toContain('1 pack = 10 pcs'));
  await act(async () => (host.querySelectorAll('.chip')[2] as HTMLButtonElement).click());
  const pack = host.querySelector<HTMLAnchorElement>(
    'a[aria-label="Prices per pack for Boroplus"]',
  )!;
  const pcs = host.querySelector<HTMLAnchorElement>('a[aria-label="Prices per pcs for Boroplus"]')!;
  expect(pack.textContent).toContain('Retail not set');
  expect(pack.textContent).toContain('Wholesale ₹40.00');
  expect(pcs.textContent).toContain('Wholesale not set');
  expect(host.querySelector('a[aria-label="Edit prices for Boroplus"]')).not.toBeNull();
  await vi.waitFor(() => expect(host.textContent).toContain('Stock 2 pack 3 pcs'));
  expect(pack.getAttribute('href')).toContain('id=b');
  // No inline price boxes any more: prices are edited on the item page.
  expect(host.querySelector('input[aria-label^="Retail per"]')).toBeNull();
});
test('an uploaded item photo shows on its card', async () => {
  globalThis.URL.createObjectURL ??= () => 'blob:x';
  globalThis.URL.revokeObjectURL ??= () => undefined;
  await act(async () => render(<PriceDeskScreen />, host));
  await act(async () => (host.querySelectorAll('.chip')[2] as HTMLButtonElement)?.click());
  await vi.waitFor(() =>
    expect(host.querySelector('.item-thumb img[alt="Boroplus"]')).not.toBeNull(),
  );
  expect(api.getItemImage).toHaveBeenCalledWith('t/s/i/p.webp');
});
