import type { Item, PurchaseExtras } from '@dsb-pro/adapters';
import type { PurchasePaymentType } from '@dsb-pro/core';
import { unitName } from './billCards';
import { PAYMENT_LABEL } from './billExtras';
import { cartonOf, packOf } from './packs';

// Possible duplicate purchase bill: a question only (see DuplicateBillSheet). It never blocks posting (the user can
// always say it is a different bill), and when nothing could be read (offline) it simply finds no match.
export type KnownBill = {
  id: string;
  partyId: string | null;
  billNo: string | null;
  businessDate: string;
  totalPaise: string | number;
  status?: string;
};
export type DuplicateMatch = { bill: KnownBill; reason: 'bill_no' | 'total' };

export const DUPLICATE_TOTAL_WINDOW_DAYS = 3;
/** The number to compare, or ''. A bill without a number is often saved as "NOBILL", "NA", "-" or "0": the same word on
 * two bills says nothing, so only text with a digit other than zero (in any script) is a number. */
export const billNumber = (s: string | null | undefined) => {
  const no = (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return /(?![0०])\p{Nd}/u.test(no) ? no : '';
};
const dayNumber = (iso: string) => {
  const t = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(t) ? null : Math.round(t / 86_400_000);
};

/** Every bill that could be the same one: the same bill number first (with the same total before another one), then the
 * same total, newest first. Without a bill number only the total and the date can match. */
export function findDuplicateBills(
  candidate: {
    partyId: string | null;
    billNo: string | null;
    businessDate: string;
    totalPaise: number | null;
  },
  bills: KnownBill[],
  /** sameTotal: false for a deliberate Repeat, which legitimately has the same total. */
  opts: { sameTotal?: boolean } = {},
): DuplicateMatch[] {
  if (!candidate.partyId) return [];
  const no = billNumber(candidate.billNo);
  const day = dayNumber(candidate.businessDate);
  const sameTotal = (b: KnownBill) => String(b.totalPaise) === String(candidate.totalPaise);
  const byNo: DuplicateMatch[] = [];
  const byTotal: DuplicateMatch[] = [];
  for (const b of bills) {
    if (b.partyId !== candidate.partyId || b.status === 'VOID') continue;
    if (no && billNumber(b.billNo) === no) {
      byNo.push({ bill: b, reason: 'bill_no' });
      continue;
    }
    if (opts.sameTotal === false || candidate.totalPaise === null || day === null) continue;
    const other = dayNumber(b.businessDate);
    if (other !== null && Math.abs(day - other) <= DUPLICATE_TOTAL_WINDOW_DAYS && sameTotal(b))
      byTotal.push({ bill: b, reason: 'total' });
  }
  const newest = (x: DuplicateMatch, y: DuplicateMatch) =>
    Number(sameTotal(y.bill)) - Number(sameTotal(x.bill)) ||
    y.bill.businessDate.localeCompare(x.bill.businessDate);
  return [...byNo.sort(newest), ...byTotal.sort(newest)];
}

/** What a bill line says, for the side-by-side list of two bills. */
export type ComparedLine = {
  itemId: string;
  name: string;
  qty: string;
  unit: string;
  /** Pieces in the carton, on a line in the big unit; null when that is not known. */
  pack: number | null;
  unitPricePaise: string | number;
};
/** The server keeps a carton's unit and its size apart ("CTN", 144), so they are compared apart. */
export const comparedUnit = (item: Item, level: 1 | 2 | 3, pack: number | undefined) => ({
  unit: unitName(item, level),
  pack: cartonOf(unitName(item, level), level, packOf(item, pack)),
});
export type LinePair = { name: string; mine: ComparedLine | null; saved: ComparedLine | null };

const sameLine = (a: ComparedLine, b: ComparedLine) =>
  Number(a.qty) === Number(b.qty) &&
  a.unit.trim().toLowerCase() === b.unit.trim().toLowerCase() &&
  (a.pack === null || b.pack === null || a.pack === b.pack) &&
  String(a.unitPricePaise) === String(b.unitPricePaise);
export const pairAgrees = (p: LinePair) => !!p.mine && !!p.saved && sameLine(p.mine, p.saved);

/** The saved bill's lines in order, each beside this bill's line of the same item; then this bill's other lines. */
export function pairLines(mine: ComparedLine[], saved: ComparedLine[]): LinePair[] {
  const left = [...mine];
  const take = (s: ComparedLine) => {
    const sameItem = (m: ComparedLine) =>
      m.itemId === s.itemId || m.name.trim().toLowerCase() === s.name.trim().toLowerCase();
    let i = left.findIndex((m) => sameItem(m) && sameLine(m, s));
    if (i < 0) i = left.findIndex(sameItem);
    return i < 0 ? null : left.splice(i, 1)[0]!;
  };
  const pairs = saved.map((s): LinePair => ({ name: s.name, mine: take(s), saved: s }));
  return [...pairs, ...left.map((m): LinePair => ({ name: m.name, mine: m, saved: null }))];
}

/**
 * Merges bill lists from several sources (server read, cached list), first source wins per id, except that a
 * bill any source has as VOID stays VOID: a bill only ever goes POSTED -> VOID, so a "posted" copy elsewhere is
 * stale (voided on another device) and must not raise a warning.
 */
export function mergeKnownBills(...lists: KnownBill[][]): KnownBill[] {
  const seen = new Map<string, KnownBill>();
  for (const list of lists)
    for (const b of list) {
      const prev = seen.get(b.id);
      if (!prev) seen.set(b.id, b);
      else if (b.status === 'VOID' && prev.status !== 'VOID')
        seen.set(b.id, { ...prev, status: 'VOID' });
    }
  return [...seen.values()];
}

/** An edit keeps the payment type, except a paid bill whose payment is no longer assigned to it (released/voided):
 * the server corrects that only as Credit. */
export const editPaymentType = (
  extras: Pick<PurchaseExtras, 'paymentType' | 'settlement'>,
): PurchasePaymentType =>
  extras.paymentType !== 'credit' &&
  extras.settlement.allocatedPaise !== null &&
  BigInt(extras.settlement.allocatedPaise) === 0n
    ? 'credit'
    : extras.paymentType;

/** A correction keeps how the saved bill was paid. A Cash or UPI payment chosen on the new entry is then recorded
 * nowhere, so the supplier would still show as owed: said before and after it is saved. */
export function paymentNotKept(typed: PurchasePaymentType, kept: PurchasePaymentType): string {
  return typed === 'credit' || typed === kept
    ? ''
    : ` The saved bill stays ${PAYMENT_LABEL[kept]}, so the ${PAYMENT_LABEL[typed]} payment you chose is NOT recorded.${kept === 'credit' ? ' After saving, use Pay Now in Ledger.' : ''}`;
}
