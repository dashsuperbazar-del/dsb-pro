// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
vi.mock('@dsb-pro/adapters', () => ({ readBillDocument: vi.fn() }));
import { BillDocumentPreview } from './BillDocumentPreview';

const host = document.createElement('div');
beforeEach(() => {
  localStorage.clear();
  document.body.append(host);
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
afterEach(async () => {
  await act(async () => render(null, host));
  host.remove();
});
const btn = (label: string) =>
  [...host.querySelectorAll('button')].find(
    (b) => b.textContent === label || b.getAttribute('aria-label') === label,
  )!;
// #4: an image shows inline (tap opens the viewer); a PDF keeps the View button.
const openDoc = () =>
  (host.querySelector<HTMLButtonElement>('.bill-photo-inline') ??
    [...host.querySelectorAll('button')].find((b) => b.textContent === 'View bill document'))!;
const panelWidth = () =>
  (host.querySelector('[aria-label="Bill document viewer"]') as HTMLElement).style.width;

test('the viewer remembers its size for the next bill; bad stored geometry is ignored', async () => {
  const blob = new Blob(['x'], { type: 'image/webp' });
  await act(async () => render(<BillDocumentPreview blob={blob} />, host));
  await act(async () => openDoc().click());
  await act(async () => btn('Make bill viewer smaller').click());
  expect(JSON.parse(localStorage.getItem('dsb-bill-peek-geom')!).w).toBe(360);
  await act(async () => btn('Close bill viewer').click());
  await act(async () => render(null, host));
  await act(async () => render(<BillDocumentPreview blob={blob} />, host));
  await act(async () => openDoc().click());
  expect(panelWidth()).toContain('px');
  expect(JSON.parse(localStorage.getItem('dsb-bill-peek-geom')!).w).toBe(360);
  localStorage.setItem('dsb-bill-peek-geom', '{"x":"bad"}');
  await act(async () => btn('Close bill viewer').click());
  await act(async () => render(null, host));
  await act(async () => render(<BillDocumentPreview blob={blob} />, host));
  await act(async () => openDoc().click());
  expect(JSON.parse(localStorage.getItem('dsb-bill-peek-geom')!).w).toBe(420);
});

test('the corner handle sets a free width and height that are remembered', async () => {
  const blob = new Blob(['x'], { type: 'image/webp' });
  await act(async () => render(<BillDocumentPreview blob={blob} />, host));
  await act(async () => openDoc().click());
  const panel = host.querySelector('[aria-label="Bill document viewer"]') as HTMLElement;
  panel.getBoundingClientRect = () => ({ width: 300, height: 400 }) as DOMRect;
  const handle = btn('Resize bill viewer');
  handle.setPointerCapture = () => undefined;
  const ev = (type: string, x: number, y: number) =>
    Object.assign(new Event(type, { bubbles: true }), { clientX: x, clientY: y, pointerId: 1 });
  await act(async () => {
    handle.dispatchEvent(ev('PointerDown', 100, 100));
    handle.dispatchEvent(ev('PointerMove', 150, 20));
    handle.dispatchEvent(ev('PointerUp', 150, 20));
  });
  const g = JSON.parse(localStorage.getItem('dsb-bill-peek-geom')!);
  expect(g.w).toBe(350);
  expect(g.h).toBe(320);
});
