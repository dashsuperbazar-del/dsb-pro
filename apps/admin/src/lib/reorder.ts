// K10: reorder suggestion from sales velocity. Quantities are base (smallest) units. Pure; posts nothing.
export type ReorderInput = {
  itemId: string;
  name: string;
  unit: string;
  netSold: number;
  onHand: number;
};
export type ReorderLine = ReorderInput & { perDay: number; suggest: number };

/** need = ceil(perDay × (lead + safety days)) − on hand; only items that sold and need more. */
export function reorderSuggestions(
  rows: ReorderInput[],
  days: number,
  leadDays: number,
  safetyDays: number,
): ReorderLine[] {
  if (days <= 0) return [];
  return rows
    .map((r) => {
      const perDay = Math.max(0, r.netSold) / days;
      const target = Math.ceil(perDay * (Math.max(0, leadDays) + Math.max(0, safetyDays)));
      return { ...r, perDay, suggest: Math.max(0, target - Math.max(0, r.onHand)) };
    })
    .filter((r) => r.suggest > 0)
    .sort((a, b) => b.perDay - a.perDay || a.name.localeCompare(b.name));
}

export function poText(
  shopName: string,
  lines: { name: string; qty: number; unit: string }[],
): string {
  return [
    `Order from ${shopName}:`,
    ...lines.map((l, i) => `${i + 1}. ${l.name} — ${l.qty} ${l.unit}`),
  ].join('\n');
}
