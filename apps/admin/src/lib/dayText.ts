/** A stored day (2026-12-20) as people read it: 20 Dec 2026. */
export function dayText(d: string): string {
  const [y, m, day] = d.split('-').map(Number);
  if (!y || !m || !day) return d;
  return new Date(y, m - 1, day).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
/** The day `n` days before a stored day. */
export function daysBefore(d: string, n: number): string {
  const [y, m, day] = d.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, day! - n)).toISOString().slice(0, 10);
}
