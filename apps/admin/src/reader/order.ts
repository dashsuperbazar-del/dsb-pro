import { partOf } from './glued';
import type { Row, Word } from './rows';
import { inTenths } from './names';
import { isUnit } from './said';

const FIGURE = /^[-=:]?(\d+(?:[.,]\d+)?)[-=:]*$/;
/** "5 pkt Pudi": a powder too. */
const isName = (w: Word | undefined) =>
  !!w && /^\W*[a-z]{2}/i.test(w.text) && (!isUnit(w.text) || /^pudi$/i.test(w.text));
/** A size, or a word that many a thing is called by: "Tiffin box 5", "Tape no 2". */
const OF_NAME =
  /^(?:pud(?:i|iya?)s?|kgs?|kilos?|gms?|g|ltrs?|l|ml|p|no|box|bags?|jars?|sets?|tins?|cases?|packs?|bottles?|strips?)\W*$/i;
const MARK = /^[x×*@]$/i;
const money = (w: Word) => {
  const [, figure] = /(\d+(?:[.,]\d+)?)\W*$/.exec(w.text) ?? [];
  if (!figure) return null;
  const at = w.text.lastIndexOf(figure);
  return { ...partOf(w, at, at + figure.length), text: `${figure}/-` };
};

/** What stands before the amount, with the words that only say what a figure is taken out and the figures in the order the
 * rest of the reader knows: "4. Soap qty 24 rate 45", "Soap pcs 24 45 each" and "Soap 24 pcs Rs 45" are "Soap 24 45/-". */
export function inOrder(before: Word[], called: (name: string) => boolean): Word[] {
  const all = [...before];
  // "4.", "4)" or "4 ." is the number of the line.
  const first = all[0]?.text ?? '';
  if (/^\(?\d{1,3}[.)]+$/.test(first) && (isName(all[1]) || countFirst(all.slice(1)).length))
    all.shift();
  else if (/^\d{1,3}$/.test(first) && /^[.)]$/.test(all[1]?.text ?? '')) all.splice(0, 2);
  // "24 x Soap"
  if (/^\d{1,3}$/.test(all[0]?.text ?? '') && MARK.test(all[1]?.text ?? '') && isName(all[2]))
    all.splice(1, 1);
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
  // "22/pkt 20 pkt": the price stands before the count.
  for (let i = 1; i < all.length - 1; i++) {
    const [, figure, per] = /^(\d+(?:\.\d+)?)\/([a-z]+)$/i.exec(all[i]!.text) ?? [];
    const [, count, stuck] = /^(\d{1,3})([a-z]*)$/i.exec(all[i + 1]!.text) ?? [];
    const unit = stuck || (all[i + 2]?.text ?? '');
    if (
      figure &&
      isUnit(per!) &&
      count &&
      all.length <= i + (stuck || !unit ? 2 : 3) &&
      (!unit || unit === per)
    )
      all[i] = { ...all[i]!, text: `${figure}/-` };
  }
  // "(24 pcs)", "pcs-24" and "24+2 pcs" are words that hang together.
  for (let i = all.length - 1; i >= 0; i--) {
    const w = all[i]!;
    const open = /^\((?=\d)/.test(w.text) ? 1 : 0;
    const bare = open ? partOf(w, 1, w.text.length) : w;
    const end = all[i + 1];
    if (open && end && /^[a-z]+\)$/i.test(end.text))
      all[i + 1] = partOf(end, 0, end.text.length - 1);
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
  const ahead = countFirst(all).length;
  for (let i = 0; i < all.length; i++) {
    const w = all[i]!;
    const next = all[i + 1];
    const last = out.at(-1);
    const [, word = '', stuck] = /^\W*(qty|qnty|rate|rs|less|disc?|discount|each|ea)\W*(\d.*)?$/i.exec(w.text.replace('₹', 'rs')) ?? []; // prettier-ignore
    const figure = stuck ? w : next && /^\W*\d/.test(next.text) ? next : null;
    /** "24 pcs", "24 pcs x" or "24" stand before it, or before the name, and no figure behind it: "Dal No 1 Rs 10 24 pcs" is
     * a name. */
    const rest = all.slice(i + (stuck || !figure ? 1 : 2));
    const counted =
      out.length > 1 &&
      (ahead > 0 ||
        /^\W*\d[\d.]*\W*$/.test(last!.text) ||
        MARK.test(last!.text) ||
        (isUnit(last!.text.replace(/^\W*\d[\d.]*/, '')) &&
          /\d/.test(last!.text + out.at(-2)!.text))) &&
      !rest.some((x) => /\d/.test(x.text));
    // "24 Rs 45": the Rs goes with the 45, but that of "5 rs 24 pcs" with the 5.
    const behind = stuck ? next : all[i + 2];
    const its = !!figure && (isUnit(behind?.text ?? '') || /\d[a-z]/i.test(figure.text));
    if (out.length && /^q/i.test(word) && figure) {
      // "Soap qty 24 pcs": told to be the count, so it stands in front like that of "24 pcs Soap".
      const count = [stuck ? partOf(w, w.text.length - stuck.length) : figure, ...(behind && isUnit(behind.text) ? [behind] : [])]; // prettier-ignore
      const first = isName(out[0]) && countFirst([...count, ...out]).length > 0;
      if (first) out.unshift(...count);
      else out.push(...count);
      i += count.length - (stuck ? 1 : 0);
    } else if (out.length && /^ra/i.test(word) && /^\W*(?:rs\b|₹)/i.test(next?.text ?? '')) {
      // "rate Rs 45"
    } else if (
      counted &&
      /^\W*rs/i.test(w.text) &&
      figure &&
      /^\W*\d[\d.]*$/.test(last!.text) &&
      (its || called(`${out.at(-2)!.text} ${last!.text}`))
    ) {
      // "Kurkure 5 Rs 24" may be 24 of the "Kurkure 5": the Rs does not say.
      if (its) out.splice(-1, 1, money(last!) ?? last!);
      if (stuck) out.push(partOf(w, w.text.length - stuck.length));
    } else if (
      figure &&
      ((out.length && /^ra/i.test(word)) || (counted && /^rs/i.test(word))) &&
      money(figure)
    ) {
      out.push(money(figure)!);
      if (!stuck) i++;
    } else if (/^e/i.test(word) && /\d(?:\/-)?$/.test(last?.text ?? '') && counted) {
      // "24 pcs 45 each" says no more than "24 pcs 45".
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
      !isUnit(all[i + 2]?.text ?? '') &&
      !called(`${last!.text} ${w.text}`)
    ) {
      // "Soap pcs 24", but not that of the "Tea pkt".
      out.push(next, w);
      i++;
    } else out.push(w);
  }
  return out;
}

/** "24 pcs Soap", "24 Soap", "24 pcs +2 Soap": the words of a count that stands before the name. */
export function countFirst(words: Word[]): Word[] {
  const [, figure, unit] = /^(\d{1,3}(?:\.\d{1,2})?)([a-z]*)\W*$/i.exec(words[0]?.text ?? '') ?? [];
  if (!figure || (unit && !isUnit(unit))) return [];
  let n = 1;
  const apart = !unit && isUnit(words[n]?.text ?? '');
  if (apart) n++;
  if (/^\+\d{1,2}$/.test(words[n]?.text ?? '')) n++;
  // "24 pcs 555 Soap"
  const name =
    isName(words[n]) || (apart && /^\d+$/.test(words[n]?.text ?? '') && isName(words[n + 1]));
  return name ? words.slice(0, n) : [];
}

/** A column 1, 2, 3 … in front of the names numbers the lines: written "1." from here on. */
export function numbered(rows: Row[]): Row[] {
  const list = rows.filter(
    ({ words: [a, ...rest] }) =>
      /^\d{1,2}$/.test(a?.text ?? '') && (isName(rest[0]) || countFirst(rest).length),
  );
  const inStep = list.filter((r, i) => Number(r.words[0]!.text) === i + 1).length;
  if (inStep < 3 || inStep * 3 < list.length * 2) return rows;
  // "2 Soap 30  60" is two at 30, and "2 Soap  60" two of them: a line that has its number has a count besides. But nobody
  // buys one, two, three, four and so on to the end.
  const steady = list.length > 3 && inStep === list.length;
  const counts = list.slice(1).filter((r) => {
    const own = Number(r.words[0]!.text);
    const all = [...r.text.replaceAll(',', '').matchAll(/\d+(?:\.\d+)?/g)]
      .map((m) => Number(m[0]))
      .slice(1);
    const amount = all.pop();
    return all.length ? own > 1 && all.some((n) => n * own === amount) : !steady;
  }).length;
  if (counts * 2 > list.length - 1) return rows;
  return rows.map((r) => {
    if (!list.includes(r)) return r;
    const words = [{ ...r.words[0]!, text: `${r.words[0]!.text}.` }, ...r.words.slice(1)];
    return { ...r, words, text: words.map((w) => w.text).join(' ') };
  });
}
