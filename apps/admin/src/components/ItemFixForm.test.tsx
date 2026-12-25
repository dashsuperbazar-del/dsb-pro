// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import type { Item } from '@dsb-pro/adapters';
import { ItemFixForm } from './ItemFixForm';

const vim = {
  id: 'vim',
  name: 'Vim Bar 5/-',
  unit1: 'ctn',
  unit2: null,
  unit3: null,
  conv1: null,
  conv2: null,
} as unknown as Item;
const soap = { ...vim, id: 'soap', name: 'Soap' } as Item;
const host = document.createElement('div');
const onSave = vi.fn();
const onCreate = vi.fn();
const onDone = vi.fn();
const UUID = expect.stringMatching(/^[0-9a-f-]{36}$/);
const refused = (code: string, message: string) => Object.assign(new Error(message), { code });
const box = (label: string) =>
  host.querySelector<HTMLInputElement>(`[aria-label="Item 1 correct ${label}"]`)!;
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent === text)!;
const type = (label: string, value: string) =>
  act(async () => {
    box(label).value = value;
    box(label).dispatchEvent(new Event('input', { bubbles: true }));
  });
const click = (text: string) =>
  act(async () => {
    button(text).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const mount = (item = vim, create: typeof onCreate | undefined = onCreate) =>
  act(async () =>
    render(
      <ItemFixForm
        item={item}
        items={[vim, soap]}
        aria="Item 1 "
        id="x"
        onSave={onSave}
        onCreate={create}
        onDone={onDone}
        onCancel={() => undefined}
      />,
      host,
    ),
  );

beforeEach(() => document.body.append(host));
afterEach(async () => {
  await act(async () => render(null, host));
  host.remove();
  vi.resetAllMocks();
});

test('only what was changed is sent', async () => {
  const saved = { ...vim, id: 'new', unit2: 'pcs', conv1: 144 } as Item;
  onSave.mockResolvedValue({ item: saved, replaced: true, pricesLeft: 1 });
  await mount();
  expect(box('name').value).toBe('Vim Bar 5/-');
  await type('small unit', 'pcs');
  await type('small units per big', '144');
  await click('Save changes');
  expect(onSave).toHaveBeenCalledWith(vim, { unit2: 'pcs', conv1: '144' }, UUID, false);
  expect(onDone).toHaveBeenCalledWith(saved, 'replaced', 1);
});

test('a pack size without its unit, and a name in use, are refused before anything is sent', async () => {
  await mount();
  await type('small unit', 'pcs');
  await click('Save changes');
  expect(host.querySelector('[role="alert"]')!.textContent).toMatch(/how many small units/);
  await type('small unit', '');
  await type('name', ' soap ');
  await click('Save changes');
  expect(host.querySelector('[role="alert"]')!.textContent).toMatch(/“Soap” already exists/);
  expect(onSave).not.toHaveBeenCalled();
});

test('a new unit name on a used item says what it does and waits for a yes', async () => {
  onSave.mockRejectedValueOnce(refused('relabel', 'converts nothing'));
  onSave.mockResolvedValueOnce({ item: { ...vim, unit1: 'pcs' }, replaced: false, pricesLeft: 0 });
  await mount();
  await type('big unit', 'pcs');
  await click('Save changes');
  expect(host.textContent).toContain('5 ctn will read 5 pcs');
  expect(onDone).not.toHaveBeenCalled();
  await click('Yes, rename the unit');
  expect(onSave).toHaveBeenLastCalledWith(vim, { unit1: 'pcs' }, UUID, true);
  expect(onDone).toHaveBeenCalledTimes(1);
});

test('changing the text after that question asks again', async () => {
  onSave.mockRejectedValueOnce(refused('relabel', 'converts nothing'));
  await mount();
  await type('big unit', 'pcs');
  await click('Save changes');
  await type('big unit', 'box');
  expect(button('Yes, rename the unit')).toBeUndefined();
  expect(button('Save changes')).toBeDefined();
});

test('a pack size that can no longer change becomes a new item with its own name; a retry is the same item', async () => {
  const made = { ...vim, id: 'new', name: 'Vim Bar 5/- · ctn 144' } as Item;
  onSave.mockRejectedValueOnce(refused('in_use', 'This item already has stock or bills.'));
  onCreate.mockRejectedValueOnce(new Error('no answer')).mockResolvedValueOnce(made);
  await mount();
  await type('small unit', 'pcs');
  await type('small units per big', '144');
  await click('Save changes');
  expect(host.textContent).toContain('the stock on “Vim Bar 5/-” stays there');
  expect(box('name').value).toBe('Vim Bar 5/- · ctn 144');
  await click('Save as a new item');
  expect(host.textContent).toContain('no answer');
  expect(box('name').readOnly).toBe(true);
  await click('Save as a new item');
  expect(onCreate.mock.calls[0]![1]).toBe(onCreate.mock.calls[1]![1]);
  expect(onCreate.mock.calls[1]![0]).toMatchObject({ unit1: 'ctn', unit2: 'pcs', conv1: '144' });
  expect(onDone).toHaveBeenCalledWith(made, 'new', 0);
});

test('no clear answer: the fields stay as sent and the retry is the same edit; a refusal opens them again', async () => {
  onSave
    .mockRejectedValueOnce(refused('unknown', 'No answer from the server.'))
    .mockRejectedValueOnce(new Error('You are offline.'))
    .mockRejectedValueOnce(refused('refused', '“Soap” already exists.'));
  await mount();
  await type('small unit', 'pcs');
  await type('small units per big', '144');
  await click('Save changes');
  expect(box('small units per big').readOnly).toBe(true);
  await click('Save changes');
  // Offline now: that says nothing about the first try, which may have been saved with 144.
  expect(host.textContent).toContain('You are offline.');
  expect(box('small units per big').readOnly).toBe(true);
  await click('Save changes');
  const [first, , again] = onSave.mock.calls;
  expect(again).toEqual(first);
  expect(box('small units per big').readOnly).toBe(false);
});
