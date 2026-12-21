// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { BillPhotoFloat } from './BillPhotoFloat';

const host = document.createElement('div');
beforeEach(() => {
  localStorage.clear();
  document.body.append(host);
  let n = 0;
  URL.createObjectURL = vi.fn(() => `blob:${++n}`);
  URL.revokeObjectURL = vi.fn();
});
afterEach(async () => {
  await act(async () => render(null, host));
  host.remove();
});
const q = (l: string) => host.querySelector<HTMLElement>(`[aria-label="${l}"]`)!;
const ev = (type: string, x: number, y: number) =>
  Object.assign(new Event(type, { bubbles: true }), { clientX: x, clientY: y, pointerId: 1 });

test('floats the bill photos: switch, hide to a tab, move and resize are remembered', async () => {
  const a = new Blob(['a'], { type: 'image/webp' });
  const b = new Blob(['b'], { type: 'image/webp' });
  await act(async () => render(<BillPhotoFloat images={[a, b]} />, host));
  expect(host.textContent).toContain('1/2');
  await act(async () => q('Next bill photo').click());
  expect(host.textContent).toContain('2/2');
  expect(q('Bill photo').querySelector('img')!.getAttribute('src')).toBe('blob:2');
  const before = JSON.parse(localStorage.getItem('dsb-bill-float-geom')!);
  const bar = q('Move bill photo');
  await act(async () => {
    bar.dispatchEvent(ev('PointerDown', 100, 100));
    bar.dispatchEvent(ev('PointerMove', 90, 80));
    bar.dispatchEvent(ev('PointerUp', 90, 80));
  });
  const moved = JSON.parse(localStorage.getItem('dsb-bill-float-geom')!);
  expect(moved.y).toBe(before.y - 20);
  const corner = q('Resize bill photo');
  await act(async () => {
    corner.dispatchEvent(ev('PointerDown', 0, 0));
    corner.dispatchEvent(ev('PointerMove', -40, -30));
    corner.dispatchEvent(ev('PointerUp', -40, -30));
  });
  const sized = JSON.parse(localStorage.getItem('dsb-bill-float-geom')!);
  expect(sized.w).toBe(moved.w - 40);
  expect(sized.h).toBe(moved.h - 30);
  await act(async () => q('Hide bill photo').click());
  expect(q('Bill photo')).toBeNull();
  await act(async () => q('Show bill photo').click());
  expect(q('Bill photo')).not.toBeNull();
});

test('nothing shows without photos', async () => {
  await act(async () => render(<BillPhotoFloat images={[]} />, host));
  expect(host.innerHTML).toBe('');
});
