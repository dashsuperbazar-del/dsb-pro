// "Do I already have this?" for a new item: the same words in any order, one word more or less, with the
// same pack size (or a size missing on one side). A second copy of an item splits its stock and prices
// without any error, so a look-alike is always shown and never saved in bulk.
const SIZE = /(\d+(?:\.\d+)?)\s*(kgs?|gms?|grams?|g|ltrs?|litres?|liters?|l|ml)(?![\p{L}\p{M}])/giu;

function parts(name: string): { words: Set<string>; sizes: Set<string> } {
  const sizes = new Set<string>();
  const rest = name
    .normalize('NFC')
    .toLowerCase()
    .replace(SIZE, (_all, n: string, unit: string) => {
      const small = unit.startsWith('g') || unit === 'ml';
      const mass = unit.startsWith('g') || unit.startsWith('k');
      sizes.add(`${Number(((small ? 1 : 1000) * Number(n)).toFixed(3))}${mass ? 'g' : 'ml'}`);
      return ' ';
    });
  return { words: new Set(rest.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []), sizes };
}

// Parsed once per item: this runs on every keystroke of a bill against the whole item list.
const cache = new WeakMap<object, { name: string; parts: ReturnType<typeof parts> }>();
function partsOf(item: { name: string }) {
  const hit = cache.get(item);
  if (hit?.name === item.name) return hit.parts;
  const made = parts(item.name);
  cache.set(item, { name: item.name, parts: made });
  return made;
}

export function similarItems<T extends { name: string }>(items: T[], name: string, limit = 3): T[] {
  const mine = parts(name);
  if (!mine.words.size) return [];
  const hits: { item: T; score: number }[] = [];
  for (const item of items) {
    const other = partsOf(item);
    if (mine.sizes.size && other.sizes.size && ![...mine.sizes].some((s) => other.sizes.has(s)))
      continue;
    const both = [...mine.words].filter((w) => other.words.has(w)).length;
    const score = both / (mine.words.size + other.words.size - both);
    if (score >= 0.6) hits.push({ item, score });
  }
  return hits
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((h) => h.item);
}
