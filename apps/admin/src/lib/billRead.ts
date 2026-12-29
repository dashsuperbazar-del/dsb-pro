import type { AiDraftLine, Item, PhotoStrip } from '@dsb-pro/adapters';
import { normalizeUnitWord } from '@dsb-pro/core';
import { sameUnitAsLast, type UsualItem } from './usualItems';

/**
 * 0105 (owner, 24 Dec): what the paper says on a line the reader could not settle. On a handwritten bill the figures
 * check themselves; the name, or the unit the quantity is in, may not be readable. It stays on the card until the
 * owner answers, is never posted, and never picks anything by itself.
 */
export type BillRead = {
  /** The line as written, as well as it could be read. */
  text: string;
  qty: string;
  /** Rupees per unit, as typed in the rate box. */
  price: string;
  totalPaise: number | null;
  /** The quantity was worked out from amount ÷ rate, because it could not be read. */
  workedOut?: boolean;
  /** The quantity on the bill, when fewer came: `qty` is what came. */
  billed?: string;
  /** The figures are in a unit the item may not have: never put on an item with one unit. */
  otherUnit?: boolean;
  /** The line's item was changed or archived since: it is asked for again. */
  changed?: boolean;
  /** Not from a photo: the figures typed in a saved draft. */
  typed?: boolean;
  /** The carton size (0108) those figures were typed in, and the unit it counts: it comes back with them. `own`: the
   * item's own size, whatever that is now. On a line from a photo: what one pack holds, as the paper says. */
  pack?: { size: number; unit: string; own?: true };
  /** The line has had its carton size: the one of the draft never comes back over it. */
  sized?: true | undefined;
  /** The figures the owner said aloud for the item chosen, without naming the unit. They count over the paper's. */
  said?: { qty: string; price: string; costMode: 'unit' | 'total' };
  /** Not there: the line waits for the owner's answer. 'placed': its figures went on the line after the answer.
   * 'shown': only there to compare with; the line is an ordinary one. 'own': the owner said other figures, for another
   * item or one still to be tapped; they type them, and the paper's never go on the line. */
  state?: 'placed' | 'shown' | 'own';
  /** The name as read, not sure enough to be one: only offered to search with, or for a new item. */
  name?: string;
  /** The reader's best guess: offered first, never chosen. */
  guessId?: string;
  /** Where the line is on the bill's photos, in % of the picture. `doc` is the photo kept on this device. */
  strip?: PhotoStrip & { doc?: string };
};

/** The units of many pieces written on a line, whether or not the reader flagged them. */
export const PACK_WORDS =
  'dzn?|doz|dozens?|darjan|ctns?|cartons?|box(?:es)?|bx|bags?|bori|cases?|peti|bundles?|bdl|gross|pkts?|packets?|packs?|sets?|jars?';
const PACK = new RegExp(
  `(?:^|[^a-z])(${PACK_WORDS})(?![a-z])|(पेटी|दर्जन|बोरी|डिब्ब|कार्टन|पैकेट)`,
  'gi',
);
export const packWords = (text: string): string[] =>
  [...text.matchAll(PACK)].map((m) => (m[1] ?? m[2])!);

export function readFromLine(
  l: AiDraftLine,
  qty: string,
  price: string,
  more: Pick<BillRead, 'billed' | 'otherUnit' | 'state' | 'pack' | 'name'> = {},
): BillRead {
  const guess = l.proposed_item?.guess_item_id;
  const s = l.photo_strip;
  return {
    text: l.source_text?.trim() || l.proposed_item_name?.trim() || `line ${l.line_no}`,
    qty,
    price,
    totalPaise: l.printed_line_total_paise ?? null,
    ...(l.flags.includes('qty_from_amount') ? { workedOut: true } : {}),
    ...(typeof guess === 'string' ? { guessId: guess } : {}),
    ...(s ? { strip: { ...s } } : {}),
    ...more,
  };
}

export function validRead(r: unknown): boolean {
  const v = r as BillRead | undefined;
  if (v === undefined) return true;
  const s = v?.strip;
  return (
    !!v &&
    [v.text, v.qty, v.price].every((x) => typeof x === 'string') &&
    (v.totalPaise === null || Number.isSafeInteger(v.totalPaise)) &&
    [undefined, 'placed', 'shown', 'own'].includes(v.state) &&
    ['undefined', 'string'].includes(typeof v.name) &&
    (v.pack === undefined || (v.pack?.size > 0 && typeof v.pack.unit === 'string')) &&
    (v.said === undefined ||
      ([v.said?.qty, v.said?.price].every((x) => typeof x === 'string') &&
        ['unit', 'total'].includes(v.said?.costMode))) &&
    (s === undefined ||
      (!!s &&
        [s.page, s.top, s.bottom, s.left ?? 0, s.right ?? 0, s.turn ?? 0].every((x) =>
          Number.isFinite(x),
        )))
  );
}

export type ReadMatch = { item: Item; row?: UsualItem };
/**
 * Items to offer for an unclear name: the reader's guess, then what this supplier sold before at nearly the same rate
 * (the figures can be read, so the rate is the best clue; no rate: the amount for what was billed). Nothing is chosen here.
 */
export function readMatches(
  read: BillRead,
  rows: readonly UsualItem[],
  items: readonly Item[],
  onBill: ReadonlySet<string>,
): ReadMatch[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const out: ReadMatch[] = [];
  const guess = read.guessId ? byId.get(read.guessId) : undefined;
  if (guess) out.push({ item: guess });
  const each =
    Math.round(Number(read.price) * 100) ||
    Math.round((read.totalPaise ?? 0) / Number(read.billed ?? read.qty));
  const { pack } = read;
  const unit = (u: string) => normalizeUnitWord(u.trim().toLowerCase()) ?? u.trim().toLowerCase();
  if (each > 0 && each < Infinity) {
    const near = rows
      .map((row) => {
        // "10 pkt" of 50 kg at ₹2,775, and last time it was bought by the kg: ₹55.50 is what to compare.
        const paise = pack && unit(row.unitName) === unit(pack.unit) ? each / pack.size : each;
        return {
          row,
          item: byId.get(row.itemId),
          paise,
          off: Math.abs(row.unitPricePaise - paise),
        };
      })
      .filter(
        (m) =>
          m.item &&
          m.item.id !== guess?.id &&
          !onBill.has(m.item.id) &&
          m.off <= m.paise * 0.05 &&
          sameUnitAsLast(m.item, m.row),
      )
      .sort((a, b) => a.off - b.off);
    for (const m of near.slice(0, 4 - out.length)) out.push({ item: m.item!, row: m.row });
  }
  return out;
}
