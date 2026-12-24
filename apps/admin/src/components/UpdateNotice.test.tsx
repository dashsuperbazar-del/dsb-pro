// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setDirty } from '../lib/dirtyGuard';
import { UpdateNotice } from './UpdateNotice';

const OLD = 'a'.repeat(40);
const NEW = 'b'.repeat(40);
const host = document.createElement('div');
let live: () => Promise<Response>;
const reload = vi.fn();
const ask = vi.fn(() => true);
const answers = (commit: string) => async () => new Response(JSON.stringify({ commit }));

beforeEach(() => {
  vi.useFakeTimers();
  document.body.append(host);
  live = answers(OLD);
  ask.mockReset().mockReturnValue(true);
  vi.stubGlobal('confirm', ask);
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
  // A cart or a payment half typed is saved nowhere: the update asks, and "Cancel" keeps the page.
  ask.mockReturnValueOnce(false);
  await act(async () => host.querySelector('button')!.click());
  expect(ask).toHaveBeenLastCalledWith(expect.stringContaining('not saved is lost'));
  expect(reload).not.toHaveBeenCalled();
  await act(async () => host.querySelector('button')!.click());
  expect(reload).toHaveBeenCalledTimes(1);
  // An entry that guards itself: the browser asks when the page reloads, so one question, not two.
  const key = Symbol('entry');
  setDirty(key, true);
  await act(async () => host.querySelector('button')!.click());
  setDirty(key, false);
  expect(reload).toHaveBeenCalledTimes(2);
  expect(ask).toHaveBeenCalledTimes(2);
});

test('a page left open looks again every half hour', async () => {
  await mount();
  await wait(10_000);
  live = answers(NEW);
  await wait(30 * 60_000);
  expect(host.querySelector('button')).not.toBeNull();
});

test('no signal just after waking up: it looks once more soon, not at the next half hour', async () => {
  live = async () => Promise.reject(new TypeError('offline'));
  await mount();
  await wait(10_000);
  live = answers(NEW);
  await wait(30_000);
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
