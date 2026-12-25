// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { takeParam, useBackClose } from './backClose';

const host = document.createElement('div');
const Popup = (p: { onClose: () => void }) => {
  useBackClose(p.onClose);
  return <p>open</p>;
};
const wait = (ms = 60) => act(() => new Promise((r) => setTimeout(r, ms)));
beforeEach(() => history.pushState(null, '', '/stock'));
afterEach(async () => {
  act(() => render(null, host));
  await wait();
});

test('Back closes the popup and stays on the page', async () => {
  const onClose = vi.fn(() => render(null, host));
  await act(async () => render(<Popup onClose={onClose} />, host));
  history.back();
  await wait();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(location.pathname).toBe('/stock');
});
test('closing with × uses up its own history step, so one Back leaves the page', async () => {
  history.pushState(null, '', '/second');
  await act(async () => render(<Popup onClose={vi.fn()} />, host));
  await act(async () => render(null, host));
  await wait();
  expect(location.pathname).toBe('/second');
  history.back();
  await wait();
  expect(location.pathname).toBe('/stock');
});
test('a popup opened while the last one is still closing stays open', async () => {
  const second = vi.fn();
  await act(async () => render(<Popup key="1" onClose={vi.fn()} />, host));
  await act(async () => render(<Popup key="2" onClose={second} />, host));
  await wait();
  expect(second).not.toHaveBeenCalled();
  history.back();
  await wait();
  expect(second).toHaveBeenCalledTimes(1);
  expect(location.pathname).toBe('/stock');
});
test('once a popup has closed nothing of it is still running', async () => {
  await act(async () => render(<Popup onClose={vi.fn()} />, host));
  await act(async () => render(null, host));
  await wait();
  const late = vi.spyOn(window, 'removeEventListener');
  await wait(600);
  expect(late).not.toHaveBeenCalled();
  late.mockRestore();
});
test('leaving through a link does not travel back from the new page', async () => {
  await act(async () => render(<Popup onClose={vi.fn()} />, host));
  history.replaceState(null, '', '/prices/item');
  await act(async () => render(null, host));
  await wait();
  expect(location.pathname).toBe('/prices/item');
});

test('an item or customer named in the address is used once: Back and reload do not bring it again', () => {
  history.replaceState({ keep: 1 }, '', '/inventory?item=a%20b&tab=x#top');
  expect(takeParam('item')).toBe('a b');
  expect(location.pathname + location.search + location.hash).toBe('/inventory?tab=x#top');
  expect(history.state).toEqual({ keep: 1 });
  expect(takeParam('item')).toBe('');
});
