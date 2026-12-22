// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, test } from 'vitest';
import { Sheet } from './Kit';

const host = document.createElement('div');
document.body.append(host);
const View = ({ open }: { open: boolean }) => (
  <>
    <button type="button">row</button>
    <input aria-label="search" />
    <Sheet open={open} title="Tea" onClose={() => undefined}>
      <p>inside</p>
    </Sheet>
  </>
);
const show = (open: boolean) => act(async () => render(<View open={open} />, host));
afterEach(() => act(() => render(null, host)));

test('a popup takes the focus and gives it back to the row, but never to a text box (phone keyboard)', async () => {
  await show(false);
  const row = host.querySelector('button')!;
  row.focus();
  await show(true);
  expect(document.activeElement).toBe(host.querySelector('[role="dialog"]'));
  await show(false);
  expect(document.activeElement).toBe(row);
  const box = host.querySelector('input')!;
  box.focus();
  await show(true);
  expect(document.activeElement).toBe(host.querySelector('[role="dialog"]'));
  await show(false);
  expect(document.activeElement).not.toBe(box);
});
