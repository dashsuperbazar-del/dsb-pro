import { CLASSES, SIGNS, plainText } from './letters';
import type { Page, Piece } from './see';

/** For tests: writing at a place on a page, in pixels, as the models would have read it. */
export type Put = [
  text: string,
  x: number,
  y: number,
  more?: { size?: number; sure?: number; or?: Record<number, string>; sharp?: boolean },
];

/** A page made of written pieces. `or` gives the second reading of a sign: { 0: '4' } = the first may be a 4. `sharp`: each
 * sign is seen in one step only. */
export function fakePage(put: Put[], w = 1000, h = 1400): Page {
  return {
    turns: 0,
    w,
    h,
    pieces: put.map(([text, x, y, more = {}]): Piece => {
      const { size = 30, sure = 0.97, or = {}, sharp } = more;
      // Two steps a sign, then a step without one: the way the reader spaces them.
      const steps = text.length * 3;
      const p = new Float32Array(steps * CLASSES).fill(0.0001);
      const at = (s: number, sign: string, v: number) =>
        (p[s * CLASSES + SIGNS.indexOf(sign) + 1] = v);
      [...text].forEach((sign, i) => {
        for (const s of sharp ? [i * 3] : [i * 3, i * 3 + 1]) {
          at(s, sign, sure);
          if (or[i]) at(s, or[i]!, (1 - sure) * 0.9);
        }
        for (const s of sharp ? [1, 2] : [2]) p[(i * 3 + s) * CLASSES] = 0.99;
      });
      const wide = text.length * size * 0.55;
      return {
        cx: x + wide / 2,
        cy: y,
        w: wide,
        h: size,
        a: 0,
        ...plainText(p, 0, steps),
        p,
        steps,
      };
    }),
  };
}
