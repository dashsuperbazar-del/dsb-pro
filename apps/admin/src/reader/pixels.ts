/** A picture as plain numbers: 4 per dot (red, green, blue, unused), row by row. */
export type Pixels = { w: number; h: number; data: Uint8ClampedArray };
/** A piece of writing: its middle, its size along and across the text, and its slope (radians, down to the right is +). */
export type Box = {
  cx: number;
  cy: number;
  w: number;
  h: number;
  a: number;
  /** How many times wider than it is the reader gets to see it. */
  wide?: number;
};

/** Turned a quarter `turns` times, clockwise. */
export function turned(p: Pixels, turns: number): Pixels {
  const t = ((turns % 4) + 4) % 4;
  if (!t) return p;
  const [w, h] = t === 2 ? [p.w, p.h] : [p.h, p.w];
  const from = new Uint32Array(p.data.buffer, p.data.byteOffset, p.w * p.h);
  const data = new Uint8ClampedArray(w * h * 4);
  const to = new Uint32Array(data.buffer);
  for (let y = 0; y < p.h; y++)
    for (let x = 0; x < p.w; x++) {
      const at =
        t === 1
          ? x * w + (w - 1 - y)
          : t === 2
            ? (h - 1 - y) * w + (w - 1 - x)
            : (h - 1 - x) * w + y;
      to[at] = from[y * p.w + x]!;
    }
  return { w, h, data };
}

/** The models take blue, green, red planes, from -1 to 1. */
const put = (out: Float32Array, at: number, plane: number, r: number, g: number, b: number) => {
  out[at] = b / 127.5 - 1;
  out[at + plane] = g / 127.5 - 1;
  out[at + 2 * plane] = r / 127.5 - 1;
};

/** The whole picture for finding the writing: `w` × `h` dots, each the average of the ones it covers. */
export function forFinding(p: Pixels, w: number, h: number): Float32Array {
  const out = new Float32Array(3 * w * h);
  const sx = p.w / w;
  const sy = p.h / h;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      // As many samples as the shrinking asks for: skipping dots would break thin pen lines.
      const nx = Math.max(1, Math.ceil(sx));
      const ny = Math.max(1, Math.ceil(sy));
      let r = 0;
      let g = 0;
      let b = 0;
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const c = at(p, (x + (i + 0.5) / nx) * sx - 0.5, (y + (j + 0.5) / ny) * sy - 0.5);
          r += c[0];
          g += c[1];
          b += c[2];
        }
      const n = nx * ny;
      put(out, y * w + x, w * h, r / n, g / n, b / n);
    }
  return out;
}

const dot: [number, number, number] = [0, 0, 0];
/** The colour between dots. */
function at(p: Pixels, x: number, y: number): [number, number, number] {
  const cx = Math.min(p.w - 1, Math.max(0, x));
  const cy = Math.min(p.h - 1, Math.max(0, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(p.w - 1, x0 + 1);
  const y1 = Math.min(p.h - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;
  const a = (y0 * p.w + x0) * 4;
  const b = (y0 * p.w + x1) * 4;
  const c = (y1 * p.w + x0) * 4;
  const d = (y1 * p.w + x1) * 4;
  for (let k = 0; k < 3; k++)
    dot[k] =
      (p.data[a + k]! * (1 - fx) + p.data[b + k]! * fx) * (1 - fy) +
      (p.data[c + k]! * (1 - fx) + p.data[d + k]! * fx) * fy;
  return dot;
}

export const LINE = 48;
/** How wide a piece is when it is 48 dots high. */
export const lineWidth = (b: Box) =>
  Math.max(16, Math.min(1600, Math.ceil((b.w / b.h) * LINE * (b.wide ?? 1))));

/** One piece of writing, straightened, written into a batch of pieces `width` wide. The rest stays 0, as in training. */
export function forReading(p: Pixels, b: Box, out: Float32Array, n: number, width: number): void {
  const w = Math.min(width, lineWidth(b));
  const cos = Math.cos(b.a);
  const sin = Math.sin(b.a);
  const step = b.h / LINE;
  const m = Math.max(1, Math.min(4, Math.round(step)));
  const plane = LINE * width;
  for (let y = 0; y < LINE; y++)
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let bl = 0;
      for (let j = 0; j < m; j++)
        for (let i = 0; i < m; i++) {
          const u = ((x + (i + 0.5) / m) / w - 0.5) * b.w;
          const v = ((y + (j + 0.5) / m) / LINE - 0.5) * b.h;
          const c = at(p, b.cx + u * cos - v * sin - 0.5, b.cy + u * sin + v * cos - 0.5);
          r += c[0];
          g += c[1];
          bl += c[2];
        }
      const q = m * m;
      put(out, n * 3 * plane + y * width + x, plane, r / q, g / q, bl / q);
    }
}
