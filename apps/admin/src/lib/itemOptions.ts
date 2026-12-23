import { itemMatcher } from '@dsb-pro/core';

// Pickers used to render one <option> per item: 10,001 options at 10k items cost seconds on a phone. A picker
// shows at most this many matches; people narrow with the search box. The chosen item is always kept so a
// selection can never silently disappear from the list.
export const ITEM_OPTION_LIMIT = 50;

export function boundedItemOptions<T extends { id: string; name: string; sku?: string | null }>(
  items: readonly T[],
  search: string,
  selectedId: string,
  limit = ITEM_OPTION_LIMIT,
): { options: T[]; total: number; matches: number; truncated: boolean } {
  // Words in any order, best matches first (the same rule as the Items search and the POS).
  const rank = itemMatcher(search);
  const found: [T[], T[], T[]] = [[], [], []];
  if (rank)
    for (const i of items) {
      const r = rank(i);
      if (r >= 0) found[r as 0 | 1 | 2].push(i);
    }
  const matched = rank ? found.flat() : items;
  const options = matched.slice(0, limit);
  if (selectedId && !options.some((i) => i.id === selectedId)) {
    const chosen = items.find((i) => i.id === selectedId);
    if (chosen) options.unshift(chosen);
  }
  return {
    options,
    total: items.length,
    matches: matched.length,
    truncated: matched.length > limit,
  };
}
