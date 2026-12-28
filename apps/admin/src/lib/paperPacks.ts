import { normalizeUnitWord } from '@dsb-pro/core';
import type { AiDraftLine, Item } from '@dsb-pro/adapters';
import { likeItsPack, madeSo } from '../reader/packs';
import { PACK_WORDS, packWords } from './billRead';
import { hasSizes, validPack } from './packs';

/**
 * Owner, 28 Dec: "10 pkt" of 50 kg at 55.50 a kg is 10 packs at ₹2,775, not 500 kg. A line counts in the packs the
 * paper counts in, whoever read it. The stock is the same either way; nothing is changed where the figures do not say
 * exactly how much one pack holds.
 */
export type Holds = { size: number; unit: string };

export const unitWord = (u: string): string => {
  const t = u.trim().toLowerCase();
  return normalizeUnitWord(t) ?? t.replace(/^cartons?$/, 'ctn').replace(/s$/, '');
};
/** The most one pack of it holds. A misread "1 pkt" for 10 would be a pack of 500 kg. */
const WEIGHED: Record<string, number> = { kg: 100, l: 100, g: 100_000, ml: 100_000 };
/** "10-0 pkt", "10 pkt": how many, what is loose beside them, the word. */
const COUNT = new RegExp(
  `(?<![\\d.,/-])(\\d{1,4})(?:\\s?-\\s?(\\d{1,3}))?\\s*(${PACK_WORDS})(?![a-z])`,
  'gi',
);
const PER = /\d\s?\/\s?(kgs?|gms?|g|ltrs?|l|ml)\b/i;
const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** The one pack a line names, as a new item's unit: "Pkt". Nothing when it names none, or two. */
export const packName = (text: string): string => {
  const names = new Set(packWords(text).map((w) => capital(unitWord(w))));
  return names.size === 1 ? [...names][0]! : '';
};

export function inPacks(
  l: AiDraftLine,
  item: Item | null,
): { line: AiDraftLine; holds?: Holds; saleLevel: 1 | 2 | 3 } {
  const p = l.proposed_item ?? {};
  const saleLevel = l.unit_level as 1 | 2 | 3;
  // The reader said it itself.
  if (l.unit_level === 1 && validPack(p.holds) && typeof p.holds_unit === 'string')
    return { line: l, saleLevel, holds: { size: p.holds, unit: p.holds_unit } };
  const as = { line: l, saleLevel };
  if (l.flags.includes('qty_unclear') || l.flags.includes('unit_unclear')) return as;
  const text = l.source_text ?? '';
  const unclear = l.flags.includes('name_unclear');
  const isNew = !unclear && !l.item_id;
  const has: Partial<Record<string, unknown>> = unclear ? {} : isNew ? p : { ...item };
  const loose = unclear ? PER.exec(text)?.[1] : has[`unit${saleLevel}`];
  if (typeof loose !== 'string' || !loose.trim() || saleLevel === 3) return as;
  const [seen, second] = [...text.matchAll(COUNT)];
  if (!seen || second || Number(seen[2] ?? 0) > 0) return as;
  const most = WEIGHED[unitWord(loose)];
  if (!unclear) {
    const big = typeof has.unit1 === 'string' ? has.unit1 : '';
    if (saleLevel === 2) {
      if (WEIGHED[unitWord(big)] || (item && !hasSizes(item))) return as;
      // Pieces are only counted in packs when the paper names that very pack.
      if (!most && unitWord(big) !== unitWord(seen[3]!)) return as;
      // Sold by the kg: an item of the list has no pack to count in, a new one gets it.
    } else if (!isNew || !most || has.unit3) return as;
  }
  const n = Number(seen[1]);
  const size = Math.round((l.qty / n) * 1000) / 1000;
  if (!(n >= 1) || Math.abs(size * n - l.qty) > 1e-6) return as;
  if (most ? size > most || size < 0.01 : size < 2 || !Number.isInteger(size)) return as;
  if (most && !madeSo(size, unitWord(loose))) return as;
  const same = unitWord(String(has.unit1 ?? '')) === unitWord(seen[3]!);
  if (item && !likeItsPack(same, Number(item.conv1), size)) return as;
  const billed = Math.round(l.qty * (l.unit_price_paise ?? 0));
  const total = l.printed_line_total_paise ?? billed;
  if (!total || (billed && Math.abs(billed - total) > Math.max(100, total * 0.002))) return as;
  const short = l.received_qty != null && l.received_qty < l.qty;
  const came = short ? l.received_qty! / size : null;
  const even = Number.isInteger(total / n);
  if (came !== null && (!Number.isInteger(came) || !even)) return as;
  const units = !isNew
    ? {}
    : saleLevel === 2
      ? { conv1: size }
      : {
          unit1: capital(unitWord(seen[3]!)),
          unit2: loose,
          conv1: size,
          ...(p.unit2 ? { unit3: p.unit2, conv2: p.conv1 } : {}),
        };
  return {
    line: {
      ...l,
      qty: n,
      unit_level: 1,
      received_qty: came ?? (l.received_qty != null ? n : null),
      // An amount that does not divide evenly stays the amount.
      unit_price_paise: even ? total / n : 0,
      printed_line_total_paise: total,
      // The count is on the paper; what was worked out is only what one of them holds.
      flags: [
        ...l.flags.filter((f) => f !== 'qty_from_amount'),
        // Another size than this item's own: a new one, or a count that was misread.
        ...(item && !l.flags.includes('check') && Math.abs(Number(item.conv1) - size) > size * 0.02
          ? ['check']
          : []),
      ],
      proposed_item: { ...p, ...units },
    },
    holds: { size, unit: loose },
    saleLevel: isNew && saleLevel === 1 ? 2 : saleLevel,
  };
}
