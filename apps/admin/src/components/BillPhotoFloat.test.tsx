// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { BillDocumentPreview } from './BillDocumentPreview';
import { BillPhotoFloat } from './BillPhotoFloat';

vi.mock('@dsb-pro/adapters', () => ({ readBillDocument: vi.fn() }));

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

test('audit, 22 Dec: a place remembered from a wider screen is brought back into view', async () => {
  localStorage.setItem('dsb-bill-float-geom', JSON.stringify({ x: 5000, y: 4000, w: 300, h: 300 }));
  await act(async () => render(<BillPhotoFloat images={[new Blob(['a'])]} />, host));
  const box = q('Bill photo');
  expect(parseFloat(box.style.left) + parseFloat(box.style.width)).toBeLessThanOrEqual(innerWidth);
  expect(parseFloat(box.style.top) + parseFloat(box.style.height)).toBeLessThanOrEqual(innerHeight);
  // Turned while it is open.
  const [w, h] = [innerWidth, innerHeight];
  Object.assign(window, { innerWidth: 360, innerHeight: 640 });
  await act(async () => {
    window.dispatchEvent(new Event('resize'));
  });
  expect(parseFloat(box.style.left) + parseFloat(box.style.width)).toBeLessThanOrEqual(360);
  Object.assign(window, { innerWidth: w, innerHeight: h });
});

test('owner, 26 Dec: + and − zoom the photo, two fingers do too, and it stays zoomed on the next photo', async () => {
  const images = [new Blob(['a']), new Blob(['b'])];
  await act(async () => render(<BillPhotoFloat images={images} />, host));
  const width = () => q('Bill photo').querySelector<HTMLElement>('.turned-photo')!.style.width;
  const tap = (l: string) => act(async () => q(l).click());
  const off = (l: string) => (q(l) as HTMLButtonElement).disabled;
  expect(width()).toBe('100%');
  expect(off('Zoom out')).toBe(true);
  await tap('Zoom in');
  expect(width()).toBe('150%');
  await tap('Next bill photo');
  expect(width()).toBe('150%');
  await tap('Zoom out');
  expect(width()).toBe('100%');
  for (let n = 0; n < 6; n++) await tap('Zoom in');
  expect(width()).toBe('600%');
  expect(off('Zoom in')).toBe(true);

  // Two fingers: half as far apart = half the size; never smaller than the window.
  const view = q('Bill photo').querySelector('.bill-float-img')!;
  const touch = (type: string, ...x: number[]) =>
    act(async () => {
      const touches = x.map((clientX) => ({ clientX, clientY: 0 }));
      view.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { touches }));
    });
  await touch('touchstart', 0, 100);
  await touch('touchmove', 0, 50);
  expect(width()).toBe('300%');
  await touch('touchmove', 0, 1);
  expect(width()).toBe('100%');
  // One finger only moves the photo.
  await touch('touchend', 0);
  await touch('touchmove', 80);
  expect(width()).toBe('100%');
});

test('owner, 26 Dec: ↺ turns one photo a quarter at a time, in the form and the viewer too', async () => {
  const [a, b] = [new Blob(['a']), new Blob(['b'])];
  await act(async () =>
    render(
      <>
        <BillPhotoFloat images={[a, b]} />
        <BillDocumentPreview blob={a} name="bill.webp" />
      </>,
      host,
    ),
  );
  const img = () => q('Bill photo').querySelector('img')!;
  const inForm = () => host.querySelector<HTMLElement>('.bill-photo-inline img')!;
  await vi.waitFor(() => expect(inForm()).not.toBeNull());
  // A photo twice as wide as it is high.
  Object.defineProperties(img(), { naturalWidth: { value: 200 }, naturalHeight: { value: 100 } });
  await act(async () => void img().dispatchEvent(new Event('load')));
  expect(img().style.transform).toBe('');
  const turn = () => act(async () => q('Turn bill photo').click());
  await turn();
  expect(img().style.transform).toContain('rotate(270deg)');
  expect(img().style.width).toBe('200%'); // its height, now the width, fills the window
  expect(inForm().style.transform).toContain('rotate(270deg)');
  await act(async () => q('Next bill photo').click());
  expect(img().style.transform).toBe('');
  await act(async () => q('Previous bill photo').click());
  expect(img().style.transform).toContain('rotate(270deg)');
  await turn();
  expect(img().style.transform).toContain('rotate(180deg)');
  expect(img().style.width).toBe('100%');
  await turn();
  await turn();
  expect(img().style.transform).toBe('');
});
