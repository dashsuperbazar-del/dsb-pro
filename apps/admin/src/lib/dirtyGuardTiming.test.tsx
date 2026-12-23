// @vitest-environment jsdom
import { render } from 'preact';
import { afterEach, expect, test } from 'vitest';
import { useDirtyGuard } from './dirtyGuard';

const host = document.createElement('div');
afterEach(() => render(null, host));

function Form(props: { unsaved: boolean }) {
  useDirtyGuard(props.unsaved);
  return <p>{props.unsaved ? 'Unsaved changes' : 'Saved'}</p>;
}
const leaveIsBlocked = () => {
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

// Plain render, no act(): what a person (or a browser test) meets the moment the words are on the screen.
test('the leave warning goes on and off together with what the screen says, not a moment later', () => {
  render(<Form unsaved />, host);
  expect(host.textContent).toBe('Unsaved changes');
  expect(leaveIsBlocked()).toBe(true);
  render(<Form unsaved={false} />, host);
  expect(host.textContent).toBe('Saved');
  expect(leaveIsBlocked()).toBe(false);
});

test('a form closed in the same moment it became unsaved leaves no warning behind', () => {
  render(<Form unsaved />, host);
  render(null, host);
  expect(leaveIsBlocked()).toBe(false);
});
