import { plainFigure } from './figures';
import { partOf } from './glued';
import type { Row, Word } from './rows';
import { isUnit } from './said';

/** What a unit in front of a name is read as in quick writing: "3 ky Suji", "5 pres Badi". Fewer shapes than for a unit
 * behind the count: a short word there may as well be the name. */
const SHAPES: [unit: string, shape: RegExp][] = [
  ['kg', /^(?:k[gqyp9]?|[hl][gqy9]|6[gqy])$/i],
  ['pkt', /^p(?:k[a-z]{1,2}|[ricln][cektls]s?|ckt)$/i],
  ['pcs', /^p[ces]?[esr]$/i],
  ['Dz', /^d(?:[zsr3]|o[z2s]|zn)$/i],
  ['pudi', /^pu[dt](?:i?[isyl]|ia|iya)s?$/i],
];
const unitIn = (t: string) =>
  isUnit(t) ? t : (SHAPES.find(([, shape]) => shape.test(t))?.[0] ?? null);
const isName = (w: Word | undefined) => !!w && /^\W*[a-z]{2}/i.test(w.text) && !isUnit(w.text);
/** The last figure of the line, in paise: what the amount most likely is. */
const amountIn = (words: Word[]) => {
  const figure = words.findLast((w, i) => i > 0 && /\d{2}/.test(w.text));
  const n = figure ? plainFigure(figure.text) : null;
  return n ? Math.round(n * 100) : 0;
};
type Start = { words: Word[]; qty: number; unit: string; plain: boolean };
const flat = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** The count and its unit a line begins with, however the unit was read. */
function startOf(words: Word[]): Start | null {
  const [a, b] = words;
  const text = a?.text ?? '';
  const [, alone] = /^(\d{1,3}(?:\.\d{1,2})?)$/.exec(text) ?? [];
  if (alone) {
    const unit = b && isName(words[2]) ? unitIn(b.text) : null;
    return unit
      ? { words: [a!, { ...b!, text: unit }, ...words.slice(2)], qty: Number(alone), unit, plain: unit === b!.text } // prettier-ignore
      : null;
  }
  // "3ky", and "ikg": a one that was read as a letter. "Ino" is a name.
  const [, figure, letters] = /^(\d{1,3}|[il|](?=[a-z]{2}))([a-z]{1,5})$/i.exec(text) ?? [];
  const unit = letters && isName(b) ? unitIn(letters) : null;
  if (!figure || !unit || (/\D/.test(figure) && !/^k/i.test(unit))) return null;
  const n = figure.length;
  const digits = /\d/.test(figure) ? figure : '1';
  const own = [
    { ...partOf(a!, 0, n), text: digits },
    { ...partOf(a!, n), text: unit },
  ];
  return { words: [...own, ...words.slice(1)], qty: Number(digits), unit, plain: digits === figure && unit === letters }; // prettier-ignore
}

/** Whoever writes the count first does so on every line. Where most lines of a bill begin with one, those whose unit was
 * read badly are taken the same way, if the amount divides by the count: "3 ky Suji 120" is "3 kg Suji 120". And where the
 * others count in kilos, "314 Maida 126" is "3 kg", for 126 does not divide by 314.
 *
 * Only what was hard to read is taken for something else, and never what a name of the shop begins with: "5 LG Hing" is no
 * 5 kg of Hing. Nor a figure that the usual price explains as it stands (`costs`): "24 Rin soap 90".
 */
export function quickCounts(
  rows: Row[],
  names: string[] = [],
  costs: (name: string, qty: number, paise: number) => boolean = () => false,
): Row[] {
  const starts = names.map(flat);
  const clear = 0.9;
  /** The word taken for a unit, and the next one: neither read for sure, nor what a name of the shop begins with. */
  const unsure = ([a, b, c]: Word[], start: Start) => {
    const apart = /^[\d.]+$/.test(a!.text);
    const [unit, next] = apart ? [b!, c] : [a!, b];
    const own = flat(apart ? unit.text : unit.text.replace(/^(?:\d+|.)/, '')) + flat(next!.text).slice(0, 3); // prettier-ignore
    return start.plain || (unit.piece.sure < clear && !starts.some((n) => n.startsWith(own)));
  };
  const fair = (amount: number, qty: number) => qty > 0 && amount % (qty * 50) === 0;
  const lines = rows.flatMap((row) => {
    const amount = amountIn(row.words);
    if (!amount || !/[a-z]{2}/i.test(row.text)) return [];
    const start = startOf(row.words);
    const good = !!start && unsure(row.words, start) && (start.plain || fair(amount, start.qty));
    return [{ row, amount, start: good ? start : null }];
  });
  const good = lines.filter((l) => l.start);
  if (good.length < 2 || good.length * 2 < lines.length) return rows;
  const kilos = good.filter((l) => /^k/i.test(l.start!.unit)).length;
  const now = new Map<Row, Word[]>();
  for (const { row, amount, start } of lines) {
    if (start) {
      if (!start.plain) now.set(row, start.words);
      continue;
    }
    const [a, ...rest] = row.words;
    const [, figure] = /^(\d)(?:[14][469gq]|[14])$/.exec(a?.text ?? '') ?? [];
    if (!figure || kilos < 2 || !isName(rest[0]) || a!.piece.sure >= clear) continue;
    const all = Number(a!.text);
    if (!fair(amount, Number(figure)) || fair(amount, all)) continue;
    if (!costs(rest.map((w) => w.text).join(' '), all, amount))
      now.set(row, [partOf(a!, 0, 1), { ...partOf(a!, 1), text: 'kg' }, ...rest]);
  }
  return rows.map((row) => {
    const words = now.get(row);
    return words ? { ...row, words, text: words.map((w) => w.text).join(' ') } : row;
  });
}
