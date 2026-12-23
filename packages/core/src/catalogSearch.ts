export type CatalogSearchItem = { id: string; name: string; sku?: string | null };

const fold = (s: string) => s.toLocaleLowerCase('en-IN').replace(/['’]/g, '');

/** "3 kg" → "3kg": with its unit a number is complete, so 3 kg never finds 30 kg. */
const joinSizes = (s: string) =>
  s.replace(/(\d) +(?=(?:kgs?|kilo|g|gms?|grams?|ml|l|lt|ltrs?|lit(?:re|er)s?)(?![a-z]))/g, '$1');

/** Does the text hold this word? A number never matches the end of a bigger one: "5kg" is not in "25kg" or
 * "1.5kg", but "7" is in "70gm" (still being typed). */
function holds(text: string, word: string): boolean {
  if (!/^\d/.test(word)) return text.includes(word);
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + 1))
    if (i === 0 || !/[\d.]/.test(text[i - 1]!)) return true;
  return false;
}

/**
 * The one item search rule (Items, New Bill, POS): every typed word must be in the name or SKU, in any order,
 * so "atta fortune 5kg" and "amul but 100gm" find their item. A size typed apart from its unit matches it
 * written together and the other way round ("70 gm" / "70gm"). Lower is better: 0 the name or SKU starts with
 * the text, 1 contains it as typed, 2 has all its words, -1 no match. null: nothing typed.
 */
export function itemMatcher(
  query: string,
): ((item: { name: string; sku?: string | null }) => 0 | 1 | 2 | -1) | null {
  const q = fold(query).trim().replace(/\s+/g, ' ');
  if (!q) return null;
  const words = joinSizes(q).split(' ');
  const joined = /\d/.test(q) ? words.join('') : '';
  const sized = words.map((w) => /\d/.test(w));
  return (item) => {
    const name = fold(item.name);
    const sku = item.sku ? fold(item.sku) : '';
    if (name.startsWith(q) || (sku && sku.startsWith(q))) return 0;
    const text = sku ? `${name} ${sku}` : name;
    // The end of a barcode or a bigger number still finds the item, below the ones that hold the number itself.
    if (text.includes(q)) return holds(text, q) ? 1 : 2;
    // No digit typed: a missing word settles it, without building the joined text for every item.
    if (!joined) return words.length > 1 && words.every((w) => text.includes(w)) ? 2 : -1;
    const tight = text.replace(/\s+/g, '');
    if (holds(tight, joined)) return 1;
    const sizes = joinSizes(text);
    return words.every((w, i) => holds(sizes, w) || (sized[i] && holds(tight, w))) ? 2 : -1;
  };
}

/** Best matches first (see itemMatcher), each group in the list's own order, at most `limit`. */
export function searchCatalogItems<T extends CatalogSearchItem>(
  items: readonly T[],
  query: string,
  limit = 50,
): T[] {
  if (limit <= 0) return [];
  const rank = itemMatcher(query);
  if (!rank) return items.slice(0, limit);
  const found: [T[], T[], T[]] = [[], [], []];
  for (const item of items) {
    const r = rank(item);
    if (r >= 0) found[r as 0 | 1 | 2].push(item);
    if (found[0].length >= limit) break;
  }
  return found.flat().slice(0, limit);
}
