import type { Box } from './pixels';

type P = [number, number];
const cross = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

function hull(points: P[]): P[] {
  const s = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (s.length < 3) return s;
  const half = (list: P[]) => {
    const out: P[] = [];
    for (const p of list) {
      while (out.length > 1 && cross(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop();
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(s), ...half(s.reverse())];
}

/** The smallest box around the points, its long way along the text (nearest to level). */
function smallest(points: P[]): Box {
  const h = hull(points);
  let best: Box | null = null;
  for (let i = 0; i < h.length; i++) {
    const p = h[i]!;
    const q = h[(i + 1) % h.length]!;
    let a = Math.atan2(q[1] - p[1], q[0] - p[0]);
    // Level within 45 degrees either way.
    a -= Math.round(a / (Math.PI / 2)) * (Math.PI / 2);
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, y] of h) {
      const u = x * cos + y * sin;
      const v = -x * sin + y * cos;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      v0 = Math.min(v0, v);
      v1 = Math.max(v1, v);
    }
    const w = u1 - u0;
    const t = v1 - v0;
    if (!best || w * t < best.w * best.h) {
      const u = (u0 + u1) / 2;
      const v = (v0 + v1) / 2;
      best = { cx: u * cos - v * sin, cy: u * sin + v * cos, w, h: t, a };
    }
  }
  return best!;
}

const SURE = 0.3;
const BOX_SURE = 0.5;
const GROW = 1.6;

/** The pieces of writing in the finder's answer: `map` says how likely each dot is part of one. In dots of the photo. */
export function boxesFrom(map: Float32Array, w: number, h: number, sx: number, sy: number): Box[] {
  const seen = new Uint8Array(w * h);
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && map[y * w + x]! > SURE;
  const out: Box[] = [];
  const stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] || map[start]! <= SURE) continue;
    stack.push(start);
    seen[start] = 1;
    let sum = 0;
    let n = 0;
    const edge: P[] = [];
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      const y = (i - x) / w;
      sum += map[i]!;
      n++;
      if (!on(x - 1, y) || !on(x + 1, y) || !on(x, y - 1) || !on(x, y + 1))
        edge.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]);
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if (on(x + dx, y + dy) && !seen[(y + dy) * w + x + dx]) {
            seen[(y + dy) * w + x + dx] = 1;
            stack.push((y + dy) * w + x + dx);
          }
    }
    if (n < 12 || sum / n < BOX_SURE) continue;
    const b = smallest(edge);
    if (Math.min(b.w, b.h) < 3) continue;
    // The finder marks the core of a line; the letters reach further out.
    const more = (b.w * b.h * GROW) / (2 * (b.w + b.h));
    const s = (sx + sy) / 2;
    out.push({
      cx: b.cx * sx,
      cy: b.cy * sy,
      w: (b.w + 2 * more) * s,
      h: (b.h + 2 * more) * s,
      a: b.a,
    });
  }
  return out;
}

/** Most of the writing stands on its side: the photo is a quarter turn off. */
export function onItsSide(boxes: Box[]): boolean {
  let level = 0;
  let upright = 0;
  for (const b of boxes) {
    if (b.w > b.h * 1.8) level += b.w;
    else if (b.h > b.w * 1.8) upright += b.h;
  }
  return upright > level;
}
