/** Goods counted in packs and priced by weight: "20- 0 pkt" at "55.80/Kg" for 55,800.00 is 20 packs of 50 kg. */
export type Pack = {
  count: number;
  /** What is there beside the packs, in the unit of the rate: "2-10 pkt" is two packs and 10 kg. */
  loose: number;
  /** "pkt" */
  unit: string;
  /** What one pack holds, and in which unit. */
  holds: number;
  of: string;
  /** All of it together, in that unit: goods that were weighed are not a round number of packs. */
  all: number;
};

/** The most one pack holds. More than that is a count or a rate that was misread. */
const MOST: Record<string, number> = { kg: 100, l: 100, g: 100_000, ml: 100_000 };
/** The unit of a rate, "K9" and "Kq" too. Null when it is not one of weight or measure. */
export function weightUnit(t: string): string | null {
  const u = t.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (/^k[gq9]s?$|^kilos?$/.test(u)) return 'kg';
  if (/^(?:gms?|g)$/.test(u)) return 'g';
  if (/^(?:ltrs?|l)$/.test(u)) return 'l';
  return u === 'ml' ? 'ml' : null;
}
/** "10-0", "10-", "10": the packs and what is loose. */
export function countIn(text: string): { count: number; loose: number } | null {
  const m = /^\W{0,2}(\d{1,4})\s?(?:[-–]\s?(\d{1,3})?)?\W?$/.exec(text.trim());
  return m && Number(m[1]) > 0 ? { count: Number(m[1]), loose: Number(m[2] ?? 0) } : null;
}
/** What each pack holds, from the amount and the rate; null when no pack can hold that. Money in paise. */
export function packFrom(
  at: { count: number; loose: number; unit: string },
  of: string,
  rate: number,
  amount: number,
): Pack | null {
  const all = amount / rate;
  const exact = (all - at.loose) / at.count;
  // The rate is rounded to the paisa, so 50 kg may come out as 49.996. Not more than that: 1,999 kg are not 2,000.
  const near = nearly(all);
  const made = [Math.round(exact), Math.round(exact * 2) / 2].find(
    (h) => h > 0 && Math.abs((h * at.count + at.loose) * rate - amount) <= near,
  );
  const holds = made ?? Math.round(exact * 1000) / 1000;
  return holds >= 0.01 && holds <= (MOST[of] ?? 0)
    ? {
        ...at,
        holds,
        of,
        all: made ? made * at.count + at.loose : Math.round(all * 1000) / 1000,
      }
    : null;
}
/** By how many paise an amount can differ from quantity × rate: the rate is rounded to the paisa, the amount to a rupee. */
export const nearly = (qty: number) => Math.max(100, qty * 0.5);
/** 50, 12.5 or 0.25 kg: a pack is made so. 28.834, 49.5 or 88 come from a figure that was misread, or from goods that were
 * weighed. */
export const madeSo = (holds: number, of = 'kg') => {
  if (holds > (of === 'g' || of === 'ml' ? 60_000 : 60)) return false;
  const steps = holds * (holds < 1 ? 20 : holds < 20 ? 2 : 1);
  return Math.abs(steps - Math.round(steps)) < 1e-6;
};
/** Whether a pack of this size is the big unit an item is kept in. "25 pkt" of 1 kg are not 25 bags of an item kept in
 * bags of 25 kg. `own`: what that unit holds now. */
export const likeItsPack = (sameName: boolean, own: number | null | undefined, holds: number) =>
  sameName || !own || (holds >= own / 2 && holds <= own * 2);
