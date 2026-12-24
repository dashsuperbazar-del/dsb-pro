// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { expect, test } from 'vitest';
import { useInfoNotes } from './infoNotes';

function Page() {
  useInfoNotes();
  return (
    <section>
      <h2>Pay supplier</h2>
      <p class="hint">Saved on this device first.</p>
      <div>
        <p class="hint">No heading here.</p>
      </div>
    </section>
  );
}

test('a hint is tied to its heading and shown as a floating note on tap; another tap hides it', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  await act(async () => render(<Page />, host));
  const h2 = host.querySelector('h2')!;
  // The second hint has no sibling heading: the section heading explains both.
  expect(h2.dataset.info?.split(' ').length).toBe(2);
  expect(h2.getAttribute('aria-describedby')).toBe(h2.dataset.info);
  h2.click();
  const card = document.querySelector('.info-float')!;
  expect(card.textContent).toContain('Saved on this device first.');
  expect(card.textContent).toContain('No heading here.');
  document.body.click();
  expect(document.querySelector('.info-float')).toBeNull();
  render(null, host);
});

function Field() {
  useInfoNotes();
  return (
    <section>
      <h2>Units</h2>
      <label>
        Small unit <input />
        <small class="hint field">Only the big unit is needed.</small>
      </label>
    </section>
  );
}

test('a field hint gets its own ⓘ beside the field and leaves the heading alone', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  await act(async () => render(<Field />, host));
  expect(host.querySelector('h2')!.dataset.info).toBeUndefined();
  const dot = host.querySelector<HTMLElement>('label .info-dot')!;
  expect(dot.tagName).toBe('SPAN');
  dot.click();
  expect(document.querySelector('.info-float')!.textContent).toBe('Only the big unit is needed.');
  document.body.click();
  render(null, host);
});

function Folding() {
  useInfoNotes();
  return (
    <section class="home-row">
      <h2>
        <button type="button">Filter</button>
      </h2>
      <div class="home-row-body">
        <p class="hint">Filters apply to loaded bills.</p>
      </div>
    </section>
  );
}
test('opening a folding row shows no note over it: the note has its own ⓘ inside', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  await act(async () => render(<Folding />, host));
  host.querySelector('button')!.click();
  expect(document.querySelector('.info-float')).toBeNull();
  host.querySelector<HTMLElement>('.home-row-body .info-dot')!.click();
  expect(document.querySelector('.info-float')!.textContent).toBe('Filters apply to loaded bills.');
  document.body.click();
  render(null, host);
});

function Coming({ note }: { note: boolean }) {
  useInfoNotes();
  return (
    <div>
      <button type="button">Scan</button>
      {note && <p class="hint">One bill at a time.</p>}
    </div>
  );
}

test('the ⓘ of a note that leaves the page leaves with it, and comes back with it', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  const show = async (note: boolean) => {
    await act(async () => render(<Coming note={note} />, host));
    await frame();
    await frame();
    return host.querySelectorAll('.info-dot').length;
  };
  expect(await show(true)).toBe(1);
  expect(await show(false)).toBe(0);
  expect(await show(true)).toBe(1);
  render(null, host);
});

function Titled({ note }: { note: boolean }) {
  useInfoNotes();
  return (
    <section>
      <h2>Bills</h2>
      {note && <p class="hint">Tap a bill to open it.</p>}
    </section>
  );
}

test('a heading loses its ⓘ with its last note', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
  for (const note of [true, false, true]) {
    await act(async () => render(<Titled note={note} />, host));
    await frame();
    await frame();
    expect(host.querySelector('h2')!.hasAttribute('data-info')).toBe(note);
  }
  render(null, host);
});
