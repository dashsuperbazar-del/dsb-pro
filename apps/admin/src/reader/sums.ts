import type { Figure } from './figures';

/** ₹1: bills round the total off. */
export const NEAR = 100;
/** The readings that were chosen, and how unlikely they were together. */
export type Settled = { picks: Figure[]; total: Figure; cost: number };

/**
 * Chooses one reading for every line so that they add up to the total. At most two lines may differ from their
 * likeliest reading: with more, almost any total can be reached. Two different ways that are about equally likely
 * settle nothing.
 */
export function settle(lines: Figure[][], totals: Figure[]): Settled | null {
  if (!lines.length || lines.some((l) => !l.length)) return null;
  const best = lines.map((l) => l[0]!);
  const base = best.reduce((n, f) => n + f.paise, 0);
  const swaps = lines.flatMap((l, line) =>
    l.slice(1).map((f) => ({ line, f, by: f.paise - l[0]!.paise, cost: f.cost - l[0]!.cost })),
  );
  const found: Settled[] = [];
  const add = (total: Figure, used: typeof swaps) => {
    const cost = total.cost + used.reduce((n, s) => n + s.cost + 0.5, 0);
    if (cost > 7) return;
    const picks = [...best];
    for (const s of used) picks[s.line] = s.f;
    found.push({ picks, total, cost });
  };
  for (const total of totals) {
    const gap = total.paise - base;
    if (Math.abs(gap) <= NEAR) add(total, []);
    for (let i = 0; i < swaps.length; i++) {
      const a = swaps[i]!;
      if (Math.abs(gap - a.by) <= NEAR) add(total, [a]);
      for (let j = i + 1; j < swaps.length; j++) {
        const b = swaps[j]!;
        if (b.line !== a.line && Math.abs(gap - a.by - b.by) <= NEAR) add(total, [a, b]);
      }
    }
  }
  found.sort((a, b) => a.cost - b.cost);
  const first = found[0];
  if (!first) return null;
  // Readings a few paise apart come to the same bill.
  const other = found.find((f) =>
    f.picks.some((p, i) => Math.abs(p.paise - first.picks[i]!.paise) > NEAR),
  );
  if (other && other.cost - first.cost < 1) return null;
  return { picks: first.picks, total: first.total, cost: first.cost };
}
