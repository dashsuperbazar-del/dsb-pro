// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { PriceDeskScreen } from './PriceDeskScreen';

const api = vi.hoisted(() => ({
  listItems: vi.fn(),
  listAllCurrentPrices: vi.fn(),
  listLastPurchaseCosts: vi.fn().mockResolvedValue([]),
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
const box = (label: string) =>
  host.querySelector(`input[aria-label="${label}"]`) as HTMLInputElement;
async function type(label: string, value: string) {
  await act(async () => {
    const el = box(label);
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

test('U4: shows the conversion, fills empty boxes from a typed price, never overwrites a set price', async () => {
  await act(async () => render(<PriceDeskScreen />, host));
  await vi.waitFor(() => expect(host.textContent).toContain('1 pack = 10 pcs'));
  await act(async () => (host.querySelectorAll('.chip')[2] as HTMLButtonElement).click());
  await type('Retail per pcs for Boroplus', '5');
  expect(box('Retail per pack for Boroplus').value).toBe('50.00');
  expect(host.textContent).toContain('auto');
  await type('Wholesale per pcs for Boroplus', '4.5');
  expect(box('Wholesale per pack for Boroplus').value).toBe('');
  expect(host.textContent).toContain('auto would be ≈₹45.00');
  // A box the user typed is not replaced by a later auto-fill.
  await type('Retail per pack for Boroplus', '48');
  await type('Retail per pcs for Boroplus', '6');
  expect(box('Retail per pack for Boroplus').value).toBe('48');
});

test('U4: a rounded gram price is only suggested, and Save all counts auto prices', async () => {
  api.listItems.mockResolvedValue([
    {
      id: 'p',
      name: 'Protex',
      sku: null,
      unit1: 'Kg',
      unit2: 'Gms',
      unit3: null,
      conv1: 1000,
      conv2: null,
    },
  ]);
  api.listAllCurrentPrices.mockResolvedValue([]);
  await act(async () => render(<PriceDeskScreen />, host));
  await vi.waitFor(() => expect(host.textContent).toContain('1 Kg = 1000 Gms'));
  await act(async () => (host.querySelectorAll('.chip')[2] as HTMLButtonElement).click());
  await type('Retail per Kg for Protex', '155');
  expect(box('Retail per Gms for Protex').value).toBe('');
  expect(host.textContent).toContain('auto would be ≈');
  await type('Retail per Kg for Protex', '160');
  expect(box('Retail per Gms for Protex').value).toBe('0.16');
  expect(host.textContent).toContain('Save all (2, 1 auto)');
});
