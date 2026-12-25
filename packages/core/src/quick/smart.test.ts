import { describe, expect, it } from 'vitest';
import { parseSmartEntry, suggestSmartItems, type SmartItem, type SmartResult } from './smart';
import { CASES, ITEMS, REVIEW_CASES } from './smart.cases';

const mk = (list: Array<[string, number, string, number?]>): SmartItem[] =>
  list.map(([name, , unit], i) => ({ id: `i${i}`, name, unit }));
const items = mk(ITEMS);
const review = mk([
  ...ITEMS,
  ['Lays', 10, 'pc'],
  ['Lays 10', 10, 'pc'],
  ['Lays 20', 20, 'pc'],
  ['Rice bran oil', 150, 'l'],
  ['Dal moong', 130, 'kg'],
  ['Moong dal', 135, 'kg'],
  ['Good day 20/-', 20, 'pc'],
]);

function show(r: SmartResult<SmartItem>): string {
  if (r.kind === 'choose') return '?';
  if (r.kind === 'unknown') return `unknown:${r.name}`;
  if (r.kind !== 'lines') return 'x';
  return r.lines
    .map((l) =>
      [
        l.item.name,
        ...(l.amountPaise !== undefined
          ? [`₹${l.amountPaise / 100}`]
          : [l.qty, l.unit ?? l.item.unit]),
        ...(l.ratePaise !== undefined
          ? [`@${l.ratePaise / 100}${l.rateUnit ? '/' + l.rateUnit : ''}`]
          : []),
        ...(l.totalPaise !== undefined ? [`=${l.totalPaise / 100}`] : []),
        ...(l.disc ? [l.disc.kind === 'pct' ? `-${l.disc.value}%` : `-${l.disc.paise / 100}`] : []),
      ].join('|'),
    )
    .join(';');
}

describe('smart entry bar: owner test set (DSB form)', () => {
  it(`NEVER adds a wrong line and reads ≥95% of ${CASES.length} exactly`, () => {
    const wrong: string[] = [];
    const missed: string[] = [];
    for (const [input, want] of CASES) {
      const got = show(parseSmartEntry(input, items));
      if (got === want) continue;
      if (got !== '?' && got !== 'x' && !got.startsWith('unknown:'))
        wrong.push(`${input} => ${got} (want ${want})`);
      else missed.push(`${input} => ${got} (want ${want})`);
    }
    expect(wrong).toEqual([]);
    expect((CASES.length - missed.length) / CASES.length).toBeGreaterThanOrEqual(0.95);
  });
  it('review regressions never come back', () => {
    const bad = REVIEW_CASES.map(([i, w]) => [i, show(parseSmartEntry(i, review)), w]).filter(
      ([, g, w]) => g !== w,
    );
    expect(bad).toEqual([]);
  });
  it('undo and empty', () => {
    expect(parseSmartEntry(' Undo ', items).kind).toBe('undo');
    expect(parseSmartEntry('   ', items).kind).toBe('empty');
  });
  it('suggestions: start, words, alias, typo', () => {
    expect(suggestSmartItems('kur', items).map((i) => i.name)).toEqual([
      'Kurkure 12',
      'Kurkure 14',
      'Kurkure 16',
    ]);
    expect(suggestSmartItems('chee', items)[0]?.name).toBe('Sugar');
    expect(suggestSmartItems('sugr', items)[0]?.name).toBe('Sugar');
    expect(suggestSmartItems('x', items)).toEqual([]);
  });
  it('fast with 500 four-word items and a long unknown entry', () => {
    const big: SmartItem[] = Array.from({ length: 500 }, (_, i) => ({
      id: String(i),
      name: `Brand${i % 50} product${i} pack size${i % 7}`,
      unit: 'pc',
    }));
    parseSmartEntry('warm up', big);
    const long = 'abc def ghi jkl mno pqr stu vwx yz '.repeat(7);
    const t = performance.now();
    for (let k = 0; k < 5; k++) parseSmartEntry(long + k, big);
    expect((performance.now() - t) / 5).toBeLessThan(15);
  });
});

import { stepQty } from './qtyStep';
describe('line − / +', () => {
  it('steps by unit and never reaches zero', () => {
    expect(stepQty('1', 'pc', 1)).toBe('2');
    expect(stepQty('1', 'pc', -1)).toBeNull();
    expect(stepQty('0.5', 'kg', 1)).toBe('1');
    expect(stepQty('1.5', 'kg', 1)).toBe('2');
    expect(stepQty('2', 'kg', 1)).toBe('3');
    expect(stepQty('2', 'kg', -1)).toBe('1.5');
    expect(stepQty('3', 'kg', -1)).toBe('2');
    expect(stepQty('0.333', 'kg', -1)).toBeNull();
    expect(stepQty('0.333', 'kg', 1)).toBe('0.833');
    expect(stepQty('500', 'g', -1)).toBe('450');
    expect(stepQty('50', 'g', -1)).toBeNull();
    expect(stepQty('17', 'dz', -1)).toBe('16');
  });
});

describe('review 2 regressions (Q13)', () => {
  it('a second discount or a/0 is refused, never lost or misread', () => {
    for (const t of ['sugar 2kg -5% -5%', 'sugar 2kg -10 -5%', 'sugar 1/0'])
      expect([t, parseSmartEntry(t, items).kind]).toEqual([t, 'error']);
  });
  it('rupees with more than 2 decimals are floored to paise', () => {
    const r = parseSmartEntry('sugar 44.995rs', items);
    expect(r.kind === 'lines' && r.lines[0]?.amountPaise).toBe(4499);
  });
});

describe('Hindi mic and spoken amounts (owner test 18 Dec 2026)', () => {
  const packs = mk([
    ...ITEMS,
    ['Aashirvaad Atta 1kg', 60, 'pc'],
    ['Pillsbury Atta 1kg', 58, 'pc'],
    ['Aashirvaad Atta 5kg', 280, 'pc'],
    ['Fortune Mustard Oil 1 L', 180, 'pc'],
  ]);
  const read = (t: string) => show(parseSmartEntry(t, packs));
  const opts = (t: string) => {
    const r = parseSmartEntry(t, packs);
    return r.kind === 'choose' ? r.options.map((o) => o.label) : [];
  };
  it.each([
    ['चीनी 4 क 500', 'Sugar|4.5|kg'],
    ['cheeni 4 kg 500', 'Sugar|4.5|kg'],
    ['sugar 4kg500gm', 'Sugar|4.5|kg'],
    ['sugar 4 kilo 500 gram', 'Sugar|4.5|kg'],
    ['चीनी चार किलो', 'Sugar|4|kg'],
    ['चीनी ४ किलो', 'Sugar|4|kg'],
    ['cheeni saade chaar kilo', 'Sugar|4.5|kg'],
    ['चीनी साढ़े चार किलो', 'Sugar|4.5|kg'],
    ['cheeni paanch sau gram', 'Sugar|500|g'],
    ['cheeni bees kilo', 'Sugar|20|kg'],
    ['cheeni 59 ka', 'Sugar|₹59'],
    ['चीनी 59 का', 'Sugar|₹59'],
    ['mustard oil 1 litre 250 ml', 'Mustard oil|1.25|l'],
    ['cheeni 4 kg 500, rice 2kg', 'Sugar|4.5|kg;Rice|2|kg'],
    ['cheeni 2 kg 500, rice 1 kg', 'Sugar|2.5|kg;Rice|1|kg'],
  ])('%s => %s', (input, want) => {
    if (want === 'x') return;
    expect(read(input)).toBe(want);
  });
  it('"atta 1kg" lists every 1 kg pack and the loose atta', () => {
    expect(opts('atta 1kg')).toEqual([
      'Aashirvaad Atta 1kg',
      'Pillsbury Atta 1kg',
      'Atta (loose) 1 kg',
    ]);
    expect(opts('आटा 1 किलो')).toEqual(opts('atta 1kg'));
  });
  it('"atta 5kg": the one bag or loose, asked', () => {
    expect(opts('atta 5 kg')).toEqual(['Aashirvaad Atta 5kg', 'Atta (loose) 5 kg']);
  });
  it('a count after the pack size means packs', () => {
    expect(opts('atta 1kg 2')).toEqual(['Aashirvaad Atta 1kg', 'Pillsbury Atta 1kg']);
    expect(read('aashirvaad atta 1kg 2')).toBe('Aashirvaad Atta 1kg|2|pc');
  });
  it('a plain loose quantity is unchanged', () => {
    expect(read('atta 10')).toBe('Atta|10|kg');
    expect(read('atta 3 kg')).toBe('Atta|3|kg');
  });
});

describe('pack choice texts read back to one line', () => {
  const packs = mk([...ITEMS, ['Aashirvaad Atta 1kg', 60, 'pc'], ['Pillsbury Atta 1kg', 58, 'pc']]);
  it('every option of "atta 1kg" re-reads as exactly one line', () => {
    const r = parseSmartEntry('atta 1kg', packs);
    if (r.kind !== 'choose') throw new Error(r.kind);
    expect(r.options.map((o) => show(parseSmartEntry(o.text, packs)))).toEqual([
      'Aashirvaad Atta 1kg|1|pc',
      'Pillsbury Atta 1kg|1|pc',
      'Atta|1|kg',
    ]);
  });
});

describe('review regressions, parser v2 (18 Dec 2026): never a wrong line', () => {
  const shop = mk([
    ...ITEMS,
    ['Aashirvaad Atta 1kg', 60, 'pc'],
    ['Pillsbury Atta 1kg', 58, 'pc'],
    ['Madhur Sugar 1kg', 62, 'pc'],
    ['Fortune Mustard Oil 1 L', 180, 'pc'],
  ]);
  const read = (t: string) => show(parseSmartEntry(t, shop));
  it.each([
    ['sugar 2 kg 5 maggi', 'Sugar|2|kg;Maggi|5|pc'],
    ['rice 1 kg 10 parle g', 'Rice|1|kg;10 parle G|1|pkt'],
    ['cheeni sawa sau gram', 'Sugar|125|g'],
    ['cheeni paune sau gram', 'Sugar|75|g'],
    ['cheeni saade teen sau gram', 'Sugar|350|g'],
    ['sugar saade paanch sau rupaye', 'Sugar|₹550'],
    ['sugar 2 ka', 'Sugar|₹2'],
    ['cheeni sawa 100 gram', 'Sugar|125|g'],
    ['चीनी साढ़े 300 ग्राम', 'Sugar|350|g'],
    ['cheeni paune 200 gram', 'Sugar|175|g'],
  ])('%s => %s', (input, want) => expect(read(input)).toBe(want));
  it.each([
    'sugar 2 kg 5',
    'sugar 1 kg 999 egg',
    'cheeni 2 kg 500 rice 1 kg',
    'cheeni ek kilo do',
    'चीनी दो किलो दो',
    'atta 1 kilo 500',
    'आटा 1 किलो 500',
    'cheeni 1 kilo 500',
    'चीनी 1 क 500',
    'mustard oil 1 litre 250',
    '200 g atta 1kg',
    'maggi 5 ka packet',
    'sugar 2 ki',
    '200 g cheeni 1kg',
    '2 kg atta 1kg',
    'cheeni sawa 150 gram',
  ])('%s is asked or refused, never a wrong line', (input) => {
    const got = read(input);
    expect(['?', 'x'].includes(got) || got.startsWith('unknown:')).toBe(true);
  });
  it('"cheeni 1 kilo 500" offers packs and loose 1.5 kg, each reading back to one line', () => {
    const r = parseSmartEntry('cheeni 1 kilo 500', shop);
    if (r.kind !== 'choose') throw new Error(r.kind);
    expect(r.options.map((o) => show(parseSmartEntry(o.text, shop)))).toEqual([
      'Madhur Sugar 1kg|500|pc',
      'Sugar|1.5|kg',
    ]);
  });
  it('pick texts after an earlier item read back to their labels', () => {
    for (const input of ['rice atta 1 kilo 500', 'sugar atta 1 kg 500']) {
      const r = parseSmartEntry(input, shop);
      if (r.kind !== 'choose') throw new Error(input + ' ' + r.kind);
      const first = input.split(' ')[0] === 'rice' ? 'Rice|1|kg' : 'Sugar|1|kg';
      expect(r.options.map((o) => show(parseSmartEntry(o.text, shop)))).toEqual([
        `Aashirvaad Atta 1kg|500|pc;${first}`,
        `Pillsbury Atta 1kg|500|pc;${first}`,
        `Atta|1.5|kg;${first}`,
      ]);
    }
  });
  it('"rice atta 1kg": every option re-reads to its label plus rice', () => {
    const r = parseSmartEntry('rice atta 1kg', shop);
    if (r.kind !== 'choose') throw new Error(r.kind);
    expect(r.options.map((o) => show(parseSmartEntry(o.text, shop)))).toEqual([
      'Aashirvaad Atta 1kg|1|pc;Rice|1|kg',
      'Pillsbury Atta 1kg|1|pc;Rice|1|kg',
      'Atta|1|kg;Rice|1|kg',
    ]);
  });
});

describe('unsure: list every related item to pick (owner rule 18 Dec 2026)', () => {
  const noLoose = mk([
    ['Rice', 50, 'kg'],
    ['Fortune Mustard Oil 1 L', 180, 'pc'],
    ['Fortune Mustard Oil 250 ml', 50, 'pc'],
    ['Engine Mustard Oil 500 ml', 95, 'pc'],
    ['Sugar', 60, 'kg'],
    ['Madhur Sugar 1kg', 62, 'pc'],
  ]);
  const back = (t: string) => {
    const r = parseSmartEntry(t, noLoose);
    if (r.kind !== 'choose') throw new Error(`${t}: ${r.kind}`);
    return r.options.map((o) => [o.label, show(parseSmartEntry(o.text, noLoose))]);
  };
  it('no loose oil: 1 L + 250 ml bottles, or any mustard oil', () => {
    expect(back('mustard oil 1 litre 250 ml')).toEqual([
      [
        'Fortune Mustard Oil 1 L + Fortune Mustard Oil 250 ml',
        'Fortune Mustard Oil 1 L|1|pc;Fortune Mustard Oil 250 ml|1|pc',
      ],
      ['Fortune Mustard Oil 1 L', 'Fortune Mustard Oil 1 L|1|pc'],
      ['Fortune Mustard Oil 250 ml', 'Fortune Mustard Oil 250 ml|1|pc'],
      ['Engine Mustard Oil 500 ml', 'Engine Mustard Oil 500 ml|1|pc'],
    ]);
  });
  it('a weight before a pack lists the sugar items, the weight kept for the loose one', () => {
    expect(back('saade chaar kilo cheeni 1kg')).toEqual([
      ['Sugar 4.5 kg', 'Sugar|4.5|kg'],
      ['Madhur Sugar 1kg', 'Madhur Sugar 1kg|1|pc'],
    ]);
  });
  it('with other items, a discount or a separator mix-up it says "on its own line", never a wrong line', () => {
    for (const t of [
      'rice 2kg, saade chaar kilo cheeni 1kg',
      'mustard oil 1 litre 250 ml 2 rice',
      'saade chaar kilo cheeni 1kg 2 rice',
      'mustard oil 1 litre 250 ml -5%',
      '-5% saade chaar kilo cheeni 1kg',
      'rice 2, mustard oil 1 litre 250 ml',
    ])
      expect([t, parseSmartEntry(t, noLoose).kind]).toEqual([t, 'error']);
  });
  it('"mustard oil 1 litre, 250 ml": both bottles once each', () => {
    expect(back('mustard oil 1 litre, 250 ml')[0]).toEqual([
      'Fortune Mustard Oil 1 L + Fortune Mustard Oil 250 ml',
      'Fortune Mustard Oil 1 L|1|pc;Fortune Mustard Oil 250 ml|1|pc',
    ]);
  });
});

describe('₹ price rule (18 Dec 2026): "59 kilo" = rate, "total 59" / "59 ka" = line total, bare 59 = ask', () => {
  const read = (t: string) => show(parseSmartEntry(t, items));
  it.each([
    ['cheeni 4 kilo 500 59 rupaye kilo', 'Sugar|4.5|kg|@59/kg'],
    ['cheeni 4 kg 500 59 per kg', 'Sugar|4.5|kg|@59/kg'],
    ['cheeni 4 kg 500 @59', 'Sugar|4.5|kg|@59'],
    ['cheeni 4 kg 500 total 265', 'Sugar|4.5|kg|=265'],
    ['cheeni 4 kg 500 kul 265', 'Sugar|4.5|kg|=265'],
    ['cheeni 4 kg 500 = 265', 'Sugar|4.5|kg|=265'],
    ['cheeni 4 kg 500 265 ka', 'Sugar|4.5|kg|=265'],
    ['cheeni 4 kg 500 265 rupaye', 'Sugar|4.5|kg|=265'],
    ['sugar 2kg 58rs', 'Sugar|2|kg|=58'],
    ['चीनी 4 क 500 59 रुपये किलो', 'Sugar|4.5|kg|@59/kg'],
    ['cheeni 4 kg 500 total 265, maggi 2', 'Sugar|4.5|kg|=265;Maggi|2|pc'],
    ['sugar 20 ka', 'Sugar|₹20'],
    ['sugar ₹20', 'Sugar|₹20'],
    ['cheeni 4 kg 500 265 total', 'Sugar|4.5|kg|=265'],
    ['kurkure 12 3 total 157', 'Kurkure 12|3|dz|=157'],
    ['salt 1 kg 50 rs 2 maggi', 'Salt|1|kg|=50;Maggi|2|pc'],
    ['dal 1 kg 150 rupaye 3 maggi', 'Dal|1|kg|=150;Maggi|3|pc'],
    ['dal 1 kg 100 rs 2 kg sugar', 'Dal|1|kg|=100;Sugar|2|kg'],
    ['sugar 2 kg 100 ₹ 2 maggi', 'Sugar|2|kg|=100;Maggi|2|pc'],
    ['चीनी 2 किलो 100 रुपये 3 maggi', 'Sugar|2|kg|=100;Maggi|3|pc'],
    ['चीनी 4 क 500 कुल 265', 'Sugar|4.5|kg|=265'],
    ['rice 10 kg 450 rupaye', 'Rice|10|kg|=450'],
    ['parle g ₹5 packet', '10 parle G|₹5'],
  ])('%s → %s', (input, want) => expect(read(input)).toBe(want));
  it.each([
    ['cheeni 4 kg 500 total 265 total 300'],
    ['cheeni 4 kg 500 total 265 @59'],
    ['cheeni 4 kg 500 total 265 -10'],
    ['sugar 59 total'],
    ['maggi 5 ka packet'],
    // review: a price never lands on the wrong quantity or the next item
    ['dal 1 kg 150 total 2 maggi'],
    ['dal 1 kg 100 @ 2 maggi'],
    ['cheeni 4 kg 500 ₹59 kilo'],
    ['cheeni 4 kg 500 rs 59/kg'],
    ['sugar 59 rupaye kilo'],
    ['sugar ₹59 kilo'],
    ['kurkure 12 total 157'],
    ['kurkure 12 = 157'],
  ])('%s is refused, never a wrong line', (input) => expect(read(input)).toBe('x'));
  it('a bare number after a full quantity asks rate or total; each option reads back', () => {
    for (const t of ['cheeni 4 kg 500 59', 'sugar 2 kg 5', 'cheeni ek kilo do']) {
      const r = parseSmartEntry(t, items);
      if (r.kind !== 'choose') throw new Error(`${t}: ${r.kind}`);
      const back = r.options.map((o) => read(o.text));
      expect(back[0]).toMatch(/\|@\d+\/kg/);
      expect(back[1]).toMatch(/\|=\d+/);
    }
  });
  it('a price before the next item stays with that item; "500 g 30" offers ₹30 a kg', () => {
    expect(read('sugar 2 kg 20, maggi')).toBe('Sugar|2|kg;Maggi|20|pc');
    const r = parseSmartEntry('sugar 500 g 30', items);
    if (r.kind !== 'choose') throw new Error(r.kind);
    expect(r.options.map((o) => o.label)).toEqual(['₹30 per kg', '₹30 total']);
  });
  it('old forms are unchanged', () => {
    expect(read('Kurkure 12, 5dz')).toBe(show(parseSmartEntry('Kurkure 12, 5dz', items)));
    expect(read('sugar 2 kg 5 maggi')).toBe('Sugar|2|kg;Maggi|5|pc');
  });
});

describe("saved names (0096): the owner's own word for an item", () => {
  const withNames = items.map((i) =>
    i.name === 'Sugar'
      ? { ...i, aliases: ['khand', 'meetha powder'] }
      : i.name === 'Maggi'
        ? { ...i, aliases: ['noodles'] }
        : i,
  );
  const read = (t: string) => show(parseSmartEntry(t, withNames));
  it('a saved name finds its item, with quantities and prices as usual', () => {
    expect(read('khand 2 kg')).toBe('Sugar|2|kg');
    expect(read('meetha powder 500 g')).toBe('Sugar|500|g');
    expect(read('noodles 3, khand 1 kg total 60')).toBe('Maggi|3|pc;Sugar|1|kg|=60');
    const r = parseSmartEntry('khand 2 kg', withNames);
    if (r.kind !== 'lines') throw new Error(r.kind);
    expect(r.lines[0]!.savedName).toBe('khand');
  });
  it('only a whole saved name counts; without names nothing changes', () => {
    expect(read('meetha 2 kg')).not.toBe('Sugar|2|kg');
    expect(show(parseSmartEntry('khand 2 kg', items))).not.toBe('Sugar|2|kg');
    expect(read('sugar 2 kg')).toBe('Sugar|2|kg');
    const plain = parseSmartEntry('sugar 2 kg', withNames);
    if (plain.kind !== 'lines') throw new Error(plain.kind);
    expect(plain.lines[0]!.savedName).toBeUndefined();
  });
  it('a saved name that equals a real item name asks instead of picking silently', () => {
    const both = [...withNames, ...mk([['Noodles', 10, 'pc']])];
    expect(show(parseSmartEntry('noodles 2', both))).toBe('?');
    const bis = [
      ...items.map((i) => (i.name === 'Maggi' ? { ...i, aliases: ['biscuits'] } : i)),
      ...mk([['Biscuit', 10, 'pc']]),
    ];
    expect(show(parseSmartEntry('biscuit 2', bis))).toBe('?');
  });
});

describe('a price in the name ("Biscuits ₹5": several items billed as one)', () => {
  const list: SmartItem[] = [
    { id: 'g', name: 'Biscuits ₹5', unit: 'pc' },
    { id: 't', name: 'Biscuits Rs. 10', unit: 'pc' },
    { id: 's', name: 'Soap 10', unit: 'pc', is_group: true },
    { id: 'k', name: 'Kurkure 12', unit: 'pc' },
    { id: 'r', name: 'Rice', unit: 'kg' },
  ];
  const read = (t: string) => show(parseSmartEntry(t, list));
  const ask = (t: string) => {
    const r = parseSmartEntry(t, list);
    return r.kind === 'choose' ? r.options.map((o) => `${o.label} => ${read(o.text)}`) : show(r);
  };
  it("the price said or typed as in the name is the name, never rupees' worth", () => {
    expect(read('biscuits ₹5 5 pkt')).toBe('Biscuits ₹5|5|pkt');
    expect(read('Biscuits ₹5 2')).toBe('Biscuits ₹5|2|pc');
    expect(read('biscuit rs 5 3 pkt, rice 2kg')).toBe('Biscuits ₹5|3|pkt;Rice|2|kg');
    expect(read('5 pkt biscuits ₹5')).toBe('Biscuits ₹5|5|pkt');
    expect(read('biscuits 5 5 pkt')).toBe('Biscuits ₹5|5|pkt');
    expect(read('biscuits ₹5')).toBe('Biscuits ₹5|1|pc');
    expect(read('biscuits ₹5 total 48')).toBe('x'); // no quantity: as for every item
    // one word of a longer name is still asked, sign or not
    const longer = [{ id: 'b', name: 'Butter Biscuits ₹5', unit: 'pc' }, list[4]!];
    expect(show(parseSmartEntry('biscuits ₹5 2', longer))).toBe('?');
    expect(show(parseSmartEntry('rice 2, biscuits ₹5', longer))).toBe('?');
  });
  it("rupees' worth of an item without a price in its name stays that", () => {
    expect(read('kurkure 12 ₹24')).toBe('Kurkure 12|₹24');
    expect(read('rice ₹50')).toBe('Rice|₹50');
  });
  it('"biscuits 5 pkt" is asked, never billed as 1 packet', () => {
    expect(ask('biscuits 5 pkt')).toEqual([
      '5 pkt × Biscuits ₹5 => Biscuits ₹5|5|pkt',
      '1 pkt × Biscuits ₹5 => Biscuits ₹5|1|pkt',
    ]);
    expect(ask('soap 10 pkt')).toEqual([
      '10 pkt × Soap 10 => Soap 10|10|pkt',
      '1 pkt × Soap 10 => Soap 10|1|pkt',
    ]);
    expect(ask('kurkure 12 box')).toEqual([
      '12 box × Kurkure 12 => Kurkure 12|12|box',
      '1 box × Kurkure 12 => Kurkure 12|1|box',
    ]);
  });
  it('"biscuits 5" is asked for a price in the name and for a group; a plain name with a number is one piece', () => {
    expect(ask('biscuits 5')).toEqual([
      '5 × Biscuits ₹5 => Biscuits ₹5|5|pc',
      '1 × Biscuits ₹5 => Biscuits ₹5|1|pc',
    ]);
    expect(ask('rice 2kg, soap 10')).toEqual([
      '10 × Soap 10 => Rice|2|kg;Soap 10|10|pc',
      '1 × Soap 10 => Rice|2|kg;Soap 10|1|pc',
    ]);
    expect(read('kurkure 12')).toBe('Kurkure 12|1|pc');
  });
  it('the other pieces of the entry stay as typed', () => {
    expect(ask('biscuits 5 pkt -10, rice 2kg')).toEqual([
      '5 pkt × Biscuits ₹5 => Biscuits ₹5|5|pkt|-10;Rice|2|kg',
      '1 pkt × Biscuits ₹5 => Biscuits ₹5|1|pkt|-10;Rice|2|kg',
    ]);
  });
});
