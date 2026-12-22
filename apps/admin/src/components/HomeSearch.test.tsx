// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, test, vi } from 'vitest';

vi.mock('./SearchResults', () => ({
  SearchResults: (p: { query: string }) => <p>results for {p.query}</p>,
}));
import { HomeSearch } from './HomeSearch';

const host = document.createElement('div');
const settle = (ms = 340) => act(() => new Promise((r) => setTimeout(r, ms)));
const type = (v: string) =>
  act(async () => {
    const box = host.querySelector<HTMLInputElement>('input')!;
    box.value = v;
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
afterEach(() => {
  act(() => render(null, host));
  history.replaceState(null, '', '/');
});

test('results appear on Home while typing, without opening another page', async () => {
  history.replaceState(null, '', '/');
  const onActive = vi.fn();
  await act(async () => render(<HomeSearch onActive={onActive} />, host));
  expect(onActive).toHaveBeenLastCalledWith(false);
  const steps = history.length;
  await type('maggi');
  await settle();
  expect(host.textContent).toContain('results for maggi');
  expect(onActive).toHaveBeenLastCalledWith(true);
  expect(location.pathname + location.search).toBe('/?q=maggi');
  expect(history.length).toBe(steps); // one Back still leaves Home as before
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[aria-label="Clear search"]')!.click(),
  );
  await settle();
  expect(onActive).toHaveBeenLastCalledWith(false);
  expect(location.search).toBe('');
});
test('coming back from a result shows the same search again', async () => {
  history.replaceState(null, '', '/?q=atta');
  await act(async () => render(<HomeSearch onActive={vi.fn()} />, host));
  await settle(50);
  expect(host.querySelector('input')!.value).toBe('atta');
  expect(host.textContent).toContain('results for atta');
});
test('a tap right after typing still saves the newest words first', async () => {
  await act(async () => render(<HomeSearch onActive={vi.fn()} />, host));
  await type('sugar');
  await settle(20);
  await act(async () => host.querySelector<HTMLElement>('.home-results p')!.click());
  expect(location.search).toBe('?q=sugar');
});
