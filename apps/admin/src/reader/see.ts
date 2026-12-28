import { boxesFrom, onItsSide } from './boxes';
import { CLASSES, plainText, type Read } from './letters';
import { LINE, forFinding, forReading, lineWidth, turned, type Box, type Pixels } from './pixels';

/** The two models, wherever they run. */
export type Models = {
  /** How likely each dot of the picture is writing; the answer has the same size. */
  find(input: Float32Array, w: number, h: number): Promise<Float32Array>;
  /** For each of `n` pieces and each step along it, how likely every sign is. */
  read(input: Float32Array, n: number, width: number): Promise<{ p: Float32Array; steps: number }>;
};
/** A piece of writing and what it says. `p` is kept so that a doubtful figure can be looked at again. */
export type Piece = Box & Read & { p: Float32Array; steps: number };
export type Page = {
  /** Quarter turns, clockwise, that put the photo upright. */
  turns: number;
  w: number;
  h: number;
  pieces: Piece[];
};

/** The long side the finder works on. More costs time and splits big handwriting into parts. */
const FIND_SIDE = 1120;
const BATCH = 6;

async function findBoxes(m: Models, p: Pixels): Promise<Box[]> {
  const s = Math.min(1, FIND_SIDE / Math.max(p.w, p.h));
  const w = Math.max(32, Math.round((p.w * s) / 32) * 32);
  const h = Math.max(32, Math.round((p.h * s) / 32) * 32);
  return boxesFrom(await m.find(forFinding(p, w, h), w, h), w, h, p.w / w, p.h / h);
}

async function readBoxes(m: Models, p: Pixels, boxes: Box[]): Promise<Piece[]> {
  const sorted = [...boxes].sort((a, b) => lineWidth(a) - lineWidth(b));
  const some: Box[][] = [];
  // Longest first, so that several readers finish at about the same time.
  for (let i = sorted.length; i > 0; i -= BATCH) some.push(sorted.slice(Math.max(0, i - BATCH), i));
  const read = async (list: Box[]) => {
    const width = Math.max(64, Math.ceil(lineWidth(list.at(-1)!) / 32) * 32);
    const input = new Float32Array(list.length * 3 * LINE * width);
    list.forEach((b, n) => forReading(p, b, input, n, width));
    const { p: all, steps } = await m.read(input, list.length, width);
    return list.map((b, n): Piece => {
      const mine = Math.min(steps, Math.ceil((lineWidth(b) / width) * steps));
      const from = n * steps * CLASSES;
      const own = all.slice(from, from + mine * CLASSES);
      return { ...b, ...plainText(own, 0, mine), p: own, steps: mine };
    });
  };
  return (await Promise.all(some.map(read))).flat();
}

const goodness = (list: Piece[]) => {
  let sum = 0;
  let n = 0;
  for (const x of list) {
    sum += x.sure * x.text.length;
    n += Math.max(1, x.text.length);
  }
  return n ? sum / n : 0;
};

/** Surely read, for print. */
const SURE = 0.93;
/** Two letters together, and no figure of three digits or with a dot in it: a name, not a rate or an amount. */
const NAME = /^(?!.*(?:\d{3}|\d[.,/]\s?\d)).*[a-z]{2}/i;
/**
 * A long name printed into a narrow column has letters squeezed to half their width, which the model cannot tell apart.
 * Such a piece is read again as if it were wider. Only on a printed page, where nearly everything else is read surely:
 * handwriting is not squeezed, and would only look surer than it is.
 */
export async function unsqueezed(m: Models, p: Pixels, pieces: Piece[]): Promise<Piece[]> {
  const long = pieces.filter((x) => x.text.trim().length > 2);
  const again = pieces.filter((x) => x.sure < SURE && x.w > x.h * 2);
  if (!again.length || long.filter((x) => x.sure >= SURE).length < long.length * 0.6) return pieces;
  const best = new Map<Piece, Piece>(again.map((x) => [x, x]));
  for (const wide of [2, 3]) {
    const left = again.filter((x) => best.get(x)!.sure < SURE);
    const read = await readBoxes(
      m,
      p,
      left.map((x) => ({ cx: x.cx, cy: x.cy, w: x.w, h: x.h, a: x.a, wide })),
    );
    for (const x of left) {
      const now = read.find((r) => r.cx === x.cx && r.cy === x.cy)!;
      // A name only: a rate or an amount that looks surer than it is would go in without a mark.
      if (NAME.test(x.text) && now.sure > best.get(x)!.sure + 0.05) best.set(x, now);
    }
  }
  return pieces.map((x) => best.get(x) ?? x);
}

/** Finds and reads all writing on one photo, whichever way it was held. */
export async function seePage(m: Models, photo: Pixels): Promise<Page> {
  let turns = 0;
  let p = photo;
  let boxes = await findBoxes(m, p);
  if (onItsSide(boxes)) {
    turns = 1;
    p = turned(photo, 1);
    boxes = await findBoxes(m, p);
  }
  // Right way up or on its head: a few pieces of a word or two, read both ways, tell.
  const long = boxes.filter((b) => b.w > b.h * 2.5).sort((a, b) => lineWidth(a) - lineWidth(b));
  const mid = Math.max(0, (long.length - BATCH) >> 1);
  const probe = long.slice(mid, mid + BATCH);
  const up = goodness(await readBoxes(m, p, probe));
  const down = goodness(
    await readBoxes(
      m,
      p,
      probe.map((b) => ({ ...b, a: b.a + Math.PI })),
    ),
  );
  if (down > up + 0.05) {
    turns += 2;
    p = turned(p, 2);
    boxes = await findBoxes(m, p);
  }
  const pieces = (await unsqueezed(m, p, await readBoxes(m, p, boxes))).filter((x) =>
    x.text.trim(),
  );
  return { turns, w: p.w, h: p.h, pieces };
}
