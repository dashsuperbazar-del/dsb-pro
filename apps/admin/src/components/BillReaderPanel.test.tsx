// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';

const api = vi.hoisted(() => ({
  getBillReader: vi.fn(),
  setBillReader: vi.fn(),
  removeBillReader: vi.fn(),
}));
vi.mock('@dsb-pro/adapters', () => api);
const { BillReaderPanel } = await import('./BillReaderPanel');

const host = document.createElement('div');
const TASK = 'trig_01AbCdEfGhIjKlMnOp';
const TOKEN = 'sk-ant-oat01-Ab3_-Ab3_-Ab3_-Ab3_-Ab3';
const reader = { created_at: '2026-12-26T08:00:00Z', last_started_at: null, last_problem: null };
const field = (n: string) => host.querySelector<HTMLInputElement>(`[name="reader-${n}"]`);
const button = (t: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === t);
const type = (n: string, v: string) =>
  act(async () => {
    field(n)!.value = v;
    field(n)!.dispatchEvent(new Event('input', { bubbles: true }));
  });
const mount = async () => {
  await act(async () => render(<BillReaderPanel shopId="shop" />, host));
  await settled();
};
const settled = () => act(async () => new Promise<void>((done) => setTimeout(done)));
const press = async (t: string) => {
  await act(async () => button(t)!.click());
  await settled();
};
beforeEach(() => {
  document.body.append(host);
  vi.clearAllMocks();
  api.getBillReader.mockResolvedValue(null);
});
afterEach(() => {
  render(null, host);
  host.remove();
});

// On 27 Dec the owner's phone opened the link in the Claude app, which has no API choice: they were stuck there.
test('the steps say to use the browser and name the buttons as Claude names them', async () => {
  await mount();
  const steps = host.querySelector('ol')!.textContent;
  expect(steps).toContain('not in the Claude app');
  for (const name of ['Open in new tab', 'API', 'Fire URL', 'Generate token'])
    expect(steps).toContain(name);
});

test('the link and token are taken out of whatever Claude showed, saved once and cleared', async () => {
  await mount();
  await type(
    'address',
    `curl -X POST https://api.anthropic.com/v1/claude_code/routines/${TASK}/fire -H "Authorization: Bearer ${TOKEN}"`,
  );
  api.getBillReader.mockResolvedValue(reader);
  await press('Save');
  expect(api.setBillReader).toHaveBeenCalledWith('shop', TASK, TOKEN);
  expect(host.textContent).toContain('Saved. Try it on AI bills');
  expect(host.innerHTML).not.toContain(TOKEN);
  expect(field('token')).toBeNull();
  await press('Change link and token');
  expect(field('token')!.value).toBe('');
  expect(field('token')!.type).toBe('password');
});

test('a missing part is named and nothing is sent; a refused save keeps what was typed', async () => {
  await mount();
  await type('token', TOKEN);
  await press('Save');
  expect(host.querySelector('[role=alert]')!.textContent).toContain('link is missing');
  await type('address', TASK);
  await type('token', 'my password');
  await press('Save');
  expect(host.querySelector('[role=alert]')!.textContent).toContain('token is missing');
  expect(api.setBillReader).not.toHaveBeenCalled();
  await type('token', TOKEN);
  api.setBillReader.mockRejectedValueOnce(new Error('You are offline'));
  await press('Save');
  expect(host.querySelector('[role=alert]')!.textContent).toBe('You are offline');
  expect(field('token')!.value).toBe(TOKEN);
});

test('the last problem is told, and switching off asks first', async () => {
  api.getBillReader.mockResolvedValue({ ...reader, last_problem: 'token' });
  await mount();
  expect(host.textContent).toContain('Claude does not accept the token');
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false);
  await press('Switch off');
  expect(api.removeBillReader).not.toHaveBeenCalled();
  ask.mockReturnValue(true);
  api.getBillReader.mockResolvedValue(null);
  await press('Switch off');
  expect(api.removeBillReader).toHaveBeenCalledWith('shop');
  expect(field('address')).not.toBeNull();
});

test('coming from "needs one setup" the form is open, also when an old setup is still listed', async () => {
  api.getBillReader.mockResolvedValue(reader);
  Element.prototype.scrollIntoView = vi.fn();
  location.hash = '#read-now';
  await mount();
  expect(field('token')).not.toBeNull();
  render(null, host);
  location.hash = '';
  await mount();
  expect(field('token')).toBeNull();
});
