import { plainFigure } from './figures';
import { partOf } from './glued';
import type { Row, Word } from './rows';
import { isUnit } from './said';

/** What a unit in front of a name is read as in quick writing: "3 ky Suji", "5 pres Badi". Fewer shapes than for a unit
 * behind the count: a short word there may as well be the name. */
const SHAPES: [unit: string, shape: RegExp][] = [
  ['kg', /^(?:k[gqyp9]?|[hl][gqy9]|6[gqy])$/i],
  ['pkt', /^p(?:k[a-z]{1,2}|[ricln][cektls]s?|res|cks|ckt)$/i],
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
  // "3ky", and "ikg": a one that was read as a letter.
  const [, figure, letters] = /^(\d{1,3}|[il|](?=[a-z]{2}))([a-z]{1,5})$/i.exec(text) ?? [];
  const unit = letters && isName(b) ? unitIn(letters) : null;
  if (!figure || !unit) return null;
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
 * others count in kilos, "314 Maida 126" is "3 kg", for 126 does not divide by 314. */
export function quickCounts(rows: Row[]): Row[] {
  const lines = rows.flatMap((row) => {
    const amount = amountIn(row.words);
    return amount && /[a-z]{2}/i.test(row.text) ? [{ row, amount, start: startOf(row.words) }] : [];
  });
  const fair = (amount: number, qty: number) => qty > 0 && amount % (qty * 50) === 0;
  const good = lines.filter((l) => l.start && (l.start.plain || fair(l.amount, l.start.qty)));
  if (good.length < 2 || good.length * 2 < lines.length) return rows;
  const kilos = good.filter((l) => /^k/i.test(l.start!.unit)).length;
  const now = new Map<Row, Word[]>();
  for (const { row, amount, start } of lines) {
    if (start?.plain) continue;
    if (start) {
      if (fair(amount, start.qty)) now.set(row, start.words);
      continue;
    }
    const [a, ...rest] = row.words;
    const [, figure] = /^(\d)(?:[14][469gq]|[14])$/.exec(a?.text ?? '') ?? [];
    if (!figure || kilos < 2 || !isName(rest[0])) continue;
    if (fair(amount, Number(figure)) && !fair(amount, Number(a!.text)))
      now.set(row, [partOf(a!, 0, 1), { ...partOf(a!, 1), text: 'kg' }, ...rest]);
  }
  return rows.map((row) => {
    const words = now.get(row);
    return words ? { ...row, words, text: words.map((w) => w.text).join(' ') } : row;
  });
}
