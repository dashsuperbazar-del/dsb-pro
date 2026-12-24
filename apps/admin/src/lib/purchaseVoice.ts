import { itemMatcher, normalizeUnitWord, parseSmartEntry, SMART_UNITS } from '@dsb-pro/core';
import type { Item } from '@dsb-pro/adapters';
import { unitChoices, type CostMode } from './billCards';
import { paiseToDecimal } from './money';

// Speaking a line on New Bill: "<item> <quantity> [unit] [rate]", e.g. "toor dal 30 kg 2 3200" = 2 bags at ₹3,200.
// Quick Bill's reader does the reading: it matches the item name first, so a size in the name is never taken as
// the quantity. It only FILLS the line; nothing is guessed: when the item or a figure is not certain the name
// goes to the search box and no figure is filled.
export type PurchaseVoice =
  | {
      kind: 'line';
      item: Item;
      /** null: no unit was said. */
      level: 1 | 2 | 3 | null;
      /** '' when none was said (never an assumed 1). */
      qty: string;
      price: string;
      costMode: CostMode | null;
    }
  /** `figures`: numbers were said besides the name. They are not filled in; the owner types them. */
  | { kind: 'unsure'; name: string; why: 'item' | 'figures' | 'unit'; figures: boolean }
  | { kind: 'none'; name: string; figures: boolean }
  | { kind: 'nothing'; name: '' };

const SIZE_UNIT: Record<string, string> = {
  ...{ g: 'g', gm: 'g', gms: 'g', gram: 'g', grams: 'g', ml: 'ml' },
  ...{ kg: 'kg', kgs: 'kg', kilo: 'kg', l: 'l', lt: 'l', ltr: 'l', litre: 'l', liter: 'l' },
};
const NUMBER = /\d+(?:\.\d+)?/g;
const count = (s: string) => (s.match(NUMBER) ?? []).length;
/** "Maggi Noodles 70 gm" → ["70g"] */
const sizes = (s: string) =>
  [...s.toLowerCase().matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/g)].flatMap((m) =>
    SIZE_UNIT[m[2]!] ? [`${Number(m[1])}${SIZE_UNIT[m[2]!]}`] : [],
  );
const unitOf = (word: string) => {
  const w = word.trim().toLowerCase();
  return SMART_UNITS[w] ?? normalizeUnitWord(w) ?? w;
};
const levelOf = (item: Item, word: string) =>
  unitChoices(item).find((u) => unitOf(u.name) === unitOf(word))?.level;
const money = (paise: number) => paiseToDecimal(paise).replace(/\.00$/, '');

const TOTAL = /\b(?:total|kul)\b|=|(?:\bk[ae]|टोटल|कुल|का|के)$/i;
const MONEY = '(?:₹|\\brs\\.?|\\binr|\\brupees?|\\brupaye?|\\brupay|रुपये|रुपए|रुपया|रु\\.?)';
const FRACTION =
  /\d\.\d|[½¼¾]|\b(?:a?dha+i|dedh|aa?dha+|half|pa+v|pao|quarter|sa[wv]a|paune|saa?dh?e)\b|ढाई|डेढ|आधा|पाव|सवा|पौने|सा[ढड]/i;

/** The item name as said, with its size: "yippee 60 gm" of "yippee 60 gm 24 11", "gud" of "gud 10 kg 42". */
function split(text: string): { name: string; rest: string } {
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)(?:\s*([a-z]+))?/gi)) {
    const after = count(text.slice(m.index + m[0].length));
    const unit = SIZE_UNIT[(m[2] ?? '').toLowerCase()];
    // Grams and ml are a pack's size; "10 kg 42" can be 10 kg at ₹42, but "5 kg 10 240" has its figures after it.
    if (unit && after >= (unit === 'g' || unit === 'ml' ? 1 : 2)) continue;
    return { name: text.slice(0, m.index).trim(), rest: text.slice(m.index).trim() };
  }
  return { name: text, rest: '' };
}

export function readPurchaseVoice(spoken: string, items: readonly Item[]): PurchaseVoice {
  let text = spoken
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/(\d),(?=\d{2,3}(?:\D|$))/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[.,]$/, '');
  // Phones write a spoken "rupees" as "₹" or not at all: without a total word the last number is the rate
  // either way (Quick Bill reads "5 carton ₹2550" as the line's total).
  const total = TOTAL.test(text);
  const rupees = new RegExp(`${MONEY}\\s*\\d+(?:\\.\\d+)?$|\\d\\s*(?:/-|${MONEY})$`, 'i').test(
    text,
  );
  text = text
    .replace(new RegExp(`${MONEY}\\s*(\\d+(?:\\.\\d+)?)$`, 'i'), ' $1')
    .replace(new RegExp(`(\\d)\\s*(?:/-|${MONEY})(?=\\s*(?:total|k[ae]|का|के)?$)`, 'i'), '$1')
    .replace(/\s+/g, ' ');
  const { name, rest } = split(text);
  if (!name) return { kind: 'nothing', name: '' };
  const unsure = (n: string, why: 'item' | 'figures' | 'unit', figures = true): PurchaseVoice => ({
    kind: 'unsure',
    name: n,
    why,
    figures,
  });
  const smart = items.map((i) => ({
    id: i.id,
    name: i.name,
    unit: unitOf(i.unit1),
    source: i,
  }));
  // On a purchase the last plain number after a quantity is the rate.
  const rated = total ? null : /^(.*\S) (\d+(?:\.\d+)?)$/.exec(text);
  let r = rated ? parseSmartEntry(`${rated[1]} @${rated[2]}`, smart) : null;
  const sureItem = r?.kind === 'choose' && r.why.startsWith('Which');
  if (r?.kind !== 'lines' && !sureItem) r = parseSmartEntry(text, smart);
  if (r?.kind === 'lines' && r.lines.length === 1) {
    const e = r.lines[0]!;
    const item = e.item.source;
    const word = e.unit ?? e.rateUnit;
    const level = word ? levelOf(item, word) : null;
    if (level === undefined || (e.unit && e.rateUnit && e.unit !== e.rateUnit))
      return unsure(item.name, 'unit');
    if (e.qty === undefined || e.disc) return unsure(item.name, 'figures');
    const paise = e.totalPaise ?? e.ratePaise;
    const numbers = count(text);
    const own = count(item.name);
    const said = sizes(text);
    // A number of the item's own name that was said bare: "atta 10 bag 240" is 10 bags, or the 10kg pack? It is
    // the name's only when a quantity and a rate were said besides it.
    const bare = [...item.name.toLowerCase().matchAll(/(\d+(?:\.\d+)?)\s*([a-z]*)/g)].some((m) => {
      const size = SIZE_UNIT[m[2]!];
      if (size ? said.includes(`${Number(m[1])}${size}`) : numbers <= own) return false;
      return (
        numbers < own + 2 && (text.match(NUMBER) ?? []).some((x) => Number(x) === Number(m[1]))
      );
    });
    // Figures that can be read two ways fill nothing. Besides that number:
    // - "₹" in the middle, read as a line total nobody asked for, or money with no quantity ("sugar 100 rupees");
    // - "sugar 50 kg 41": 41 bags, or 50 kg at ₹41?
    // - "das kilo pachas": the reader makes that 10 kg 50 g.
    if (
      bare ||
      (e.totalPaise !== undefined && !total) ||
      (rupees && paise === undefined) ||
      (numbers === own + 1 && !e.unit && !e.rateUnit && said.some((x) => /\d(?:kg|l)$/.test(x))) ||
      (paise === undefined && e.qty.includes('.') && !FRACTION.test(text))
    )
      return unsure(name, 'figures');
    // The reader says 1 when no quantity was said; a purchase quantity is always typed or spoken.
    const qtySaid = e.qty !== '1' || numbers > own + (paise === undefined ? 0 : 1);
    return {
      kind: 'line',
      item,
      level,
      qty: qtySaid ? e.qty : '',
      price: paise === undefined ? '' : money(paise),
      costMode: paise === undefined ? null : e.totalPaise !== undefined ? 'total' : 'unit',
    };
  }
  // Words in another order ("atta aashirvaad 5 kg 10 240"): fine when they, with the size, fit one item only.
  const want = sizes(name);
  const rank = itemMatcher(name.replace(/\d+(?:\.\d+)?\s*[a-z]+/gi, ' '));
  const hits = rank
    ? items.filter((i) => rank(i) >= 0 && want.every((s) => sizes(i.name).includes(s)))
    : [];
  const figures = /^(\d+(?:\.\d+)?)(?: ([a-z]+))?(?: (\d+(?:\.\d+)?))?$/i.exec(rest);
  if (hits.length === 1 && figures && want.length) {
    const item = hits[0]!;
    const level = figures[2] ? levelOf(item, figures[2]) : null;
    if (level === undefined) return unsure(item.name, 'unit');
    return {
      kind: 'line',
      item,
      level,
      qty: figures[1]!,
      price: figures[3] ?? '',
      costMode: figures[3] ? 'unit' : null,
    };
  }
  const more = /\d/.test(rest) || FRACTION.test(text);
  if (!hits.length && r?.kind !== 'choose') return { kind: 'none', name, figures: more };
  return unsure(name, hits.length === 1 ? 'figures' : 'item', more);
}
