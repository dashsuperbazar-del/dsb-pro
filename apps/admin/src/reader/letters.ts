/** The signs the reading model knows, in its order; 0 is "nothing here". */
export const SIGNS =
  '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~₹×½¼¾° ';
export const CLASSES = SIGNS.length + 1;

export type Read = {
  text: string;
  /** 0 to 1. */
  sure: number;
  /** Where each sign is, 0 to 1 along the piece. */
  at: number[];
};

/** The likeliest sign at each step, repeats joined. */
export function plainText(p: Float32Array, from: number, steps: number): Read {
  let text = '';
  let sum = 0;
  let last = 0;
  const at: number[] = [];
  for (let t = 0; t < steps; t++) {
    const row = from + t * CLASSES;
    let best = 0;
    for (let c = 1; c < CLASSES; c++) if (p[row + c]! > p[row + best]!) best = c;
    if (best && best !== last) {
      text += SIGNS[best - 1];
      at.push((t + 0.5) / steps);
      sum += p[row + best]!;
    }
    last = best;
  }
  return { text, sure: at.length ? sum / at.length : 0, at };
}
