/** Letters and digits only, lower case: "M. B lal Hindustan" and "M.b lal Hindustan" compare equal. Marks
 * stay: Hindi and Odia vowel signs are marks, and without them two different names look the same. */
export function normalizePartyName(name: string): string {
  return name
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}

/** The ONE party with exactly this name (case, spaces and dots ignored); null when none or several match. */
export function partyNamed<T extends { name: string }>(
  name: string,
  parties: readonly T[],
): T | null {
  const n = normalizePartyName(name);
  const hits = n ? parties.filter((p) => normalizePartyName(p.name) === n) : [];
  return hits.length === 1 ? hits[0]! : null;
}

/**
 * What to offer for a name read from a bill: the exact party, else one that is a single letter off (as a
 * question). Two parties with that very name: neither is offered, and a third is never made.
 */
export function partyOffer<T extends { name: string }>(
  name: string,
  parties: readonly T[],
): { party: T | null; exact: boolean; canAdd: boolean } {
  const n = normalizePartyName(name);
  if (!n) return { party: null, exact: false, canAdd: false };
  const same = parties.filter((p) => normalizePartyName(p.name) === n);
  if (same.length)
    return { party: same.length === 1 ? same[0]! : null, exact: same.length === 1, canAdd: false };
  const near = n.length < 5 ? [] : parties.filter((p) => isOneEdit(normalizePartyName(p.name), n));
  return { party: near.length === 1 ? near[0]! : null, exact: false, canAdd: true };
}
const isOneEdit = (a: string, b: string) =>
  Math.abs(a.length - b.length) <= 1 && editDistance(a, b) === 1;

/** An existing party whose name is the same or a near-typo of `name` (a warning only, never a block). */
export function findSimilarParty<T extends { name: string }>(
  name: string,
  parties: readonly T[],
): T | null {
  const n = normalizePartyName(name);
  if (!n) return null;
  const limit = n.length >= 8 ? 2 : n.length >= 5 ? 1 : 0;
  for (const p of parties) {
    const m = normalizePartyName(p.name);
    if (
      m === n ||
      (limit > 0 && Math.abs(m.length - n.length) <= limit && editDistance(m, n) <= limit)
    )
      return p;
  }
  return null;
}

/** Ask before creating a party that looks like an existing one. True = go ahead. */
export function confirmNewPartyName(name: string, parties: readonly { name: string }[]): boolean {
  const twin = findSimilarParty(name, parties);
  if (!twin) return true;
  return window.confirm(
    `"${name.trim()}" looks like the existing party "${twin.name}". A second party splits the balance. Create it anyway?`,
  );
}

/** Age in days of the oldest and the newest bill still owed to a supplier, from the supplier aging report details. */
export function unpaidDays(
  details: readonly { ageDays: number; clampedDuePaise: string }[],
): { oldest: number; newest: number } | null {
  const days = details.filter((d) => BigInt(d.clampedDuePaise) > 0n).map((d) => d.ageDays);
  return days.length ? { oldest: Math.max(...days), newest: Math.min(...days) } : null;
}
