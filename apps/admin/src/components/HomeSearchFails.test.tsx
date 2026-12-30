// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { expect, test, vi } from 'vitest';

vi.mock('./SearchResults', () => {
  throw new TypeError('Failed to fetch dynamically imported module');
});
import { HomeSearch } from './HomeSearch';

test('0115: results that cannot be loaded are said on Home, and reported', async () => {
  const crash = vi.fn();
  vi.stubGlobal('dsbCrash', crash);
  history.replaceState(null, '', '/?q=atta');
  const host = document.createElement('div');
  await act(async () => render(<HomeSearch onActive={vi.fn()} />, host));
  await act(() => new Promise((r) => setTimeout(r, 50)));
  expect(host.textContent).toContain('Search could not open here');
  expect(crash).toHaveBeenCalledWith('load', expect.any(Error));
  vi.unstubAllGlobals();
});
