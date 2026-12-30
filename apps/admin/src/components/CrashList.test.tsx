// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';

const list = vi.hoisted(() => vi.fn());
vi.mock('@dsb-pro/adapters', () => ({
  listCrashes: list,
  classifyError: () => 'offline',
  errorMessage: () => 'You are offline',
}));
const { CrashList } = await import('./CrashList');

const host = document.createElement('div');
document.body.append(host);
afterEach(() => {
  act(() => render(null, host));
  vi.unstubAllGlobals();
});
const show = async () => {
  await act(async () => render(<CrashList />, host));
  await act(async () => void (await Promise.resolve()));
};
const one = {
  id: '1',
  kind: 'page',
  what: 'TypeError; is not a function',
  place: 'index-a.js:1:2',
  page: '/stock-close',
  version: '8de889a',
  phone: 'Android 14 Chrome 131',
  times: 3,
  at: new Date().toISOString(),
};

test('says what broke, where and on which phone, and copies the rest for Claude', async () => {
  list.mockResolvedValue([one, { ...one, id: '2', kind: 'closed', page: '/', times: 1 }]);
  const writeText = vi.fn(async () => undefined);
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  await show();
  const rows = [...host.querySelectorAll('li')].map((l) => l.textContent);
  expect(rows[0]).toContain('Something broke (3 times)');
  expect(rows[0]).toContain('Stock close');
  expect(rows[0]).toContain('Android 14 Chrome 131');
  expect(rows[1]).toContain('The app closed while it read a bill');
  expect(rows[1]).toContain('Home');
  await act(async () => host.querySelector('button')!.click());
  expect(writeText).toHaveBeenCalledWith(
    expect.stringContaining('TypeError; is not a function | index-a.js:1:2 | 8de889a'),
  );
  expect(host.querySelector('[role=status]')!.textContent).toContain('Copied');
});

test('none is not the same as not read', async () => {
  list.mockResolvedValue([]);
  await show();
  expect(host.textContent).toContain('None in the last 30 days.');
  expect(host.querySelector('button')).toBeNull();
  act(() => render(null, host));
  list.mockRejectedValue(new Error('x'));
  await show();
  expect(host.querySelector('[role=alert]')!.textContent).toContain('could not be read yet');
  expect(host.textContent).not.toContain('None');
});
