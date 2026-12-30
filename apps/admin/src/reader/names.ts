/** What the shop already knows. It is all the reader learns from: what was posted before. */
export type KnownItem = {
  id: string;
  name: string;
  /** `holds`: how many of the next unit are in it. */
  units: { level: 1 | 2 | 3; name: string; holds?: number }[];
  /** Other names it is called by. */
  also?: string[];
};
export type Bought = {
  itemId: string;
  partyId: string | null;
  level: 1 | 2 | 3;
  /** Paise for one of that unit, the last time. */
  paise: number;
};
export type Written = {
  partyId: string | null;
  text: string;
  itemId: string;
  level: 1 | 2 | 3;
  /** Not all that was written: a unit or a count was taken off its end. */
  cut?: number;
};
export type Known = { items: KnownItem[]; bought: Bought[]; written: Written[] };

/** Letters and figures that look alike in handwriting or to the reader; one for the other is half a mistake. */
const ALIKE = [
  '0oqdca',
  '1il|7tjf',
  '2z',
  '5s',
  '6bg',
  '8b3',
  '9gqy4',
  'nmhru',
  'vuyw',
  'ce',
  'kx',
  'rn',
  'pf',
  'ao',
  'ei',
];
/** What it costs to take one letter for another, by their codes: this runs millions of times for one bill. */
const SWAP = new Float64Array(128 * 128).fill(1);
for (let c = 0; c < 128; c++) SWAP[c * 128 + c] = 0;
for (const g of ALIKE)
  for (const a of g)
    for (const b of g) if (a !== b) SWAP[a.charCodeAt(0) * 128 + b.charCodeAt(0)] = 0.45;

export const plain = (t: string) =>
  t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

let row = new Float64Array(64);
/** How alike two words are, 0 to 1. */
export function alike(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const n = b.length;
  if (row.length <= n) row = new Float64Array(n + 64);
  for (let j = 0; j <= n; j++) row[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const x = a.charCodeAt(i - 1);
    let corner = row[0]!;
    row[0] = i;
    for (let j = 1; j <= n; j++) {
      const y = b.charCodeAt(j - 1);
      const swap = x < 128 && y < 128 ? SWAP[x * 128 + y]! : x === y ? 0 : 1;
      const above = row[j]!;
      let least = corner + swap;
      if (above + 1 < least) least = above + 1;
      if (row[j - 1]! + 1 < least) least = row[j - 1]! + 1;
      row[j] = least;
      corner = above;
    }
  }
  return Math.max(0, 1 - row[n]! / Math.max(a.length, n));
}

const SIZE = /(\d+(?:\.\d+)?)\s*(kgs?|kilos?|gms?|gm|g|ml|ltrs?|l)\b/i;
const PARTS: Record<string, number> = { '1/2': 0.5, '½': 0.5, '1/4': 0.25, '¼': 0.25, '3/4': 0.75, '¾': 0.75 }; // prettier-ignore
/** "1/2 kg", "1 1/2 kg" and "1½ kg" as 0.5, 1.5 and 1.5: only before a unit, "Pin 1/2 - 24" is a name. */
export const inTenths = (t: string) =>
  t.replace(
    /(?<![\d./])(?:(\d{1,2})[\s.]?)??(1\/2|1\/4|3\/4|[½¼¾])(?=\s?(?:kgs?|kilos?|gm|g|ltrs?|l|dz|doz|dozens?|dn|dzn|pett?i|ctns?|cartons?|cases?|box|bags?|bori)\b)/gi,
    (_all, whole: string | undefined, part: string) => `${Number(whole ?? 0) + PARTS[part]!}`,
  );
/** "Oil 1/2 ltr 12" as "Oil 12". */
export const withoutSize = (t: string) => inTenths(t).replace(SIZE, ' ');
/** By weight or by volume: 200 g of a thing is never its 200 ml. */
export const measureIn = (text: string) => {
  const m = SIZE.exec(text);
  return m && (/^[kg]/i.test(m[2]!) ? 'g' : 'l');
};
/** The size written in a name, in grams or millilitres. */
export function sizeIn(text: string): number | null {
  const m = SIZE.exec(inTenths(text).replace(/(\d)\s+(?=(?:kg|kilos?|gm?s?|ml|ltr|l)\b)/gi, '$1'));
  if (!m) return null;
  return Number(m[1]) * (/^(k|l)/i.test(m[2]!) ? 1000 : 1);
}
const rest = (t: string) =>
  plain(t.replace(new RegExp(SIZE, 'gi'), ' ').replace(/\b(rs|mrp)\b\.?/gi, ' '));

/** The words and size of a name. The same item names are asked for on every line of a bill, so they are kept. */
type Parts = {
  words: string[];
  joined: string;
  size: number | null;
  /** The letters alone, and the figures: "Badi 10" and "Badi" have the same letters. */
  letters: string;
  figures: string;
};
let kept = new Map<string, Parts>();
function partsOf(name: string): Parts {
  let p = kept.get(name);
  if (!p) {
    if (kept.size > 50_000) kept = new Map();
    const words = rest(inTenths(name)).split(' ').filter(Boolean);
    const joined = words.join('');
    const size = sizeIn(name);
    const letters = joined.replace(/\d+/g, '');
    const figures = [size ?? '', ...(joined.match(/\d+/g) ?? [])].join(' ');
    kept.set(name, (p = { words, joined, size, letters, figures }));
  }
  return p;
}
/** Two words compared before: a shop has far fewer words than items. */
let compared = new Map<string, number>();
function near(a: string, b: string): number {
  const key = `${a} ${b}`;
  let s = compared.get(key);
  if (s === undefined) {
    if (compared.size > 200_000) compared = new Map();
    compared.set(key, (s = alike(a, b)));
  }
  return s;
}

/** How well a written name fits an item's name, 0 to 1. Short forms of a word count nearly as much as the word. */
export function nameFit(written: string, name: string): number {
  const { words: w, joined, size: a } = partsOf(written);
  const { words: n, joined: other, size: b } = partsOf(name);
  if (!w.length || !n.length) return 0;
  const whole = alike(joined, other);
  let sum = 0;
  let long = 0;
  const used = new Set<number>();
  for (const x of w) {
    let best = 0;
    let at = -1;
    n.forEach((y, i) => {
      if (used.has(i)) return;
      let s = near(x, y);
      // A figure is that figure or another one, never nearly.
      if (/^\d+$/.test(x) && /^\d+$/.test(y)) s = x === y ? 1 : 0;
      else if (x.length >= 3 && y.length > x.length)
        s = Math.max(s, 0.92 * near(x, y.slice(0, x.length)));
      if (s > best) {
        best = s;
        at = i;
      }
    });
    if (best > 0.5) used.add(at);
    const weight = /^\d+$/.test(x) ? 1 : x.length;
    sum += best * weight;
    long += weight;
  }
  const missing = n.filter((y, i) => !used.has(i) && !/^\d+$/.test(y)).length / n.length;
  const clash = a !== null && b !== null && Math.abs(a - b) > 0.02 * b ? 0.35 : 0;
  return Math.max(0, Math.max(whole, sum / long - 0.12 * missing) - clash);
}

const FIGURE = /^\d+$/;
/** Words of the one name that nothing in the other stands for. A short form stands for the word. */
function left(a: string[], b: string[], least: number): string[] {
  return a.filter(
    (x) =>
      !b.some((y) => {
        if (FIGURE.test(x) || FIGURE.test(y)) return x === y;
        const n = Math.min(x.length, y.length);
        return near(x, y) >= least || (n >= 3 && near(x.slice(0, n), y.slice(0, n)) >= 0.9);
      }),
  );
}
/** Word for word the same name, as far as it could be read, and the same size: "Atta" may be another one than "Atta 5kg". */
function sameName(a: string, b: string): boolean {
  const [x, y] = [partsOf(a), partsOf(b)];
  if ((x.size === null) !== (y.size === null)) return false;
  if (x.joined === y.joined) return x.size === y.size;
  if (x.size !== null && y.size !== null && Math.abs(x.size - y.size) > 0.02 * y.size) return false;
  // "pila" is no "nila".
  return !left(x.words, y.words, 0.8).length && !left(y.words, x.words, 0.8).length;
}
/** The same for two names that are letter for letter the same, with the same size or none. Nothing without letters. */
export function keyOf(name: string): string | null {
  const { joined, size } = partsOf(name);
  return joined.length < 2 ? null : `${joined} ${size}`;
}
/** "Good Day Cashew" and "Good Day Butter": each has a word that the other one lacks. */
function otherKind(a: string, b: string): boolean {
  const [x, y] = [partsOf(a), partsOf(b)];
  const long = (w: string) => w.length >= 3 && !FIGURE.test(w);
  return left(x.words, y.words, 0.5).some(long) && left(y.words, x.words, 0.5).some(long);
}

export type Match = {
  itemId: string;
  level: 1 | 2 | 3 | null;
  /** 0 to 1; the reader puts the item on the line by itself only when it is `sure`. */
  score: number;
  sure: boolean;
  /** Sure, and nothing about it is new: the same name or writing, at the same cost. */
  certain: boolean;
  /** What one unit cost the last time, in paise. */
  last: number | null;
  /** How well the price fits: 0.2 about the same, below 0 quite another, 0 not known. */
  cost: number;
};

const off = (a: number, b: number) => Math.abs(a / b - 1);

/** How many of unit `to` are in one of unit `from`: 12, or 1/12 the other way. */
export function unitsIn(item: KnownItem, from: 1 | 2 | 3, to: 1 | 2 | 3): number | null {
  let n = 1;
  for (let l = Math.min(from, to); l < Math.max(from, to); l++) {
    const holds = item.units.find((u) => u.level === l)?.holds;
    if (!holds) return null;
    n *= holds;
  }
  return from < to ? n : 1 / n;
}

/**
 * The item a written name means. `rate` is what one unit cost on the bill, in paise, when it could be read; `amount`
 * and `counts` (figures seen on the line) are used when it could not. A wrong item is worse than a question: it must
 * be the clear best, and what it cost before has to agree.
 */
export function whichItem(
  k: Known,
  written: string,
  partyId: string | null,
  at: {
    rate: number | null;
    /** What one costs on the bill in another of the item's units: a kg, where the bill counts packs. */
    rateIn?: (item: KnownItem, level: 1 | 2 | 3) => number | null;
    amount: number | null;
    counts: number[];
    /** Counts that are only a part of the figure on the line: less likely than all of it. */
    parts?: number[];
    sure: number;
    /** Which of the item's units the bill names. */
    unit?: (item: KnownItem) => 1 | 2 | 3 | null;
  },
): Match | null {
  const text = plain(written);
  if (!text) return null;
  const price = new Map<string, Bought[]>();
  for (const b of k.bought) {
    const list = price.get(b.itemId) ?? [];
    list.push(b);
    price.set(b.itemId, list);
  }
  const learned = new Map<string, { fit: number; level: 1 | 2 | 3; text: string; cut: number }>();
  for (const w of k.written) {
    if (partyId ? w.partyId !== partyId : w.partyId !== null && at.sure < 0.9) continue;
    const other = plain(w.text);
    const a = sizeIn(written);
    const b = sizeIn(w.text);
    if (a !== null && b !== null && Math.abs(a - b) > 0.02 * b) continue;
    const fit = alike(text.replaceAll(' ', ''), other.replaceAll(' ', ''));
    if (fit > (learned.get(w.itemId)?.fit ?? 0.6))
      learned.set(w.itemId, { fit, level: w.level, text: w.text, cut: w.cut ?? 0 });
  }
  const list = k.items.map((item) => {
    const known = learned.get(item.id);
    const name = Math.max(
      nameFit(written, item.name),
      ...(item.also ?? []).map((n) => nameFit(written, n)),
    );
    const paid = (price.get(item.id) ?? []).sort(
      (a, b) => Number(b.partyId === partyId) - Number(a.partyId === partyId),
    );
    // Bought by the dozen, billed "36 pcs": what a piece costs follows. Without a unit on the bill only a price that is
    // about the same says that it is the piece.
    const says = at.unit?.(item) ?? null;
    const [own] = paid;
    const made = own
      ? item.units.flatMap((u): Bought[] => {
          if (paid.some((p) => p.level === u.level) || (says && says !== u.level)) return [];
          const per = unitsIn(item, own.level, u.level);
          return per ? [{ ...own, level: u.level, paise: Math.round(own.paise / per) }] : [];
        })
      : [];
    let cost = 0;
    let level: 1 | 2 | 3 | null = null;
    let last: number | null = null;
    for (const p of [...paid, ...made]) {
      const rate = at.rateIn?.(item, p.level) ?? at.rate;
      const d =
        rate !== null
          ? off(rate, p.paise)
          : at.amount !== null && at.counts.length + (at.parts?.length ?? 0)
            ? Math.min(
                ...at.counts.map((q) => off(at.amount! / q, p.paise)),
                ...(at.parts ?? []).map((q) => {
                  // Only a price that is about the same makes the less likely count the right one.
                  const d = 0.031 + off(at.amount! / q, p.paise);
                  return d <= 0.12 ? d : 1;
                }),
              )
            : null;
      if (d === null) {
        last ??= p.paise;
        level ??= p.level;
        continue;
      }
      // "12 pkt" costs what "1 ctn" does: the unit on the paper says which of the two it is.
      // A price that was only worked out does not make a doubtful name sure.
      const most = made.includes(p) ? 0.11 : 0.2;
      if (made.includes(p) && !says && d > 0.12) continue;
      const c =
        (d <= 0.03 ? most : d <= 0.12 ? Math.min(most, 0.12) : d <= 0.3 ? 0 : -0.25) -
        (says !== null && says !== p.level && d <= 0.12 ? 0.1 : 0);
      if (last === null || c > cost) {
        cost = c;
        level = c >= 0 ? p.level : null;
        last = p.paise;
      }
    }
    const usual = partyId !== null && paid.some((p) => p.partyId === partyId) ? 0.05 : 0;
    const fit = Math.max(name, known ? known.fit * 0.98 : 0);
    return {
      itemId: item.id,
      // The unit it had in this writing, unless the price says otherwise.
      level: level ?? (cost < 0 ? null : known?.level) ?? null,
      last,
      fit,
      cost,
      learned: known?.fit ?? 0,
      score: fit + cost + usual,
    };
  });
  list.sort((a, b) => b.score - a.score);
  const byId = new Map(k.items.map((i) => [i.id, i]));
  // Every name an item goes by.
  const namesOf = (id: string) => {
    const item = byId.get(id)!;
    return [item.name, ...(item.also ?? []), learned.get(id)?.text ?? ''].filter(Boolean);
  };
  // "Badi bowl", read clearly, is the one item of that very name, whatever it costs today: not the "Badi bowl lid".
  const key = at.sure >= 0.85 ? keyOf(written) : null;
  const same = key
    ? list.filter((o) => {
        const item = byId.get(o.itemId)!;
        return [item.name, ...(item.also ?? [])].some((n) => keyOf(n) === key);
      })
    : [];
  // What this writing meant the last times comes before an item that is only called so.
  const taught = key ? list.filter((o) => keyOf(learned.get(o.itemId)?.text ?? '') === key) : [];
  // "Soap Rs 10" and "Soap 10/-", "Dahi 500g" and "Dahi 500ml": the one that is written letter for letter.
  const tight = (n: string) => plain(inTenths(n)).replaceAll(' ', '');
  const is = (n: string) => tight(n) === tight(written);
  const letters = same.filter((o) => [byId.get(o.itemId)!].some((i) => [i.name, ...(i.also ?? [])].some(is))); // prettier-ignore
  const all = taught.filter((o) => is(learned.get(o.itemId)!.text));
  const cut = (o: { itemId: string }) => learned.get(o.itemId)!.cut;
  const told = all.filter((o) => cut(o) === Math.min(...all.map(cut)));
  const called = told.length
    ? told
    : letters.length === 1
      ? letters
      : taught.length
        ? taught
        : same;
  // Taught as "Dal 10/-", but at quite another price, and there is a "Dal 10" that costs just this.
  const right = [...new Set([...taught, ...same])].filter((o) => o.cost >= 0.2);
  const meant = right.length === 1 && called.every((o) => o.cost < 0) ? right : called;
  const priced = meant.filter((o) => o.cost >= 0.1);
  const exact = meant.length === 1 ? meant[0]! : priced.length === 1 ? priced[0]! : null;
  // At quite another price than ever: writing alone does not make it that item, nor its name where the figure of a
  // longer one may stand behind it and that one costs just this: "Badi" and "Badi 10", for "Badi 10 x 8.50".
  const own = exact && partsOf(byId.get(exact.itemId)!.name).joined;
  const unlike =
    !!exact &&
    exact.cost < 0 &&
    (!same.includes(exact) ||
      list.some((o) => {
        if (o === exact || o.cost < 0.2) return false;
        const { joined, size } = partsOf(byId.get(o.itemId)!.name);
        return joined === own ? size !== null : /^\d+$/.test(joined.slice(own!.length)) && joined.startsWith(own!); // prettier-ignore
      }));
  const first = (unlike ? null : exact) ?? list[0];
  if (!first || first.fit < 0.45) return null;
  const second = list.find((o) => o !== first)?.score ?? 0;
  const clear = first.score - second >= 0.08;
  /** Another item is called the same but for its figures, and those are the ones on the paper. */
  function twin(text: string, id: string): boolean {
    const on = partsOf(text);
    const called = (i: KnownItem) => [i.name, ...(i.also ?? [])].map(partsOf);
    const own = called(byId.get(id)!);
    if (own.some((p) => p.figures === on.figures)) return false;
    return k.items.some(
      (o) =>
        o.id !== id &&
        called(o).some((p) => p.figures === on.figures && own.some((q) => q.letters === p.letters)),
    );
  }
  // Clearly read and another kind of the same thing: that is asked.
  const names = namesOf(first.itemId);
  const other = at.sure >= 0.9 && names.every((n) => otherKind(written, n));
  const nearer =
    list.some((o) => o.fit > first.fit + (o.fit >= 0.93 ? 0.02 : o.fit >= 0.85 ? 0.1 : 1)) ||
    // "Badi mix" at the price of "Badi mix 500g", and there is a "Badi mix" too.
    (!exact && first.learned < 0.86 && twin(written, first.itemId));
  const sure =
    (!!exact && !unlike) ||
    (clear &&
      // Two that both have a claim to the name.
      !unlike &&
      new Set([...taught, ...same]).size < 2 &&
      !other &&
      !nearer &&
      first.cost >= 0 &&
      // Read clearly and the same name, or the same writing as before, or nearly so and it cost the same.
      ((first.fit >= 0.93 && at.sure >= 0.85) ||
        first.learned >= 0.86 ||
        (first.fit >= 0.72 && first.cost >= 0.12)));
  const { itemId, level, last } = first;
  const certain =
    sure &&
    // Two items of the very same name, "Badi 10" and "Badi 10/-": the price alone chose between them.
    k.items.filter((i) => keyOf(i.name) === keyOf(byId.get(itemId)!.name)).length < 2 &&
    // What was taught once may have been a wrong pick, and another one is called just so.
    same.every((o) => o === first) &&
    first.cost >= 0.2 &&
    (first.learned >= 0.86 || first.fit >= 0.93) &&
    names.some((n) => sameName(written, n));
  const score = Math.min(1, Math.max(0, first.score));
  return { itemId, level, last, score, sure, certain, cost: first.cost };
}
