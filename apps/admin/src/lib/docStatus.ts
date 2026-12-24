import type { PurchaseRegisterRow, PurchaseSettlement } from '@dsb-pro/adapters';
import type { DocStatus } from '../components/Kit';

/** What a bill's card says: old DSB's word, how much of it is paid (0-100, part-paid only) and what is still due. */
export type DocMark = { status?: DocStatus; paid?: number; duePaise?: string };

/** Whole per cent paid, for the bar only. Never 0 or 100: a part-paid bill must not look untouched or finished. */
export function paidShare(totalPaise: string, duePaise: string): number {
  const total = BigInt(totalPaise);
  if (total <= 0n) return 98;
  const share = Number(((total - BigInt(duePaise)) * 100n) / total);
  return Math.min(98, Math.max(2, share));
}

/** Always from the ledger (payments and returns), never from how the bill was entered; not known = no word. */
export function billMark(
  billStatus: string,
  totalPaise: string,
  s: PurchaseSettlement | undefined,
): DocMark {
  if (billStatus === 'VOID') return { status: 'void' };
  if (s?.status === 'settled') return { status: 'paid' };
  if (s?.status === 'unpaid') return { status: 'credit' };
  if (s?.status === 'partial' && s.outstandingPaise !== null)
    return {
      status: 'partial',
      paid: paidShare(totalPaise, s.outstandingPaise),
      duePaise: s.outstandingPaise,
    };
  return {};
}

/** The same for a sale, from what is still due on it ('0' = nothing); not known = no word. */
export function saleMark(
  saleStatus: string,
  totalPaise: number,
  duePaise: string | undefined,
): DocMark {
  if (saleStatus === 'VOID') return { status: 'void' };
  if (saleStatus !== 'FINALIZED' || duePaise === undefined) return {};
  const due = BigInt(duePaise);
  if (due <= 0n) return { status: 'paid' };
  if (due >= BigInt(totalPaise)) return { status: 'credit' };
  return { status: 'partial', paid: paidShare(String(totalPaise), duePaise), duePaise };
}

/** Purchases added up by supplier, biggest first. */
export function topParties(rows: PurchaseRegisterRow[], count: number): [string, number][] {
  const sum = new Map<string, number>();
  for (const r of rows)
    if (r.status !== 'VOID' && r.party_name)
      sum.set(r.party_name, (sum.get(r.party_name) ?? 0) + Number(r.total_paise));
  return [...sum].sort((a, b) => b[1] - a[1]).slice(0, count);
}
