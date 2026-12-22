// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { SignOutButton } from './SignOutButton';

const api = vi.hoisted(() => ({
  signOut: vi.fn(),
  work: { pending: 0, conflicts: 0 } as { pending: number; conflicts: number } | null,
}));
vi.mock('@dsb-pro/adapters', () => ({ signOut: api.signOut }));
vi.mock('../lib/offlineSync', () => ({
  countUnsentWork: async () => api.work,
}));
const host = document.createElement('div');
document.body.append(host);
afterEach(() => {
  act(() => render(null, host));
  vi.restoreAllMocks();
  api.signOut.mockReset();
});
async function tap(answer: boolean) {
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(answer);
  act(() => render(<SignOutButton />, host));
  await act(async () => {
    host.querySelector('button')!.click();
    await new Promise((r) => setTimeout(r, 0));
  });
  return ask;
}

test('nothing waiting: signs out this phone only, without asking', async () => {
  api.work = { pending: 0, conflicts: 0 };
  const ask = await tap(false);
  expect(ask).not.toHaveBeenCalled();
  expect(api.signOut).toHaveBeenCalledWith('local');
});

test('unsent sales are said first, and staying signed in is one tap', async () => {
  api.work = { pending: 3, conflicts: 0 };
  const ask = await tap(false);
  expect(ask.mock.calls[0]![0]).toContain('3 saved entries have not reached the server yet');
  expect(api.signOut).not.toHaveBeenCalled();
});

test('a sign-out that failed is said, not swallowed', async () => {
  api.work = { pending: 0, conflicts: 0 };
  api.signOut.mockRejectedValue(new Error('Failed to fetch'));
  await tap(true);
  expect(host.querySelector('[role="alert"]')!.textContent).toContain('Could not sign out');
});

test('entries the server refused are work on this phone too', async () => {
  api.work = { pending: 0, conflicts: 1 };
  const ask = await tap(false);
  expect(ask.mock.calls[0]![0]).toContain('1 saved entry has not reached the server yet');
  expect(api.signOut).not.toHaveBeenCalled();
});

test('when this phone could not be checked it says so: never a silent "nothing waiting"', async () => {
  api.work = null;
  const ask = await tap(true);
  expect(ask.mock.calls[0]![0]).toContain('could not check');
  expect(api.signOut).toHaveBeenCalledWith('local');
});
