// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from 'preact';
import { useState } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, expect, test } from 'vitest';
import { SearchBox } from './SearchBox';

const host = document.createElement('div');
document.body.append(host);
afterEach(() => act(() => render(null, host)));
function Box(props: { start: string; keep?: boolean; disabled?: boolean }) {
  const [text, setText] = useState(props.start);
  return (
    <SearchBox
      aria-label="Find"
      value={text}
      onText={setText}
      keep={props.keep}
      disabled={props.disabled}
    />
  );
}
const show = (props: Parameters<typeof Box>[0]) => act(() => render(<Box {...props} />, host));
const input = () => host.querySelector('input')!;
const clear = () => host.querySelector<HTMLButtonElement>('[aria-label="Clear search"]');

test('one tap on × empties the box and leaves the cursor in it; an empty box has no ×', async () => {
  await show({ start: 'Life' });
  await act(() => clear()!.click());
  expect(input().value).toBe('');
  expect(document.activeElement).toBe(input());
  expect(clear()).toBeNull();
  await act(() => {
    input().value = 'L';
    input().dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(clear()).not.toBeNull();
});
test('no × when the box is off, or when emptying it would take more than its words', async () => {
  await show({ start: 'Life', disabled: true });
  expect(clear()).toBeNull();
  await show({ start: 'Life', keep: true });
  expect(clear()).toBeNull();
});
// "Add it in every search bar or find bar": a new one is made with SearchBox.
test('every search box of the app is a SearchBox', () => {
  const src = join(process.cwd(), 'src');
  const bare = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
    (f) =>
      f.endsWith('.tsx') &&
      !f.includes('.test.') &&
      !f.endsWith('SearchBox.tsx') &&
      /<input[^>]*type="search"/.test(readFileSync(join(src, f), 'utf8')),
  );
  expect(bare).toEqual([]);
});
