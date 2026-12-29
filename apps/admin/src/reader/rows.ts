import type { Page, Piece } from './see';

/** One word of a line, and where it is on the upright photo. */
export type Word = {
  text: string;
  x0: number;
  x1: number;
  piece: Piece;
  from: number;
  to: number;
  /** Its first letter in the text of the piece. */
  first: number;
};
/** One written line of the bill. `top` to `right` are its edges on the upright photo. */
export type Row = {
  page: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
  words: Word[];
  text: string;
};

function wordsOf(piece: Piece): Word[] {
  const out: Word[] = [];
  const left = piece.cx - (piece.w / 2) * Math.cos(piece.a);
  const wide = piece.w * Math.cos(piece.a);
  const re = /[^\s|]+/g;
  // "255.00KG": a figure and its unit, written together. "Total28,840": the word and the figure.
  for (const m of piece.text.matchAll(re)) {
    const parts =
      /^(\d[\d.,]*)([a-zA-Z]{2,})\.?$/.exec(m[0]) ?? /^(\w*total\W?)(\d.*)$/i.exec(m[0]);
    let i = m.index;
    const [one, two] = parts ? [parts[1]!, parts[2]!] : [m[0], ''];
    // Where one word goes on into the other they are cut between the two letters: the "l" of "Total900" is no 1.
    const cut = two ? (piece.at[i + one.length - 1]! + piece.at[i + one.length]!) / 2 : 0;
    for (const text of two ? [one, two] : [one]) {
      const first = i;
      const a = piece.at[i] ?? 0;
      const b = piece.at[i + text.length - 1] ?? 1;
      i += text.length;
      const half = 0.5 / Math.max(1, piece.text.length);
      const from = Math.max(0, Math.floor(a * piece.steps) - 2);
      const to = Math.min(piece.steps, Math.ceil(b * piece.steps) + 2);
      const at = Math.round(cut * piece.steps);
      out.push({
        text,
        first,
        x0: left + Math.max(0, a - half) * wide,
        x1: left + Math.min(1, b + half) * wide,
        piece,
        from: two && first > m.index ? at : from,
        to: two && first === m.index ? at : to,
      });
    }
  }
  return out;
}

const middle = (list: number[]) => [...list].sort((a, b) => a - b)[list.length >> 1] ?? 0;

const SIDE = 0.25;
/** The pieces of a page as lines, top to bottom. Paper curls and photos lean, so each line is followed by its own slope. */
export function rowsOf(page: Page, n: number): Row[] {
  const list = [...page.pieces].sort((a, b) => a.cx - b.cx);
  const tall = middle(list.map((p) => p.h));
  // Only longer pieces say how the lines lean; the five nearest count, those beside it less than those above and below:
  // curled paper leans one way at the left and another at the right. Worked out once for each piece.
  const long = list.filter((p) => p.w > p.h * 2);
  const slopes = new Map(
    list.map((at) => {
      const far = (p: Piece) => Math.abs(p.cy - at.cy) + Math.abs(p.cx - at.cx) * SIDE;
      const near = long
        .map((p) => ({ a: p.a, d: far(p) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 5);
      return [at, Math.tan(middle(near.map((p) => p.a)))];
    }),
  );
  const slope = (at: Piece) => slopes.get(at)!;
  const lines: Piece[][] = [];
  for (const p of list) {
    let best: Piece[] | null = null;
    let least = 0.55;
    for (const line of lines) {
      const last = line.at(-1)!;
      // Side by side, not above each other.
      if (p.cx - p.w / 2 < last.cx + last.w / 2 - 0.45 * Math.min(p.w, last.w)) continue;
      const lean = (slope(last) + slope(p)) / 2;
      const off =
        Math.abs(p.cy - (last.cy + (p.cx - last.cx) * lean)) /
        Math.max(tall * 0.7, Math.min(p.h, last.h));
      if (off < least) {
        least = off;
        best = line;
      }
    }
    if (best) best.push(p);
    else lines.push([p]);
  }
  const rows = lines.map((line): Row & { v: number } => {
    const words = line.flatMap(wordsOf);
    const edge = (p: Piece, side: number) =>
      p.cy + side * ((p.h / 2) * Math.cos(p.a) + Math.abs((p.w / 2) * Math.sin(p.a)));
    const lean = slope(line[0]!);
    return {
      page: n,
      top: Math.min(...line.map((p) => edge(p, -1))),
      bottom: Math.max(...line.map((p) => edge(p, 1))),
      left: Math.min(...words.map((w) => w.x0), page.w),
      right: Math.max(...words.map((w) => w.x1), 0),
      words,
      text: words.map((w) => w.text).join(' '),
      // Where the line would cross the middle of the page.
      v: middle(line.map((p) => p.cy + (page.w / 2 - p.cx) * lean)),
    };
  });
  return rows
    .filter((r) => r.words.length)
    .sort((a, b) => a.v - b.v)
    .map((r) => ({
      page: r.page,
      top: r.top,
      bottom: r.bottom,
      left: r.left,
      right: r.right,
      words: r.words,
      text: r.text,
    }));
}
