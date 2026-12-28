import { expect, test } from 'vitest';
import { fakePage } from './fakePage';
import { CLASSES, SIGNS } from './letters';
import { unsqueezed, type Models, type Piece } from './see';

// Owner, 28 Dec: long names squeezed into a narrow column were read as "Bifg gste i". Stretched, they can be read.
const page = (names: [string, number][]) =>
  fakePage(names.map(([t, sure], i) => [t, 50, 60 + i * 40, { sure }])).pieces;
/** A model that reads `text` when the piece is stretched enough, else something doubtful. */
const model = (text: string, from: number): Models & { asked: number[] } => {
  const asked: number[] = [];
  return {
    asked,
    find: async () => new Float32Array(0),
    read: async (_, n, width) => {
      asked.push(width);
      const steps = 60;
      const p = new Float32Array(n * steps * CLASSES).fill(0.0001);
      for (let k = 0; k < n; k++)
        [...text].forEach((s, i) => {
          p[(k * steps + i * 2) * CLASSES + SIGNS.indexOf(s) + 1] = width >= from ? 0.97 : 0.5;
          p[(k * steps + i * 2 + 1) * CLASSES] = 0.99;
        });
      return { p, steps };
    },
  };
};
const dots = { w: 10, h: 10, data: new Uint8ClampedArray(400) };
const say = (list: Piece[]) => list.map((x) => x.text);
const CLEAR: [string, number][] = [['Desi Chana', 0.99], ['20 pkt', 0.98], ['55.80', 0.99]]; // prettier-ignore

test('a doubtful piece on a printed page is read again, wider; the clear ones are left alone', async () => {
  const m = model('Badi Mini', 300);
  const out = await unsqueezed(m, dots, page([...CLEAR, ['Bif gst i', 0.4]]));
  expect(say(out)).toEqual(['Desi Chana', '20 pkt', '55.80', 'Badi Mini']);
  expect(out[3]!.sure).toBeGreaterThan(0.93);
  // Where it is on the photo stays the same.
  expect(out[3]).toMatchObject({ cx: page([...CLEAR, ['Bif gst i', 0.4]])[3]!.cx });
});
test('a figure is never taken from a second reading: it would look surer than it is', async () => {
  const m = model('109.00/Kg', 1);
  for (const t of ['218.00/Kg', '9,810.00', 'Rs 340 only']) {
    const out = await unsqueezed(m, dots, page([...CLEAR, [t, 0.6]]));
    expect(out[3]!.text).toBe(t);
    expect(out[3]!.sure).toBeCloseTo(0.6);
  }
});
test('no surer when stretched: it stays as it was', async () => {
  const out = await unsqueezed(model('Other', 9999), dots, page([...CLEAR, ['Bif gst i', 0.6]]));
  expect(say(out)[3]).toBe('Bif gst i');
});
test('handwriting is not stretched, nor is a page where all is clear', async () => {
  const m = model('Badi Mini', 1);
  const hand = page([['Sabun', 0.8], ['Chai', 0.7], ['Tel 2', 0.95]]); // prettier-ignore
  expect(await unsqueezed(m, dots, hand)).toBe(hand);
  const clear = page(CLEAR);
  expect(await unsqueezed(m, dots, clear)).toBe(clear);
  expect(m.asked).toEqual([]);
});
