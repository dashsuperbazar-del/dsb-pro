import { defaultCostMode } from './costModePref';
import {
  canonicalQuantity,
  parseRupeesToPaise,
  purchaseLineTotalPaise,
  quantityTimesPaise,
} from '@dsb-pro/core';
import { normalizeUnitWord } from '@dsb-pro/core';
import type { Item } from '@dsb-pro/adapters';
import { hasSizes, packOf, sentPack, sizedItem, validPack } from './packs';
import type { PurchaseDraftLine } from './purchaseWorkflow';
import { closeEnough, deriveUnitCostFromTotal } from './purchaseCost';
import { describeItemUnits, sameUnits } from './newItem';
import { paiseToDecimal } from './money';
import { parsePercentBp, percentText } from './billExtras';
import { packWords, type BillRead } from './billRead';
import { unitWord } from './paperPacks';

export { hasSizes, MAX_PACK, packOf, sentPack, sizedItem, validPack } from './packs';

// Bill entry cards (old DSB "ITEM 1, ITEM 2 …" layout). Every item of the bill is an editable card; the
// posted lines are derived from the cards with exactly the rules the old single "add line" form used
// (canonical quantity, whole-paise unit cost); a typed line total that no whole-paise rate makes exactly is
// kept and its paise go to the bill's rounding.
// Nothing here changes what is posted: it only decides which cards become which request lines.

export type CostMode = 'unit' | 'total';
export type BillCardDraft = {
  item: Item | null;
  /** What was typed in the item name box (kept so an unfinished search survives a reload). */
  search: string;
  unitLevel: 1 | 2 | 3;
  /** 0108: how many of the next unit ONE big unit holds on this line (a carton of 144 of an item kept in 120s).
   * Unset: nobody chose yet, and it is the item's own size. Kept with the line, so it never changes by itself. */
  pack?: number;
  /** Nobody has seen a carton size on this line yet (a new item on it, a line read from paper): it still starts in
   * the size bought last. Gone once a figure is typed under the size shown. */
  packOpen?: true;
  qty: string;
  /** Rupees as typed: the cost per unit, or the whole amount for this item when costMode is 'total'. */
  price: string;
  costMode: CostMode;
  /** Paise per unit typed before switching to "Total"; reused while it still makes the total exactly,
   * so a per unit / total round trip never changes the stored unit cost. */
  unitHint?: number;
  /** Optional sale prices typed in the card's "Sale prices" box (lib/billSalePrices). Never posted with
   * the bill; written to the item after the bill posts. */
  sale?: CardSale;
  /** Discount % on this item as typed (old DSB "DISCOUNT %"); blank = none. */
  discount?: string;
  /** GST % as typed (old DSB "GST %"). Blank = the rate already includes GST (sent as null); a number,
   * 0 included, is ADDED on top of the discounted amount. */
  gst?: string;
  /** The rate was filled from the supplier's last bill (usual items): shown as a suggestion while the
   * rate is still that figure. Display only; never posted. */
  suggested?: { date: string; price: string };
  /** A new item the AI read from the bill photo: its units, and the one the quantity and rate are in.
   * Nothing is saved until the owner says so; it is dropped once the card has an item. */
  proposed?: ProposedUnits;
  /** 0105: a line whose name or unit could not be read: what the paper says, until it is answered. */
  read?: BillRead;
  /** 0110: the shelf count of an item of a billing group, typed with the delivery. */
  left?: ShelfCount;
};
/** Typed per unit, with the pieces that unit holds. all: this delivery was already on the shelf when it was counted. */
export type ShelfCount = { boxes: { per: number; text: string }[]; all?: true; at: number };
export type ProposedUnits = {
  unit1: string;
  unit2?: string;
  conv1?: string;
  unit3?: string;
  conv2?: string;
  level: 1 | 2 | 3;
  /** The units as the owner corrected them. Kept apart: the figures were read in the unit above. */
  typed?: Record<'unit1' | 'unit2' | 'conv1' | 'unit3' | 'conv2', string>;
};
/** The unit's name at a level ('' when there is none). */
export const unitNameAt = (
  u: { unit1: string; unit2?: string | null; unit3?: string | null },
  level: 1 | 2 | 3,
) => [u.unit1, u.unit2, u.unit3][level - 1]?.trim() ?? '';
/** "pcs" and "piece" are one unit. */
const sameWord = (a: string, b: string) => normalizeUnitWord(a) === normalizeUnitWord(b);
const sameUnitName = (item: Item, p: ProposedUnits) =>
  !!unitNameAt(p, p.level) &&
  unitNameAt(item, p.level).toLowerCase() === unitNameAt(p, p.level).toLowerCase();
/** Typed sale price box fields; a field left undefined shows the item's current price. */
export type CardSale = {
  level: 1 | 2 | 3;
  retail?: string;
  wsQty?: string;
  wsPrice?: string;
  /** Prices per 1 of the item's OTHER units (e.g. per pack while the main entry is per pcs). */
  /** auto* = filled from the main price (no price at that unit yet); a typed edit clears it. */
  more?: Partial<
    Record<1 | 2 | 3, { retail?: string; wsPrice?: string; autoRetail?: boolean; autoWs?: boolean }>
  >;
};
export type BillCard = BillCardDraft & { key: string };

export type CardResult =
  | { kind: 'blank' }
  | { kind: 'problem'; message: string }
  | {
      kind: 'ok';
      line: BillLine;
      /** Item total after discount and GST: what was typed or, for a rate, exactly the server's line total. */
      amountPaise: number;
      /** Quantity × rate (or the typed total), before discount and GST. */
      grossPaise: number;
    };
/** A posted line: the old add-line fields plus discount (basis points) and GST (basis points or null). */
export type BillLine = PurchaseDraftLine & {
  discountBp: number;
  gstBp: number | null;
  /** Only when no whole-paise rate makes the typed total: what this line must come to on the bill (after
   * discount and GST). billTotals makes the saved bill come to exactly these amounts. Never sent. */
  wantPaise?: number;
  /** 0110: on the shelf before this delivery, in the smallest unit, and when it was counted. */
  leftBefore?: string;
  leftAt?: number;
};

let seq = 0;
const newKey = () => `card-${Date.now().toString(36)}-${(seq++).toString(36)}`;

export function emptyCard(): BillCard {
  return {
    key: newKey(),
    item: null,
    search: '',
    unitLevel: 1,
    qty: '',
    price: '',
    costMode: defaultCostMode(),
  };
}

export function isBlankCard(c: BillCardDraft): boolean {
  return (
    !c.item &&
    !c.search.trim() &&
    !c.qty.trim() &&
    !c.price.trim() &&
    !c.discount?.trim() &&
    !c.gst?.trim() &&
    // A line that is on the paper is never an empty row: skipped as one, the bill would post without it.
    !c.read
  );
}

/** Nothing chosen or entered yet (a half-typed search may be replaced by a scan or voice result). */
export function isUntouchedCard(c: BillCardDraft): boolean {
  return !c.item && !c.qty.trim() && !c.price.trim();
}

/** Put an item (and unit) on a card. A different item or unit clears quantity and cost, because they were
 * entered for the old one ("2 x Rs 1800" per carton must never become 2 pieces at Rs 1800). */
export function withItem<T extends BillCardDraft>(c: T, item: Item, unitLevel: 1 | 2 | 3 = 1): T {
  const read = c.item && c.item.id !== item.id ? readAgain(c) : c.read;
  const same = c.item?.id === item.id && c.unitLevel === unitLevel;
  const put = putItem(c, item, unitLevel);
  return settleRead({
    ...put,
    ...(same || put.pack !== undefined || !hasSizes(item) ? {} : { packOpen: true as const }),
    ...(read ? { read } : {}),
  });
}
/** Typing over a chosen item drops it, with the quantity and cost entered for it. */
export function dropItem<T extends BillCardDraft>(c: T, search: string): T {
  return {
    ...c,
    search,
    item: null,
    unitLevel: 1,
    pack: undefined,
    packOpen: undefined,
    qty: '',
    price: '',
    costMode: defaultCostMode(),
    unitHint: undefined,
    sale: undefined,
    discount: undefined,
    gst: undefined,
    suggested: undefined,
    ...(c.read ? { read: readAgain(c) } : {}),
  };
}

/** A line from a photo that still needs an answer: which item, or which unit its quantity is in. */
export function waitsForAnswer(c: Pick<BillCardDraft, 'read'>): boolean {
  return !!c.read && !c.read.state;
}
/** The figures of an unclear line still wait for the unit they are in ("20 of what?"). */
export function asksUnit(c: BillCardDraft): boolean {
  return waitsForAnswer(c) && !!c.item;
}
/** Puts the paper's quantity and rate on the line, in the unit the owner named. */
export function readInUnit<T extends BillCardDraft>(c: T, unitLevel: 1 | 2 | 3): T {
  const { read, item } = c;
  if (!read) return c;
  const { pack: was, said } = read;
  const fits = was && item && hasSizes(item) && unitWord(item.unit2!) === unitWord(was.unit);
  // Asked for again (a changed item): "2 CTN of 144 PC" is still that, whatever the item's own size is now. Only with
  // those figures: any others are of the size shown on the line.
  const size =
    unitLevel === 1 && fits && !said && !read.sized
      ? { pack: was.own ? undefined : was.size, packOpen: undefined }
      : {};
  return keepSale(c, {
    ...c,
    unitLevel,
    ...size,
    ...readFigures(c, unitLevel),
    read: {
      ...read,
      state: 'placed',
      ...(was && (unitLevel === 1 || said) ? { sized: true as const } : {}),
    },
  });
}
const sameNumber = (a: string, b: string) =>
  a.trim() === b.trim() || (!!a.trim() && !!b.trim() && Number(a) === Number(b));
/** "2 bag" is on the paper, and Bag is this item's only unit: the figures are in it after all. With the same number
 * before another word too, or another pack on the line ("10 box … 10 pcs"), it may be a pack's size. */
function writtenInItsUnit(r: BillRead, item: Item): boolean {
  const unit = (w: string) => normalizeUnitWord(w) ?? w.trim().toLowerCase().replace(/s$/, '');
  const qty = r.billed ?? r.qty;
  // "5-0 pkt": five, and nothing loose beside them.
  const after = [...r.text.matchAll(/(\d+(?:\.\d+)?)(?:\s?-\s?0)?[\s-]*(\p{L}+)/gu)]
    .filter((m) => !!qty.trim() && Number(m[1]) === Number(qty) && !/^(x|rs)$/i.test(m[2]!))
    .map((m) => unit(m[2]!));
  return (
    after.length > 0 &&
    [...after, ...packWords(r.text).map(unit)].every((w) => w === unit(item.unit1))
  );
}
/** The item has one unit, and the paper may count in another one. */
const notInItsUnit = (r: BillRead, item: Item) =>
  !!r.otherUnit && unitChoices(item).length === 1 && !writtenInItsUnit(r, item);
/** What goes on the line: the paper's figures, or the ones the owner said. */
const readFigures = (
  c: BillCardDraft,
  level: 1 | 2 | 3 = c.unitLevel,
): ReturnType<typeof paperFigures> => ({
  ...paperFigures(packOnPaper(c, level) === 'loose' ? inLoose(c.read!) : c.read!),
  ...c.read!.said,
});
/** The paper says what one pack holds ("10 pkt" of 50 kg). 'pack': this item is bought in packs of that unit. 'loose':
 * this is the unit they are weighed in. */
function packOnPaper(c: BillCardDraft, level: 1 | 2 | 3 = 1): 'pack' | 'loose' | null {
  const holds = c.read?.typed ? undefined : c.read?.pack;
  if (!holds || !c.item) return null;
  if (unitWord(unitNameAt(c.item, level)) === unitWord(holds.unit)) return 'loose';
  return level === 1 && hasSizes(c.item) && unitWord(c.item.unit2!) === unitWord(holds.unit)
    ? 'pack'
    : null;
}
/** The same goods and the same money in the loose unit: 10 packs at ₹2,775 are 500 kg at ₹55.50. */
function inLoose(r: BillRead): Parameters<typeof paperFigures>[0] {
  const times = (q: string) => (q ? String(Number((Number(q) * r.pack!.size).toFixed(6))) : q);
  const each = Math.round(Number(r.price) * 100) / r.pack!.size;
  return {
    qty: times(r.qty),
    ...(r.billed ? { billed: times(r.billed) } : {}),
    price: r.price && Number.isInteger(each) ? String(each / 100) : '',
    totalPaise: r.totalPaise,
  };
}
/** An item said aloud on a line from a photo. Figures said without a unit wait for it, like the paper's: "rabbit 20 140"
 * must never become 20 cartons. */
export function saidOnRead<T extends BillCardDraft>(
  c: T,
  v: {
    item: Item;
    level: 1 | 2 | 3 | null;
    qty: string;
    price: string;
    costMode?: 'unit' | 'total' | null;
  },
  usual: 1 | 2 | 3,
): T {
  const chosen = withItem(c, v.item, v.level ?? usual);
  // Only the name was said: the paper's own figures stay.
  if (!v.qty && !v.price) return v.level && asksUnit(chosen) ? readInUnit(chosen, v.level) : chosen;
  const r = chosen.read!;
  const paper = paperFigures(r);
  // The paper's rate or amount stays beside a quantity said without one only when it belongs to it: none could be
  // read, or it is the same quantity on a line that still waited (a carton's rate is not the next item's).
  const waited = waitsForAnswer(c.item && c.item.id !== v.item.id ? { read: readAgain(c) } : c);
  const paid =
    !v.price && !notInItsUnit(r, v.item) && (!r.qty || (waited && sameNumber(v.qty, r.qty)));
  const said = {
    qty: v.qty,
    price: paid ? paper.price : v.price,
    costMode: paid ? paper.costMode : (v.costMode ?? 'unit'),
  };
  const read: BillRead = { ...r, said, state: undefined };
  const waits: T = { ...chosen, qty: '', price: '', read };
  if (!v.level) return unitChoices(v.item).length > 1 ? waits : readInUnit(waits, 1);
  // Said in this unit: another unit tapped later clears them, as always.
  const placed = readInUnit(waits, v.level);
  return { ...placed, read: { ...placed.read!, said: undefined } };
}
/** The line holds the paper's own figures, as placed: nothing on it was typed by the owner. */
function holdsPaper(c: BillCardDraft): boolean {
  if (c.read?.state !== 'placed') return false;
  const paper = readFigures(c);
  return (
    sameNumber(c.qty, paper.qty) &&
    sameNumber(c.price, paper.price) &&
    c.costMode === paper.costMode
  );
}
/** The wrong item was tapped: its figures wait for the right one. Once the owner said or typed any, the paper's never
 * come back. */
function readAgain(c: BillCardDraft): BillRead | undefined {
  if (!c.read) return undefined;
  if (c.read.said) return ownFigures(c.read);
  const refused = c.read.state === 'shown' && c.read.otherUnit && !c.qty.trim() && !c.price.trim();
  if (!refused && !holdsPaper(c)) return c.read;
  // The size goes with the figures, to the right item.
  return { ...c.read, state: undefined, ...(c.read.sized ? { sized: undefined } : {}) };
}
/** The owner said other figures than the paper's, and the line has no place for them yet. */
export const ownFigures = (r: BillRead): BillRead => ({ ...r, said: undefined, state: 'own' });
/** A quantity nobody could read stays empty beside the line's amount: typed once, it gives the rate. So does the amount
 * for a rate nobody could read, unless fewer came than it was written for. */
export function paperFigures(
  r: Pick<BillRead, 'qty' | 'price' | 'totalPaise' | 'billed'>,
): Pick<BillCardDraft, 'qty' | 'price' | 'costMode' | 'unitHint' | 'suggested'> {
  const byTotal = r.totalPaise !== null && (!r.qty || (!r.price && !r.billed));
  return {
    qty: r.qty,
    price: byTotal ? paiseToDecimal(r.totalPaise!) : r.price,
    costMode: byTotal ? 'total' : 'unit',
    unitHint: undefined,
    suggested: undefined,
  };
}
/** The unit chips: while the line still holds the paper's own figures, they follow the unit named; figures the
 * owner typed were for the old unit and are cleared, as always. */
export function pickUnit<T extends BillCardDraft>(c: T, unitLevel: 1 | 2 | 3): T {
  if (!c.item) return c;
  return asksUnit(c) || holdsPaper(c) ? readInUnit(c, unitLevel) : withItem(c, c.item, unitLevel);
}
/** With one unit there is nothing to ask; with more, cartons must never be taken for pieces. */
function settleRead<T extends BillCardDraft>(c: T): T {
  if (!asksUnit(c)) return c;
  // The paper names the pack and what it holds: that is this item's big unit, or so much of its only one.
  if (!c.read!.said && packOnPaper(c)) return readInUnit(c, 1);
  if (unitChoices(c.item!).length > 1) return c;
  // Read in a unit this item does not have: "2 cartons at ₹1,400" must never become 2 pieces at ₹1,400.
  return notInItsUnit(c.read!, c.item!)
    ? { ...c, read: { ...c.read!, state: 'shown' } }
    : readInUnit(c, 1);
}

function putItem<T extends BillCardDraft>(c: T, item: Item, unitLevel: 1 | 2 | 3): T {
  // Figures the AI read are in the new item's unit: an existing item keeps them only when its units are the
  // same, otherwise "2 bags at ₹480" could become 2 packets at ₹480.
  if (!c.item && c.proposed) {
    const { proposed, ...rest } = c;
    const same =
      sameUnits(item, { name: item.name, ...(proposed.typed ?? proposed) }) &&
      sameUnitName(item, proposed);
    // With no figures left on the card, a scanned or spoken unit is the one that counts.
    const figures = !!c.qty.trim() || !!c.price.trim();
    return {
      ...(rest as T),
      item,
      search: item.name,
      unitLevel: same && figures ? proposed.level : unitLevel,
      ...(same
        ? {}
        : {
            qty: '',
            price: '',
            costMode: defaultCostMode(),
            sale: undefined,
            unitHint: undefined,
          }),
      proposed: undefined,
    };
  }
  // Choosing the first item keeps a quantity typed before it; only a change of item or unit clears.
  if (!c.item || (c.item.id === item.id && c.unitLevel === unitLevel))
    return { ...c, item, search: item.name, unitLevel };
  // Sale prices were typed for the old item; a change of purchase unit keeps them (they name their own unit),
  // but for a price per CTN when that is another size of CTN now: ₹720 a CTN of 144 is not the price of one of 120.
  // Discount and GST belong to the item; a change of unit keeps them, a different item drops them.
  const { sale, discount, gst, pack, ...rest } = c;
  const same = c.item.id === item.id;
  return keepSale(c, {
    ...(rest as T),
    ...(same && pack !== undefined ? { pack } : {}),
    ...(same && sale ? { sale } : {}),
    ...(same && discount !== undefined ? { discount } : {}),
    ...(same && gst !== undefined ? { gst } : {}),
    item,
    search: item.name,
    unitLevel,
    qty: '',
    price: '',
    costMode: defaultCostMode(),
    unitHint: undefined,
    // A rate suggested for the old item or unit no longer applies.
    suggested: undefined,
    // The shelf was counted for the old item.
    left: same ? c.left : undefined,
  });
}

/** Put an item just created from the card's own form on it. The AI's figures stay when the unit they were read
 * in is still there under the same name (a corrected pack count does not change "12 Pkt at ₹230"). */
export function withCreatedItem<T extends BillCardDraft>(c: T, item: Item, keepTyped: boolean): T {
  const p = c.proposed;
  const same = !!p && sameUnitName(item, p);
  // Made with packs of another size than the paper's: the owner's size counts.
  const was = c.read?.typed ? undefined : c.read?.pack;
  const own = was && hasSizes(item) && unitWord(item.unit2!) === unitWord(was.unit);
  return settleRead({
    ...c,
    ...(own ? { read: { ...c.read!, pack: { ...was, size: Number(item.conv1) } } } : {}),
    item,
    search: item.name,
    unitLevel: same ? p.level : 1,
    ...(same || (keepTyped && !p) ? {} : { qty: '', price: '', costMode: defaultCostMode() }),
    unitHint: undefined,
    sale: same ? c.sale : undefined,
    proposed: undefined,
  });
}

/** The line's item was corrected (its units, or a new item in its place): the quantity and rate stay with the unit
 * they were typed in ("24 pcs" stays 24 pcs when pcs becomes the small unit of a carton). When that unit is gone they
 * are cleared: 288 pieces must never become 288 cartons. */
export function withCorrectedItem<T extends BillCardDraft>(c: T, item: Item): T {
  if (!c.item) return c;
  const old = c.item;
  const typed = unitNameAt(old, c.unitLevel).toLowerCase();
  const units = unitChoices(item);
  const now =
    units.find((u) => u.name.trim().toLowerCase() === typed) ??
    units.find((u) => !!normalizeUnitWord(typed) && sameWord(u.name, typed));
  const gone = now ? {} : { qty: '', price: '', costMode: defaultCostMode(), unitHint: undefined };
  return settleRead({
    ...c,
    item,
    search: item.name,
    unitLevel: now?.level ?? 1,
    ...gone,
    // The figures of the paper wait for a unit again.
    ...(!now && c.read ? { read: { ...readAgain(c)!, otherUnit: true } } : {}),
    // The carton size chosen stays while a carton is counted the same way ("PC" written "PCS"), not when the numbers
    // changed.
    ...(now && item.unit2 && sameCount(old, item) ? {} : { pack: undefined }),
    // Typed sale prices belong to these units: any change in them, and they are typed again.
    sale: describeItemUnits(old) === describeItemUnits(item) ? c.sale : undefined,
    suggested: undefined,
    left: sameCount(old, item) ? c.left : undefined,
  });
}

const sameCount = (a: Item, b: Item) =>
  Number(a.conv1) === Number(b.conv1) && Number(a.conv2 ?? 1) === Number(b.conv2 ?? 1);

/** A saved draft's line whose item was corrected, archived or merged since: the item is asked for again, and the
 * figures wait beside the line, in the unit they were typed in. */
export function askItemAgain<T extends BillCardDraft>(c: T): T {
  if (!c.item) return c;
  const { name } = c.item;
  const total = c.costMode === 'total';
  const paise = total && c.price.trim() ? Math.round(Number(c.price) * 100) : null;
  const typed = !!c.qty.trim() || !!c.price.trim();
  // The size its figures were typed under, the item's own included; none when nobody saw one yet.
  const size = c.unitLevel === 1 && hasSizes(c.item) && !c.packOpen ? packOf(c.item, c.pack) : null;
  return {
    ...c,
    item: null,
    search: name,
    unitLevel: 1,
    pack: undefined,
    packOpen: undefined,
    qty: '',
    price: '',
    costMode: defaultCostMode(),
    unitHint: undefined,
    sale: undefined,
    suggested: undefined,
    left: undefined,
    read: typed
      ? {
          text: `${name}, ${c.qty.trim() || '?'} ${unitNameAt(c.item, c.unitLevel)}${
            size === null ? '' : ` of ${size} ${c.item.unit2}`
          }`,
          qty: c.qty.trim(),
          price: total ? '' : c.price.trim(),
          totalPaise: Number.isSafeInteger(paise) ? paise : null,
          otherUnit: true,
          changed: true,
          typed: true,
          ...(size === null
            ? {}
            : {
                pack: {
                  size,
                  unit: c.item.unit2!,
                  ...(size === packOf(c.item, undefined) ? { own: true } : {}),
                },
              }),
          ...(c.read?.strip ? { strip: c.read.strip } : {}),
        }
      : // Not answered yet, or left for the owner to type: what the paper says stays.
        c.read && {
          ...c.read,
          // Figures said aloud were for the old item: the owner types them, as after a wrong pick.
          state: c.read.said || c.read.state === 'own' ? 'own' : undefined,
          said: undefined,
          otherUnit: true,
          changed: true,
        },
  };
}

/** The unit names an item can be bought in, base first (old DSB "PURCHASED IN" buttons). */
export function unitChoices(item: Item): { level: 1 | 2 | 3; name: string }[] {
  const out: { level: 1 | 2 | 3; name: string }[] = [{ level: 1, name: item.unit1 }];
  if (item.unit2) out.push({ level: 2, name: item.unit2 });
  if (item.unit3) out.push({ level: 3, name: item.unit3 });
  return out;
}

export function unitName(item: Item, level: 1 | 2 | 3): string {
  return unitChoices(item).find((u) => u.level === level)?.name ?? item.unit1;
}

// ---- Carton sizes (0108): one item, bought in cartons of 120 and of 144 ----
/** The unit of a line, with its size when that is not the item's own: "CTN of 144 PC". */
export const lineUnitName = (item: Item, level: 1 | 2 | 3, pack: number | undefined): string =>
  sentPack(item, level, pack).pack === undefined
    ? unitName(item, level)
    : `${unitName(item, level)} of ${pack} ${item.unit2}`;
/**
 * The size a line starts in: the one this supplier sent last, else the one bought last from anyone. Nothing when
 * the item is only known in its own size, so a line says a size only when there is one to say.
 */
export function startPack(
  item: Item,
  sizes: readonly { pack: number; newest: boolean }[] | undefined,
  lastFromSupplier?: { unitLevel: number; conv1: number | null },
): number | undefined {
  if (!hasSizes(item)) return undefined;
  const last = lastFromSupplier?.unitLevel === 1 ? lastFromSupplier.conv1 : null;
  if (validPack(last) && (last !== packOf(item, undefined) || sizes)) return last;
  return sizes?.find((s) => s.newest)?.pack;
}

/**
 * The size to put on a line that has none yet, or nothing to change. Figures typed with the item's own size on the
 * screen keep that size for good (a saved draft, a refused offline bill): only a blank line, or one whose size nobody
 * saw yet, may start in the size bought last.
 */
export function settledPack(
  c: BillCardDraft,
  sizes: readonly { pack: number; newest: boolean }[] | undefined,
  lastFromSupplier?: { unitLevel: number; conv1: number | null },
): number | undefined {
  if (!c.item || c.unitLevel !== 1 || c.pack !== undefined || asksUnit(c) || !hasSizes(c.item))
    return undefined;
  if (!c.packOpen && (c.qty.trim() || c.price.trim()))
    return packOf(c.item, undefined) ?? undefined;
  return startPack(c.item, sizes, lastFromSupplier);
}

/** Sale prices typed (or filled in) per carton were for the size before (0109); those of the smaller units stay. */
function keepSale<T extends BillCardDraft>(was: BillCardDraft, now: T): T {
  const size = (c: BillCardDraft) =>
    c.item ? sentPack(c.item, c.unitLevel, c.pack).pack : undefined;
  if (!now.sale || size(was) === size(now)) return now;
  const { more, ...main } = now.sale;
  const rest = more && Object.fromEntries(Object.entries(more).filter(([level]) => level !== '1'));
  return {
    ...now,
    sale: { ...(main.level === 1 ? { level: 1 } : main), ...(rest ? { more: rest } : {}) },
  };
}
/** Puts a line in a carton size. Its cost stays. */
export function withPack<T extends BillCardDraft>(c: T, pack: number | undefined): T {
  return keepSale(c, { ...c, pack, packOpen: undefined });
}
/** Another size chosen: a rate suggested for the size before (₹720 a carton of 144) must not stay on this one. */
export function pickPack<T extends BillCardDraft>(c: T, pack: number | undefined): T {
  const picked = withPack(c, pack);
  if (!c.item || packOf(c.item, pack) === packOf(c.item, c.pack)) return picked;
  const stale = !!c.suggested && c.costMode === 'unit' && c.price === c.suggested.price;
  return { ...picked, ...(stale ? { price: '', suggested: undefined } : {}) };
}

export function evaluateCard(c: BillCardDraft): CardResult {
  if (isBlankCard(c)) return { kind: 'blank' };
  const item = c.item;
  if (!item) return { kind: 'problem', message: 'Choose the item.' };
  if (asksUnit(c)) return { kind: 'problem', message: 'Tap the unit it was bought in.' };
  if (!unitChoices(item).some((u) => u.level === c.unitLevel))
    return { kind: 'problem', message: 'Choose the unit it was bought in.' };
  let qty: string;
  try {
    qty = canonicalQuantity(c.qty);
  } catch {
    return {
      kind: 'problem',
      message: c.qty.trim()
        ? 'Enter a purchase quantity with at most 6 decimal places.'
        : 'Enter the quantity.',
    };
  }
  let unitPricePaise: number;
  if (c.costMode === 'total') {
    const derived = deriveUnitCostFromTotal(c.qty, c.price);
    if (!derived.ok) return { kind: 'problem', message: derived.message };
    const totalPaise = derived.lineTotalPaise - derived.diffPaise;
    const hint = c.unitHint;
    if (
      hint !== undefined &&
      Number.isSafeInteger(hint) &&
      hint >= 0 &&
      quantityTimesPaise(qty, hint) === totalPaise
    )
      return withAdjustments(
        c,
        { item, unitLevel: c.unitLevel, qty, unitPricePaise: hint },
        totalPaise,
      );
    if (!derived.exact) {
      if (!closeEnough(derived))
        return {
          kind: 'problem',
          message:
            'This total cannot be stored exactly as a unit cost. Use the suggested unit cost, or enter the cost per unit.',
        };
      // Owner, 23 Dec: the typed total stands; the paise go to the bill's rounding (billTotals).
      return withAdjustments(
        c,
        { item, unitLevel: c.unitLevel, qty, unitPricePaise: derived.unitPaise },
        totalPaise,
        true,
      );
    }
    unitPricePaise = derived.unitPaise;
  } else {
    if (!c.price.trim()) return { kind: 'problem', message: 'Enter the cost per unit.' };
    try {
      unitPricePaise = parseRupeesToPaise(c.price);
    } catch {
      return { kind: 'problem', message: 'Enter the cost per unit in rupees.' };
    }
    if (!(unitPricePaise >= 0) || !Number.isSafeInteger(unitPricePaise))
      return { kind: 'problem', message: 'Enter the cost per unit.' };
  }
  let grossPaise: number;
  try {
    grossPaise = quantityTimesPaise(qty, unitPricePaise);
  } catch {
    return { kind: 'problem', message: 'This amount is too large. Check the quantity and cost.' };
  }
  return withAdjustments(c, { item, unitLevel: c.unitLevel, qty, unitPricePaise }, grossPaise);
}

/** Discount and GST on a complete line; the item total is core purchaseLineTotalPaise (the server's figure). */
function withAdjustments(
  c: BillCardDraft,
  base: PurchaseDraftLine,
  grossPaise: number,
  typedTotal = false,
): CardResult {
  let discountBp: number;
  let gstBp: number | null;
  try {
    discountBp = parsePercentBp(c.discount ?? '') ?? 0;
  } catch {
    return { kind: 'problem', message: 'Enter the discount as a % from 0 to 100.' };
  }
  try {
    gstBp = parsePercentBp(c.gst ?? '');
  } catch {
    return { kind: 'problem', message: 'Enter GST as a % from 0 to 100, or leave it blank.' };
  }
  let amountPaise: number;
  try {
    amountPaise = purchaseLineTotalPaise({
      ...(typedTotal
        ? { qty: '1', unitPricePaise: grossPaise }
        : { qty: base.qty, unitPricePaise: base.unitPricePaise }),
      discountBp,
      gstBp,
    });
  } catch {
    return { kind: 'problem', message: 'This amount is too large. Check the quantity and cost.' };
  }
  const line = {
    ...base,
    ...sentPack(base.item, base.unitLevel, c.pack),
    discountBp,
    gstBp,
    ...(typedTotal ? { wantPaise: amountPaise } : {}),
  };
  return { kind: 'ok', line, amountPaise, grossPaise };
}

/** Pieces a line brings, in the smallest unit. */
export function linePieces(l: Pick<BillLine, 'item' | 'unitLevel' | 'qty' | 'pack'>): number {
  const i = sizedItem(l.item, l.pack);
  const c2 = i.unit3 ? Number(i.conv2 ?? 1) : 1;
  const per =
    l.unitLevel === 1 ? (i.unit2 ? Number(i.conv1 ?? 1) : 1) * c2 : l.unitLevel === 2 ? c2 : 1;
  return Math.round(Number(l.qty) * per * 1e6) / 1e6;
}

/** What was on the shelf before the delivery. null: nothing typed. A text: what is wrong with it. */
export function shelfCount(left: ShelfCount, delivered: number): number | null | string {
  const typed = left.boxes.filter((b) => b.text.trim());
  if (!typed.length) return null;
  if (!typed.every((b) => /^\d{1,7}(\.\d{1,3})?$/.test(b.text.trim())))
    return 'The shelf count needs plain numbers, like 3 or 0. Or clear it.';
  const sum = typed.reduce((s, b) => s + Number(b.text) * b.per, 0) - (left.all ? delivered : 0);
  return sum < -1e-6
    ? 'The shelf count is less than this delivery. Untick “with this delivery”, or clear the count.'
    : Math.max(0, Math.round(sum * 1e6) / 1e6);
}

export type BillFromCards = {
  /** Request lines in card order; blank cards are skipped. */
  lines: BillLine[];
  /** Cards that are started but cannot be posted yet ("Item 2: Enter the cost per unit."). */
  problems: { index: number; message: string }[];
  itemsTotalPaise: number;
};

export function billFromCards(cards: BillCardDraft[]): BillFromCards {
  const lines: BillLine[] = [];
  const problems: { index: number; message: string }[] = [];
  let itemsTotalPaise = 0;
  const results = cards.map(evaluateCard);
  // What the bill brings of each item: a count that includes the delivery includes all its lines.
  const brings = new Map<string, number>();
  for (const r of results)
    if (r.kind === 'ok')
      brings.set(r.line.item.id, (brings.get(r.line.item.id) ?? 0) + linePieces(r.line));
  const counted = new Set<string>();
  results.forEach((r, index) => {
    if (r.kind === 'ok') {
      const { item } = r.line;
      const left = cards[index]!.left;
      // One count per item, and only while it is billed as part of a group.
      if (left && item.group_id && !counted.has(item.id)) {
        const n = shelfCount(left, brings.get(item.id)!);
        if (typeof n === 'string') {
          problems.push({ index, message: n });
          return;
        }
        if (n !== null) {
          counted.add(item.id);
          Object.assign(r.line, { leftBefore: String(n), leftAt: left.at });
        }
      }
      lines.push(r.line);
      itemsTotalPaise += r.amountPaise;
    } else if (r.kind === 'problem') problems.push({ index, message: r.message });
  });
  return { lines, problems, itemsTotalPaise };
}

export type BillSummary = {
  /** Rows that are in the total and will be posted. */
  ready: number;
  /** Started rows that are NOT in the total (no item chosen, no quantity, a bad figure …). */
  notReady: number;
  /** Empty rows, ignored. */
  blank: number;
  /** 0-based index of the first not-ready row, or -1. */
  firstNotReady: number;
};

/** How many rows count, need a look, or are empty; so the total never hides a row silently. */
export function summarizeBill(bill: BillFromCards, cardCount: number): BillSummary {
  const ready = bill.lines.length;
  const notReady = bill.problems.length;
  return {
    ready,
    notReady,
    blank: Math.max(0, cardCount - ready - notReady),
    firstNotReady: bill.problems.length ? Math.min(...bill.problems.map((p) => p.index)) : -1,
  };
}

export function cardFromLine(
  l: PurchaseDraftLine & { discountBp?: number; gstBp?: number | null },
): BillCard {
  return {
    key: newKey(),
    item: l.item,
    search: l.item.name,
    unitLevel: l.unitLevel,
    ...(l.pack === undefined ? {} : { pack: l.pack }),
    qty: l.qty,
    price: paiseToDecimal(l.unitPricePaise),
    costMode: 'unit',
    ...(l.discountBp ? { discount: percentText(l.discountBp) } : {}),
    ...(l.gstBp !== undefined && l.gstBp !== null ? { gst: percentText(l.gstBp) } : {}),
  };
}

/** Tap-to-add (recent supplier items): fills a trailing empty card, otherwise appends a new one. */
export function addLineAsCard(cards: BillCard[], line: PurchaseDraftLine): BillCard[] {
  return addCardAtEnd(cards, cardFromLine(line));
}
export function addCardAtEnd(cards: BillCard[], card: BillCard): BillCard[] {
  const last = cards[cards.length - 1];
  if (last && isBlankCard(last)) return [...cards.slice(0, -1), card];
  return [...cards, card];
}

/** Switch per unit ⇄ total. The other figure is filled only when it is exact; otherwise it is cleared. */
export function switchCostMode(c: BillCard, mode: CostMode): BillCard {
  if (c.costMode === mode) return c;
  // The cost figure alone decides the switch (a discount or GST typo never clears the cost).
  const r = evaluateCard({ ...c, discount: '', gst: '' });
  if (r.kind !== 'ok' || r.line.wantPaise !== undefined)
    return { ...c, costMode: mode, price: '', unitHint: undefined };
  return mode === 'total'
    ? {
        ...c,
        costMode: mode,
        price: paiseToDecimal(r.grossPaise),
        unitHint: r.line.unitPricePaise,
      }
    : { ...c, costMode: mode, price: paiseToDecimal(r.line.unitPricePaise), unitHint: undefined };
}

/** Old (single add-line form) drafts: committed cart lines, plus the half-typed form as one more card. */
export function cardsFromDraft(d: {
  cards?: BillCardDraft[];
  cart: PurchaseDraftLine[];
  lineItem: Item | null;
  search: string;
  unitLevel: 1 | 2 | 3;
  qty: string;
  price: string;
  costMode?: CostMode;
  editingLine: number | null;
}): BillCard[] {
  // A chosen item always shows its own name (AI drafts saved before 22 Dec stored a blank name box).
  if (d.cards)
    return d.cards.map((c) => ({ ...c, search: c.item?.name ?? c.search, key: newKey() }));
  const cards = d.cart.map(cardFromLine);
  const pending: BillCard = {
    key: newKey(),
    item: d.lineItem,
    search: d.search,
    unitLevel: d.unitLevel,
    qty: d.qty,
    price: d.price,
    costMode: d.costMode ?? 'unit',
  };
  if (d.editingLine !== null && d.editingLine < cards.length) {
    // The old form was editing that cart line; a blank form means the line itself is still the entry.
    if (!isBlankCard(pending)) cards[d.editingLine] = pending;
  } else if (!isBlankCard(pending)) cards.push(pending);
  return cards.length ? cards : [emptyCard()];
}

export function cardDrafts(cards: BillCard[]): BillCardDraft[] {
  return cards.map((c) => ({
    item: c.item,
    search: c.search,
    unitLevel: c.unitLevel,
    ...(c.pack !== undefined ? { pack: c.pack } : {}),
    ...(c.packOpen ? { packOpen: true as const } : {}),
    qty: c.qty,
    price: c.price,
    costMode: c.costMode,
    ...(c.unitHint !== undefined ? { unitHint: c.unitHint } : {}),
    ...(c.sale ? { sale: c.sale } : {}),
    ...(c.discount ? { discount: c.discount } : {}),
    ...(c.gst ? { gst: c.gst } : {}),
    ...(c.suggested ? { suggested: c.suggested } : {}),
    ...(c.proposed ? { proposed: c.proposed } : {}),
    ...(c.read ? { read: c.read } : {}),
    ...(c.left ? { left: c.left } : {}),
  }));
}

/** What the collapsed "More" part of a card holds that is not the default ("−2%", "+5% GST", "prices"),
 * so a value there is never hidden silently. Empty when everything there is at its default. */
export function moreBadges(c: BillCardDraft): string[] {
  const out: string[] = [];
  const d = c.discount?.trim();
  const g = c.gst?.trim();
  if (d) out.push(`−${d}%`);
  if (g) out.push(`+${g}% GST`);
  const s = c.sale;
  if (
    s &&
    ((['retail', 'wsQty', 'wsPrice'] as const).some((k) => s[k] !== undefined) ||
      Object.values(s.more ?? {}).some((m) => !!m?.retail?.trim() || !!m?.wsPrice?.trim()))
  )
    out.push('prices');
  return out;
}
