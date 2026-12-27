import type { PhotoStrip } from '@dsb-pro/adapters';

export type CutOut = { url: string; wide: number; tall: number };

/** The part of the turned photo a line is on, in pixels, with a little of the lines around it. */
export function cutArea(s: PhotoStrip, wide: number, tall: number) {
  const [w, h] = (s.turn ?? 0) % 2 ? [tall, wide] : [wide, tall];
  const px = (percent: number, of: number) =>
    Math.round((Math.min(100, Math.max(0, percent)) / 100) * of);
  const x = px((s.left ?? 0) - 1.5, w);
  const y = px(s.top - 1.5, h);
  return {
    w,
    h,
    x,
    y,
    wide: Math.max(1, px((s.right ?? 100) + 1.5, w) - x),
    tall: Math.max(1, px(s.bottom + 1.5, h) - y),
  };
}

/** Cuts a line out of a bill photo and puts it upright. The whole photo is not kept in memory for it. */
export async function cutOut(photo: Blob, s: PhotoStrip): Promise<CutOut> {
  const bitmap = await createImageBitmap(photo);
  try {
    const { w, h, x, y, wide, tall } = cutArea(s, bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = wide;
    canvas.height = tall;
    const ctx = canvas.getContext('2d')!;
    ctx.translate(-x, -y);
    const turn = s.turn ?? 0;
    if (turn) {
      ctx.translate(turn === 3 ? 0 : w, turn === 1 ? 0 : h);
      ctx.rotate((turn * Math.PI) / 2);
    }
    ctx.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((yes) => canvas.toBlob(yes, 'image/webp', 0.85));
    if (!blob) throw new Error('no cut-out');
    return { url: URL.createObjectURL(blob), wide, tall };
  } finally {
    bitmap.close();
  }
}
