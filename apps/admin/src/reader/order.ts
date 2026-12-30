import { partOf } from './glued';
import type { Row, Word } from './rows';
import { inTenths } from './names';
import { isUnit } from './said';

const FIGURE = /^[-=:]?(\d+(?:[.,]\d+)?)[-=:]*$/;
const isName = (w: Word | undefined) => !!w && /^\W*[a-z]{2}/i.test(w.text) && !isUnit(w.text);
/** A size, or a word that many a thing is called by: "Tiffin box 5", "Tape no 2". */
const OF_NAME =
  /^(?:kgs?|kilos?|gms?|g|ltrs?|l|ml|p|no|box|bags?|jars?|sets?|tins?|cases?|packs?|bottles?|strips?)\W*$/i;
const money = (w: Word) => {
  const [, figure] = /(\d+(?:[.,]\d+)?)\W*$/.exec(w.text) ?? [];
  if (!figure) return null;
  const at = w.text.lastIndexOf(figure);
  return { ...partOf(w, at, at + figure.length), text: `${figure}/-` };
};

/** What stands before the amount, with the words that only say what a figure is taken out and the figures in the order the
 * rest of the reader knows: "4. Soap qty 24 rate 45", "Soap pcs 24 45 each" and "Soap 24 pcs Rs 45" are "Soap 24 45/-". */
export function inOrder(before: Word[]): Word[] {
  const all = [...before];
  // "4.", "4)" or "4 ." is the number of the line, "4.Soap" too.
  const [, place = ''] = /^(\(?\d{1,3}[.)]+)(?:[a-z]{2}.*)?$/i.exec(all[0]?.text ?? '') ?? [];
  if (place && place.length < all[0]!.text.length) all[0] = partOf(all[0]!, place.length);
  else if (place && isName(all[1])) all.shift();
  else if (/^\d{1,3}$/.test(all[0]?.text ?? '') && /^[.)]$/.test(all[1]?.text ?? ''))
    all.splice(0, 2);
  // "24 + 2 pcs" and "24 +2 pcs": the free ones go behind the unit.
  for (let i = all.length - 1; i > 0; i--) {
    const apart = all[i]!.text === '+' ? 1 : 0;
    const gift = all[i + apart]!;
    const [, free, of] = /^\+?(\d{1,2})([a-z]*)$/i.exec(gift?.text ?? '') ?? [];
    if (!free || !(apart || gift.text.startsWith('+')) || !/^\W*\d{1,3}$/.test(all[i - 1]!.text)) continue; // prettier-ignore
    const next = all[i + apart + 1];
    const own = of ? [partOf(gift, gift.text.length - of.length)] : next && isUnit(next.text) ? [next] : []; // prettier-ignore
    all.splice(i, 1 + apart + (of ? 0 : own.length), ...own, { ...gift, text: `+${free}` });
  }
  // "1/2 kg", "1 1/2 kg", "1½kg"
  for (let i = all.length - 1; i >= 0; i--) {
    const w = all[i]!;
    const next = all[i + 1]?.text ?? '';
    const [part = ''] = inTenths(`${w.text} ${next}`).split(' ');
    if (part === w.text) continue;
    // The one of "1 1/2 kg" stands in front, "Pin 1 1/2 kg" too.
    const [whole] = /^\d{1,2}$/.exec(part.startsWith('0.') ? (all[i - 1]?.text ?? '') : '') ?? [];
    const text = whole ? whole + part.slice(1) : part;
    all.splice(whole ? i - 1 : i, whole ? 2 : 1, { ...w, text });
  }
  // "(24 pcs)", "pcs-24" and "24+2 pcs" are words that hang together.
  for (let i = all.length - 1; i > 0; i--) {
    const w = all[i]!;
    const open = /^\((?=\d)/.test(w.text) ? 1 : 0;
    const end = /\)$/.test(w.text) && (open || /\(\d[\d.]*$/.test(all[i - 1]!.text)) ? 1 : 0;
    const bare = open || end ? partOf(w, open, w.text.length - end) : w;
    const [, unit, mark] = /^([a-z]+)([-=:]+)\d+$/i.exec(bare.text) ?? [];
    const [, count, gift, of] = /^(\W*\d{1,3})\+(\d{1,2})([a-z]*)$/i.exec(bare.text) ?? [];
    if (unit && isUnit(unit) && !OF_NAME.test(unit))
      all.splice(i, 1, partOf(bare, 0, unit.length), partOf(bare, unit.length + mark!.length));
    else if (count) {
      const free = partOf(bare, count.length, count.length + 1 + gift!.length);
      const own = of ? partOf(bare, bare.text.length - of.length) : all[i + 1];
      const its = own && isUnit(own.text) ? [own] : [];
      all.splice(i, its.length && !of ? 2 : 1, partOf(bare, 0, count.length), ...its, free);
    } else all[i] = bare;
  }
  const out: Word[] = [];
  for (let i = 0; i < all.length; i++) {
    const w = all[i]!;
    const next = all[i + 1];
    const last = out.at(-1);
    /** A count stands before it and no figure behind: "Dal No 1 Rs 10 24 pcs" is a name, "Dal 24 pcs Rs 10" is not. */
    const unit = last?.text.replace(/^\W*\d[\d.]*/, '') ?? '';
    const counted =
      !!last &&
      out.length > 1 &&
      (/^\W*\d[\d.]*\W*$|^[x×*@]$/i.test(last.text) ||
        (isUnit(unit) && /\d/.test(last.text + out.at(-2)!.text))) &&
      !all.slice(i + (/\d/.test(w.text) ? 1 : 2)).some((x) => /\d/.test(x.text));
    const [, word = '', stuck] = /^\W*(qty|qnty|rate|rs|less|disc?|each|ea)\W*(\d.*)?$/i.exec(w.text) ?? []; // prettier-ignore
    const figure = stuck ? w : next && /^\W*\d/.test(next.text) ? next : null;
    if (out.length && /^q/i.test(word) && figure) {
      if (stuck) out.push(partOf(w, w.text.length - stuck.length));
    } else if (
      figure &&
      ((out.length && /^ra/i.test(word)) || (counted && /^rs/i.test(word))) &&
      money(figure)
    ) {
      out.push(money(figure)!);
      if (!stuck) i++;
    } else if (/^e/i.test(word) && last && FIGURE.test(last.text) && counted) {
      out[out.length - 1] = money(last)!;
    } else if (
      /^(?:less|dis)/i.test(word) &&
      figure &&
      /%/.test(figure.text + (all[i + 2]?.text ?? ''))
    ) {
      if (stuck) out.push(partOf(w, w.text.length - stuck.length));
    } else if (
      out.length &&
      isUnit(w.text) &&
      !OF_NAME.test(w.text) &&
      /[a-z]|\/-$/i.test(last?.text ?? '') &&
      !isUnit(last!.text) &&
      next &&
      FIGURE.test(next.text) &&
      !isUnit(all[i + 2]?.text ?? '')
    ) {
      // "Soap pcs 24"
      out.push(next, w);
      i++;
    } else out.push(w);
  }
  return out;
}

/** "24 pcs Soap", "24 Soap": the words of a count that stands before the name. */
export function countFirst(words: Word[]): Word[] {
  const [a, b, c, d] = words;
  if (!a) return [];
  if (/^\d{1,3}(?:\.\d{1,2})?$/.test(a.text)) return b && isUnit(b.text) ? (isName(c) || (/^\d+$/.test(c?.text ?? '') && isName(d)) ? [a, b] : []) : isName(b) ? [a] : []; // prettier-ignore
  const [, unit] = /^\d{1,3}(?:\.\d{1,2})?([a-z]+)\W*$/i.exec(a.text) ?? [];
  return unit && isUnit(unit) && isName(b) ? [a] : [];
}

/** A column 1, 2, 3 … in front of the names numbers the lines: written "1." from here on. */
export function numbered(rows: Row[]): Row[] {
  const list = rows.filter((r) => /^\d{1,2}$/.test(r.words[0]?.text ?? '') && isName(r.words[1]));
  const inStep = list.filter((r, i) => Number(r.words[0]!.text) === i + 1).length;
  if (inStep < 3 || inStep * 3 < list.length * 2) return rows;
  return rows.map((r) => {
    if (!list.includes(r)) return r;
    const words = [{ ...r.words[0]!, text: `${r.words[0]!.text}.` }, ...r.words.slice(1)];
    return { ...r, words, text: words.map((w) => w.text).join(' ') };
  });
}
