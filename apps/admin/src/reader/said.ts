import { figuresIn } from './figures';
import { partOf } from './glued';
import type { Word } from './rows';

const UNITS =
  /^(kgs?|kilos?|gms?|g|ltrs?|l|ml|pcs?|ps|p|pes|pieces?|pkts?|pks?|pcks?|packets?|packs?|dzn?|dn|doz|dozens?|ctns?|cartons?|box|boxes|bx|bags?|bori|cases?|pett?i|bundles?|bdl|jars?|sets?|tins?|btls?|bottles?|nos?|strips?|pud(?:i|iya?)s?)\.?$/i;
export const isUnit = (t: string) => UNITS.test(t);

/** The count a line ends with, read from the shape of its unit: "-3Dn." is "- 3 Dz". */
export type Said = {
  name: string;
  qty: number;
  unit: string;
  /** The count as it looked, where the amount took another reading of it. */
  saw?: number;
  /** What stands behind it: "2 dz 4 pc", "5 dz 1", "10 dz +1". */
  more?: { qty: number; unit: string; free?: boolean };
};

/** What the last letters of quick writing are read as. A unit that is written out is no matter for this. */
const SHAPES: [unit: string, shape: RegExp][] = [
  ['Dz', /^(?:d[a-z]?|b[nrmu]|d[nrmu][a-z]|dozn?|doz)$/i],
  ['pcs', /^p(?:[ceesnmuri]|[ceinru][seznr])?$/i],
  ['kg', /^(?:6[pyqgj]?|[khlb][gqpy9]|k)$/i],
  ['case', /^[co0](?:[/lif1t]{1,2}[s5]|[s5])$/i],
];
/** Written out, and no size: the paper says it, whether the amount divides by it or not. */
const plain = (t: string) => isUnit(t) && !/^(?:kgs?|kilos?|gms?|g|ltrs?|l|ml|p)$/i.test(t);
/** What holds pieces: the first count of "2 dz 4 pc". */
const HOLDS = /^(?:d|pkt|pack|ct|cart|box|bx|bag|bori|case|pett?i|bundle|bdl)/i;
/** A price that is written: whole or half rupees for one. */
const fair = (paise: number, qty: number) => paise % (qty * 50) === 0;

/** The words before an amount end with a count. It stands only when the amount divides by it: the paper says no rate. */
export function countSaid(before: Word[], amount: number): Said | null {
  if (!before.length || amount <= 0) return null;
  const text = before.map((w) => w.text).join(' ');
  // A mark behind the unit is a dot or a dash of the row: "-206 -". A figure there may be one: "-3 pn 7".
  const m =
    /^(.*?(?:[a-z]{2}|[a-z]\d).*?)(\s*[-=~–:.]\s*|\s+|(?<=[a-z]))([\dl][\d]{0,2})(\s?)([a-z\d/]{0,4})(\s?[^a-z\d]+\s?(?:\d|1[01])?|\s(?:\d|1[01]))?$/i.exec(
      text,
    );
  if (!m) return null;
  const [front, gap, figure, space, rest] = m.slice(1) as [string, string, string, string, string];
  const tail = m[6] ?? '';
  // "2.5 kg" is no 5. "Badi 12 pcs - 5": the count is the 5.
  if ((gap === '.' && /\d$/.test(front)) || /[-=~–:]\s?\d/.test(tail)) return null;
  // "Parle G 5 x 48 pcs": the x is no part of the name.
  const name = front.replace(/(?:[^a-z\d)]|(?<=[^a-z])x)+$/i, '');
  const behind = Number(tail.replace(/\D/g, ''));
  const more = behind
    ? { more: { qty: behind, unit: '', ...(tail.includes('+') ? { free: true } : {}) } }
    : {};
  /** Where the figure ends and the unit begins: "156p" is 156 p or 15 kg. */
  const cuts = space && rest ? [figure.length] : [3, 2, 1].filter((n) => n <= figure.length);
  const ways = cuts.flatMap(
    (n): { digits: string; qty: number; unit: string; clear: boolean }[] => {
      const digits = figure.slice(0, n);
      const letters = figure.slice(n) + rest;
      const unit =
        SHAPES.find(([, shape]) => shape.test(letters))?.[0] ?? (plain(letters) ? letters : null);
      const qty = Number(digits.replace(/l/gi, '1'));
      if (!unit || !qty) return [];
      // "Mug 20 6" is six of the "Mug 20": only behind a dash may a 6 be the kg.
      if (/^\d+$/.test(letters) && !/[-=~–:]/.test(gap)) return [];
      // Without a dash or a space "Tide2p" and "Ariel1c5" are no counts.
      if (!gap && (unit !== 'Dz' || letters.length < 2)) return [];
      const clear = plain(letters);
      if (qty === 1 && unit !== 'case' && !clear) return [];
      return [{ digits, qty, unit, clear }];
    },
  );
  // "2 dz 4 pc": both are counted, 28 pieces.
  const dozens = /^(.*[a-z)\d][^a-z\d]*?)(?<!\d)(\d{1,3})\s?([a-z/]{2,8})\W*$/i.exec(front);
  const few = ways.find((w) => /^(?:p|dz|doz)/i.test(w.unit) && w.unit !== dozens?.[3]);
  if (dozens && few && HOLDS.test(dozens[3]!) && isUnit(dozens[3]!) && /[a-z]{2}/i.test(dozens[1]!))
    return {
      name: dozens[1]!.replace(/[^a-z\d)]+$/i, ''),
      qty: Number(dozens[2]),
      unit: dozens[3]!,
      more: { qty: few.qty, unit: few.unit },
    };
  // All of it a figure, without a unit: "Badi - 206".
  if (!rest && amount % (Number(figure) * 25) === 0) return null;
  // "-36p": 36 pieces, or 3 kg whose k was read as a 6. The amount divides by both: it stays as it reads.
  const less = Number(figure.slice(0, -1));
  if (/^p$/i.test(rest) && !space && /\d6$/.test(figure) && [Number(figure), less].every((n) => fair(amount, n))) return null; // prettier-ignore
  const way = ways.find((w) => fair(amount, w.qty));
  if (way) return { name, qty: way.qty, unit: way.unit, ...more };
  const [first] = ways;
  if (!first) return null;
  const other = nearly(before, first.digits, first.qty, amount);
  const qty = other ?? (first.clear ? first.qty : null);
  return qty
    ? { name, qty, unit: first.unit, ...(other ? { saw: first.qty } : {}), ...more }
    : null;
}

/** Another reading of the count, as long as the one read and no far-fetched one: the only one by which the amount divides. */
function nearly(before: Word[], digits: string, qty: number, amount: number): number | null {
  if (!/^\d+$/.test(digits)) return null;
  const word = before.findLast((w) => w.text.includes(digits));
  if (!word) return null;
  const at = word.text.lastIndexOf(digits);
  const part = partOf(word, at, at + digits.length);
  const list = figuresIn(part.piece, part.from, part.to)
    .filter((f) => f.cost < 2.5)
    .map((f) => f.paise / 100)
    .filter((n) => n !== qty && Number.isInteger(n) && String(n).length === digits.length)
    .filter((n) => amount % (n * 100) === 0);
  return list.length === 1 ? list[0]! : null;
}
