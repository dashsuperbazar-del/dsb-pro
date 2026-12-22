// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';

const api = vi.hoisted(() => ({
  getDefaultShopId: vi.fn(async () => 'shop'),
  getCurrentMembership: vi.fn(async () => ({ tenantId: 't', role: 'owner' })),
  getStorefrontSettings: vi.fn(),
  getStorefrontExtras: vi.fn(async () => null),
  listItems: vi.fn(async () => []),
  listStorefrontItems: vi.fn(async () => []),
  saveStorefrontSettings: vi.fn(),
  saveStorefrontExtras: vi.fn(),
  saveStorefrontUpi: vi.fn(),
  setStorefrontItems: vi.fn(),
}));
vi.mock('@dsb-pro/adapters', async (original) => ({ ...(await original<object>()), ...api }));
const { OnlineShopScreen } = await import('./OnlineShopScreen');
const host = document.createElement('div');
const locked = () => [...host.querySelectorAll('fieldset')].every((f) => f.disabled);
const mount = () => act(async () => render(<OnlineShopScreen />, host));
beforeEach(() => document.body.append(host));
afterEach(() => {
  render(null, host);
  host.remove();
});

test('nothing can be typed or saved until the saved settings are shown', async () => {
  let answer: (v: null) => void = () => {};
  api.getStorefrontSettings.mockReturnValueOnce(new Promise((r) => (answer = r)));
  await mount();
  await vi.waitFor(() => expect(api.getStorefrontSettings).toHaveBeenCalled());
  expect(locked()).toBe(true);
  await act(async () => answer(null));
  await vi.waitFor(() => expect(locked()).toBe(false));
});

test('when the settings cannot be read, the blank form can never be saved over them', async () => {
  api.getStorefrontSettings.mockRejectedValueOnce(new Error('network'));
  await mount();
  await vi.waitFor(() => expect(host.querySelector('[role="alert"]')).not.toBeNull());
  expect(locked()).toBe(true);
  expect(
    [...host.querySelectorAll<HTMLButtonElement>('button[type="submit"]')].every((b) => b.disabled),
  ).toBe(true);
});
