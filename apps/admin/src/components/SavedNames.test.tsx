// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';

const api = vi.hoisted(() => ({ removeItemAlias: vi.fn() }));
vi.mock('@dsb-pro/adapters', () => api);
import { SavedNames } from './SavedNames';

const row = (id: string, alias: string, itemId: string) => ({
  id,
  alias,
  item_id: itemId,
  created_at: '2026-12-18T00:00:00Z',
});
const names: Record<string, string> = { r: 'Basmati Rice', s: 'Sugar' };
const host = document.createElement('div');
afterEach(() => {
  render(null, host);
  vi.restoreAllMocks();
  api.removeItemAlias.mockReset();
});

test('lists saved names A-Z with their item, and Forget removes one after a confirm', async () => {
  const onRemoved = vi.fn();
  const onRefresh = vi.fn(async () => {
    throw new Error('offline'); // a failed re-read does not undo the forget
  });
  api.removeItemAlias.mockResolvedValue(undefined);
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  render(
    <SavedNames
      aliases={[row('2', 'khand', 's'), row('1', 'basmti', 'r')] as never}
      itemName={(id) => names[id] ?? '?'}
      onRemoved={onRemoved}
      onRefresh={onRefresh}
    />,
    host,
  );
  expect(host.querySelector('summary')?.textContent).toBe('Saved names (2)');
  const items = [...host.querySelectorAll('li span')].map((s) => s.textContent);
  expect(items).toEqual(['"basmti" = Basmati Rice', '"khand" = Sugar']);
  await act(async () => {
    (host.querySelector('[aria-label="Forget khand"]') as HTMLButtonElement).click();
  });
  expect(confirm).toHaveBeenCalledWith('Forget "khand"? It will stop meaning Sugar.');
  expect(api.removeItemAlias).toHaveBeenCalledWith('2');
  expect(onRemoved).toHaveBeenCalledWith('2');
  expect(onRefresh).toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

test('cancel keeps the name; a server error is shown; nothing renders without names', async () => {
  vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
  api.removeItemAlias.mockRejectedValue(new Error('not permitted'));
  const onRemoved = vi.fn();
  const onRefresh = vi.fn(async () => undefined);
  render(
    <SavedNames
      aliases={[row('1', 'basmti', 'r')] as never}
      itemName={(id) => names[id] ?? '?'}
      onRemoved={onRemoved}
      onRefresh={onRefresh}
    />,
    host,
  );
  const btn = () => host.querySelector('[aria-label="Forget basmti"]') as HTMLButtonElement;
  await act(async () => btn().click());
  expect(api.removeItemAlias).not.toHaveBeenCalled();
  await act(async () => btn().click());
  expect(host.querySelector('[role="alert"]')?.textContent).toBe('not permitted');
  expect(onRemoved).not.toHaveBeenCalled();
  render(
    <SavedNames aliases={[]} itemName={() => ''} onRemoved={onRemoved} onRefresh={onRefresh} />,
    host,
  );
  expect(host.innerHTML).toBe('');
});

test('a name already forgotten elsewhere is dropped, not shown as an error', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  api.removeItemAlias.mockRejectedValue(new Error('saved name not found'));
  const onRemoved = vi.fn();
  render(
    <SavedNames
      aliases={[row('1', 'basmti', 'r')] as never}
      itemName={(id) => names[id] ?? '?'}
      onRemoved={onRemoved}
      onRefresh={async () => undefined}
    />,
    host,
  );
  await act(async () =>
    (host.querySelector('[aria-label="Forget basmti"]') as HTMLButtonElement).click(),
  );
  expect(onRemoved).toHaveBeenCalledWith('1');
  expect(host.querySelector('[role="alert"]')).toBeNull();
});
