// Quick add: "sugar 500g", "2 kg rice", "rice 20rs", "₹50 oil", "kurkure 2". Ported from the Calculator app
// (same owner, MIT) with money in integer paise and quantity as a decimal string.
import { parseRupeesToPaise } from '../fixedPoint';

export type QuickItem = { id: string; name: string; uses?: number };

export const UNIT_WORDS: Record<string, string> = {
  kg: 'kg',
  kgs: 'kg',
  kilo: 'kg',
  kilos: 'kg',
  g: 'g',
  gm: 'g',
  gms: 'g',
  gram: 'g',
  grams: 'g',
  l: 'l',
  ltr: 'l',
  ltrs: 'l',
  litre: 'l',
  litres: 'l',
  liter: 'l',
  liters: 'l',
  ml: 'ml',
  pc: 'pc',
  pcs: 'pc',
  piece: 'pc',
  pieces: 'pc',
  pkt: 'pkt',
  pkts: 'pkt',
  packet: 'pkt',
  packets: 'pkt',
  box: 'box',
  boxes: 'box',
  dz: 'dz',
  doz: 'dz',
  dozen: 'dz',
};

export type QuickParse<T extends QuickItem> =
  | { kind: 'qty'; name: string; qty: string; unitWord: string | null; item: T | null }
  | { kind: 'amount'; name: string; amountPaise: number; item: T | null };

const onlyDigits = (t: string) => /^[\d.\s]+$/.test(t);
const AMOUNT =
  /(?:₹|\brs\.?|\binr)\s*(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)\s*(?:₹|rs\b\.?|rupees?\b|inr\b)/i;

/** Items whose name contains the text; names starting with it first, then most used, then A–Z. */
export function searchQuickItems<T extends QuickItem>(items: readonly T[], text: string): T[] {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  const rank = (i: T) => (i.name.toLowerCase().startsWith(q) ? 0 : 1);
  return items
    .filter((i) => i.name.toLowerCase().includes(q))
    .sort(
      (a, b) => rank(a) - rank(b) || (b.uses ?? 0) - (a.uses ?? 0) || a.name.localeCompare(b.name),
    );
}

/** Canonical unit ('kg', 'g', 'l', 'ml', 'pc', 'pkt', 'dz') for a typed or stored unit word, or null. */
export function normalizeUnitWord(word: string): string | null {
  return UNIT_WORDS[word.trim().toLowerCase()] ?? null;
}

const SUFFIX = /^(.+?)\s*(\d+(?:\.\d+)?)\s*([a-z]+)?$/i;

function split(text: string): { name: string; qty: string; word: string | undefined } {
  // "7up 2", "5 star 2": a line ENDING in a quantity wins unless it starts with "<qty> <unit>".
  const lead = /^(\d+(?:\.\d+)?)\s*([a-z]+)\b/i.exec(text);
  const leadIsUnit = !!lead && UNIT_WORDS[(lead[2] ?? '').toLowerCase()] !== undefined;
  const tail = SUFFIX.exec(text);
  if (
    !leadIsUnit &&
    tail &&
    !onlyDigits(tail[1] ?? '') &&
    (tail[3] === undefined || UNIT_WORDS[tail[3].toLowerCase()] !== undefined)
  ) {
    return { name: (tail[1] ?? '').trim(), qty: tail[2] ?? '', word: tail[3] };
  }
  const prefix = /^(\d+(?:\.\d+)?)\s*([a-z]+)?\s+(.+)$/i.exec(text);
  if (prefix) {
    const [, q = '', w, rest = ''] = prefix;
    if (w !== undefined && UNIT_WORDS[w.toLowerCase()] === undefined) {
      return { name: `${w} ${rest}`.trim(), qty: q, word: undefined };
    }
    return { name: rest.trim(), qty: q, word: w };
  }
  return { name: text, qty: '1', word: undefined };
}

export function parseQuickEntry<T extends QuickItem>(
  input: string,
  items: readonly T[],
): QuickParse<T> | null {
  let text = input.trim().replace(/\s+/g, ' ');
  if (!text) return null;
  const m = AMOUNT.exec(text);
  if (m) {
    let amountPaise: number;
    try {
      amountPaise = parseRupeesToPaise(m[1] ?? m[2] ?? '');
    } catch {
      return null;
    }
    text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`
      .replace(/\s+/g, ' ')
      .trim();
    if (!(amountPaise > 0) || !text || onlyDigits(text)) return null;
    const item = searchQuickItems(items, text)[0] ?? null;
    return { kind: 'amount', name: item?.name ?? text, amountPaise, item };
  }
  const p = split(text);
  if (!p.name || onlyDigits(p.name) || !(Number(p.qty) > 0)) return null;
  const item = searchQuickItems(items, p.name)[0] ?? null;
  const unitWord = p.word !== undefined ? (UNIT_WORDS[p.word.toLowerCase()] ?? null) : null;
  return { kind: 'qty', name: item?.name ?? p.name, qty: p.qty, unitWord, item };
}
