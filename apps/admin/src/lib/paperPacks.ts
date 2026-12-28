import { normalizeUnitWord } from '@dsb-pro/core';
import type { AiDraftLine, Item } from '@dsb-pro/adapters';
import { likeItsPack, madeSo, nearly, packFrom, weightUnit } from '../reader/packs';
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
/** "55.50/Kg" */
const PER = /(\d[\d,]*(?:\.\d{1,3})?)\s?\/\s?(kgs?|gms?|g|ltrs?|l|ml)\b/i;
const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** The one pack a line names, as a new item's unit: "Pkt". Nothing when it names none, or two. */
export const packName = (text: string): string => {
  const names = new Set(packWords(text).map((w) => capital(unitWord(w))));
  return names.size === 1 ? [...names][0]! : '';
};

/** The line's amount in paise: as printed, or quantity × rate. */
const amountOf = (l: AiDraftLine) =>
  l.printed_line_total_paise ?? Math.round(l.qty * (l.unit_price_paise ?? 0));
const ratePer = (text: string) => {
  const [, rate, of] = PER.exec(text) ?? [];
  return rate && of ? { paise: Number(rate.replace(/,/g, '')) * 100, of } : null;
};
/** What each of `n` packs holds by the paper's own figures: amount ÷ rate per kg ÷ packs. */
function onPaper(l: AiDraftLine, n: number): Holds | null {
  const per = ratePer(l.source_text ?? '');
  const total = amountOf(l);
  if (!per?.paise || !total || !(n >= 1)) return null;
  const pack = packFrom({ count: n, loose: 0, unit: '' }, weightUnit(per.of)!, per.paise, total);
  return pack && madeSo(pack.holds, pack.of) ? { size: pack.holds, unit: capital(per.of) } : null;
}
const differs = (a: number, b: number) => Math.abs(a - b) > b * 0.02;
const compared = (l: AiDraftLine): AiDraftLine =>
  l.flags.includes('check') ? l : { ...l, flags: [...l.flags, 'check'] };

/** The line is counted in packs already: how much one holds, as the reader said it or the paper's figures give it. */
function counted(l: AiDraftLine, item: Item | null): { line: AiDraftLine; holds?: Holds } {
  const p = l.proposed_item ?? {};
  const [seen, second] = [...(l.source_text ?? '').matchAll(COUNT)];
  const plain = !!seen && !second && !Number(seen[2] ?? 0) && Number(seen[1]) === l.qty;
  const paper = plain && !l.flags.includes('qty_unclear') ? onPaper(l, l.qty) : null;
  const said =
    validPack(p.holds) && typeof p.holds_unit === 'string'
      ? { size: p.holds, unit: p.holds_unit }
      : null;
  if (l.flags.includes('name_unclear')) {
    const holds = paper ?? said;
    return { line: l, ...(holds ? { holds } : {}) };
  }
  if (!l.item_id) {
    // A new item: its size is the one it came with, unless the figures on the paper say otherwise.
    const same =
      typeof p.unit2 === 'string' && !!paper && unitWord(p.unit2) === unitWord(paper.unit);
    return same && typeof p.conv1 === 'number' && differs(p.conv1, paper.size)
      ? { line: compared({ ...l, proposed_item: { ...p, conv1: paper.size } }) }
      : { line: l };
  }
  const sizes = !!item && hasSizes(item);
  // Weighed goods, 727 kg in 29 packs: no pack has such a size, so the line counts the kg. Never the item's own size.
  const per = ratePer(l.source_text ?? '');
  const total = amountOf(l);
  if (
    plain &&
    !paper &&
    per?.paise &&
    total &&
    sizes &&
    unitWord(item.unit2!) === unitWord(per.of)
  ) {
    const qty = Math.round((total / per.paise) * 1000) / 1000;
    const exact = Math.round(qty * per.paise) === total;
    if (l.received_qty != null && l.received_qty < l.qty)
      return { line: compared(l), ...(said ? { holds: said } : {}) };
    return {
      line: compared({
        ...l,
        qty,
        unit_level: 2,
        received_qty: null,
        unit_price_paise: exact ? per.paise : 0,
        printed_line_total_paise: total,
      }),
    };
  }
  const holds =
    paper && sizes && unitWord(item.unit2!) === unitWord(paper.unit) ? paper : (said ?? undefined);
  if (!holds) return { line: l };
  const wrong = !!paper && !!said && holds === paper && differs(said.size, paper.size);
  // Another size than this item's own, and nothing on the paper to prove it.
  const other =
    !paper && sizes && unitWord(item.unit2!) === unitWord(holds.unit) && differs(Number(item.conv1), holds.size); // prettier-ignore
  return { line: wrong || other ? compared(l) : l, holds };
}

export function inPacks(
  l: AiDraftLine,
  item: Item | null,
): { line: AiDraftLine; holds?: Holds; saleLevel: 1 | 2 | 3 } {
  const p = l.proposed_item ?? {};
  const saleLevel = l.unit_level as 1 | 2 | 3;
  const text = l.source_text ?? '';
  const unclear = l.flags.includes('name_unclear');
  const per = ratePer(text);
  // "10 pkt 55.50/Kg": is it ten at ₹2,775, or 500 at ₹55.50? Only the figures say so when the name could not be read.
  const inKg = !!per && Math.abs(l.qty * per.paise - amountOf(l)) <= nearly(l.qty);
  const big = unclear ? !inKg : !WEIGHED[unitWord(String((item ?? p).unit1 ?? ''))];
  if (l.unit_level === 1 && big) return { ...counted(l, item), saleLevel };
  const as = { line: l, saleLevel };
  if (l.flags.includes('qty_unclear') || l.flags.includes('unit_unclear')) return as;
  const isNew = !unclear && !l.item_id;
  const has: Partial<Record<string, unknown>> = unclear ? {} : isNew ? p : { ...item };
  const loose = unclear ? per?.of : has[`unit${saleLevel}`];
  if (typeof loose !== 'string' || !loose.trim() || saleLevel === 3) return as;
  const [seen, second] = [...text.matchAll(COUNT)];
  if (!seen || second || Number(seen[2] ?? 0) > 0) return as;
  const most = WEIGHED[unitWord(loose)];
  if (!unclear) {
    const first = typeof has.unit1 === 'string' ? has.unit1 : '';
    if (saleLevel === 2) {
      if (WEIGHED[unitWord(first)] || (item && !hasSizes(item))) return as;
      // Pieces are only counted in packs when the paper names that very pack.
      if (!most && unitWord(first) !== unitWord(seen[3]!)) return as;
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
  const own = Number(has.conv1);
  if (saleLevel === 2 && own > 0 && differs(size, own)) {
    // A new item keeps the size it came with, and "2 bag 10 kg" are two of its bags and something loose.
    const rest = Math.round((l.qty - n * own) * 1000) / 1000;
    const beside = [...text.matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)/gi)];
    if (isNew || beside.some((m) => Number(m[1]) === rest && unitWord(m[2]!) === unitWord(loose)))
      return as;
  }
  // It would have this unit twice.
  if (isNew && saleLevel === 1 && unitWord(String(p.unit2 ?? '')) === unitWord(seen[3]!)) return as;
  const billed = Math.round(l.qty * (l.unit_price_paise ?? 0));
  const total = amountOf(l);
  // The money stays as it is: only what rounding the rate makes.
  if (!total || (billed && Math.abs(billed - total) > nearly(l.qty))) return as;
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
