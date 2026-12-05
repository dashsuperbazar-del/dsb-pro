// U2 (owner, 5 Dec 2026): new item names are saved in Title Case ("aashirwad aata" → "Aashirwad Aata"),
// whether typed or spoken. Only all-lowercase words change; ALL-CAPS (DSB, MRP) and mixed case (iPhone) stay,
// unit words stay lowercase ("5 kg"), and words starting with a digit are untouched ("5kg").
const UNIT_WORDS = new Set([
  'g',
  'gm',
  'gms',
  'kg',
  'kgs',
  'ml',
  'l',
  'ltr',
  'pc',
  'pcs',
  'dz',
  'x',
]);
export function titleCaseName(name: string): string {
  return name
    .trim()
    .replace(/\s+/g, ' ')
    .split(' ')
    .map((w) => {
      if (!/^[a-z]/.test(w) || w !== w.toLowerCase() || UNIT_WORDS.has(w)) return w;
      return w[0]!.toUpperCase() + w.slice(1);
    })
    .join(' ');
}
