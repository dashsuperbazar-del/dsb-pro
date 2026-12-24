// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { UpdateNotice } from './UpdateNotice';

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const host = document.createElement('div');
let live: () => Promise<Response>;
const reload = vi.fn();
const answers = (commit: string) => async () => new Response(JSON.stringify({ commit }));

beforeEach(() => {
  vi.useFakeTimers();
  document.body.append(host);
  live = answers(OLD);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => live()),
  );
});
afterEach(async () => {
  await act(async () => render(null, host));
  host.remove();
  reload.mockReset();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const mount = (running = OLD) =>
  act(async () => render(<UpdateNotice running={running} reload={reload} />, host));
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

test('nothing is shown while this is the live version; a new one is offered and never forced', async () => {
  await mount();
  await wait(10_000);
  expect(host.textContent).toBe('');
  live = answers(NEW);
  // Back on screen, as after a phone call.
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(host.textContent).toContain('A new version of the app is ready.');
  expect(reload).not.toHaveBeenCalled();
  await act(async () => host.querySelector('button')!.click());
  expect(reload).toHaveBeenCalledTimes(1);
});

test('a page left open looks again every half hour', async () => {
  await mount();
  await wait(10_000);
  live = answers(NEW);
  await wait(30 * 60_000);
  expect(host.querySelector('button')).not.toBeNull();
});

test('no signal, a page in place of the file, or an unknown build shows nothing', async () => {
  await mount();
  for (const bad of [
    async () => Promise.reject(new TypeError('offline')),
    async () => new Response('<!doctype html>'),
    answers('unknown'),
  ]) {
    live = bad as () => Promise<Response>;
    await wait(30 * 60_000);
    expect(host.textContent).toBe('');
  }
  await act(async () => render(null, host));
  vi.mocked(fetch).mockClear();
  await mount('unknown');
  await wait(60 * 60_000);
  expect(fetch).not.toHaveBeenCalled();
});
