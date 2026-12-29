import { describe, expect, it, vi } from 'vitest';
import type { AiDraft, AiDraftLine, Item } from '@dsb-pro/adapters';
import { aiDraftToPurchaseDraft } from './aiDraftImport';
import {
  addLineAsCard,
  asksUnit,
  billFromCards,
  cardDrafts,
  cardsFromDraft,
  isBlankCard,
  pickUnit,
  readInUnit,
  saidOnRead,
  summarizeBill,
  withCreatedItem,
  withItem,
} from './billCards';
import { readMatches, validRead, type BillRead } from './billRead';
import { purchaseDraftPrefix, savePurchaseDraft } from './purchaseDraft';
import {
  switchCostMode,
  dropItem,
  waitsForAnswer,
  emptyCard,
  evaluateCard,
  paperFigures,
} from './billCards';
import type { UsualItem } from './usualItems';

const piece = { id: 'p', name: 'Toy 20', unit1: 'Pcs' } as unknown as Item;
const doll = { id: 'd', name: 'Doll', unit1: 'Pcs' } as unknown as Item;
const carton = {
  id: 'c',
  name: 'Toy 80',
  unit1: 'Ctn',
  unit2: 'Pcs',
  conv1: 20,
} as unknown as Item;
const draft: AiDraft = {
  id: '11111111-1111-4111-8111-111111111111',
  tenant_id: 't',
  shop_id: 's',
  supplier_id: null,
  proposed_supplier_name: null,
  bill_no: null,
  bill_date: '2026-12-23',
  printed_total_paise: 560000,
  paid_cash_marked: false,
  ai_note: null,
  status: 'in_review',
  version: 2,
  purchase_bill_id: null,
  review_note: null,
  created_at: '',
};
const line = (o: Partial<AiDraftLine>): AiDraftLine => ({
  id: 'l',
  draft_id: draft.id,
  draft_version: 2,
  line_no: 1,
  item_id: null,
  proposed_item_name: null,
  unit_level: 1,
  qty: 20,
  unit_price_paise: 14000,
  printed_line_total_paise: 280000,
  source_text: 'TAARAA toy 20-00',
  confidence: 30,
  flags: ['name_unclear'],
  received_qty: null,
  proposed_item: null,
  ...o,
});
const open = (lines: AiDraftLine[], items: Item[] = [piece, carton]) => {
  const d = aiDraftToPurchaseDraft(draft, lines, items, [], '2026-12-24', 1);
  return { d, cards: cardsFromDraft(d) };
};

describe('a line whose name could not be read', () => {
  it('stays on the bill as not ready: it is never skipped as an empty row', () => {
    const { d, cards } = open([line({}), line({ line_no: 2, source_text: 'TAAY toy 80-00' })]);
    expect(cards.map(isBlankCard)).toEqual([false, false]);
    const bill = billFromCards(cards);
    expect(bill.lines).toEqual([]);
    expect(bill.problems.map((p) => p.message)).toEqual(['Choose the item.', 'Choose the item.']);
    expect(summarizeBill(bill, 2)).toMatchObject({ ready: 0, notReady: 2, blank: 0 });
    expect(d.cart).toEqual([]);
    expect(d.printedTotalPaise).toBe(560000);
    expect(d.expectedTotalPaise).toBeUndefined();
    // Adding another item goes below it, not over it.
    expect(
      addLineAsCard(cards, { item: piece, unitLevel: 1, qty: '1', unitPricePaise: 100 }),
    ).toHaveLength(3);
  });
  it('picks nothing by itself, also when the reader had a guess', () => {
    const { cards } = open([
      line({
        proposed_item: { guess_item_id: 'p' },
        photo_strip: { page: 1, top: 10, bottom: 15 },
      }),
    ]);
    expect(cards[0]).toMatchObject({ item: null, search: '', qty: '', price: '' });
    expect(cards[0]!.read).toEqual({
      text: 'TAARAA toy 20-00',
      qty: '20',
      price: '140',
      totalPaise: 280000,
      guessId: 'p',
      strip: { page: 1, top: 10, bottom: 15 },
    });
  });
  it('one unit: naming the item completes the line', () => {
    const c = withItem(open([line({})]).cards[0]!, piece);
    expect(c).toMatchObject({ qty: '20', price: '140', unitLevel: 1, costMode: 'unit' });
    expect(billFromCards([c]).itemsTotalPaise).toBe(280000);
  });
  it('more units: the figures wait until the unit is named, whatever unit is usual', () => {
    const c = withItem(open([line({})]).cards[0]!, carton, 2);
    expect(c).toMatchObject({ qty: '', price: '' });
    expect(asksUnit(c)).toBe(true);
    expect(billFromCards([c]).problems).toHaveLength(1);
    const asPieces = pickUnit(c, 2);
    expect(asPieces).toMatchObject({ unitLevel: 2, qty: '20', price: '140' });
    // The wrong chip was tapped: the paper's figures follow to the right unit.
    expect(pickUnit(asPieces, 1)).toMatchObject({ unitLevel: 1, qty: '20', price: '140' });
    // Typed over by the owner: those were for the old unit and go, as on any line.
    expect(pickUnit({ ...asPieces, qty: '18' }, 1)).toMatchObject({ qty: '', price: '' });
  });
  it('another item picked instead asks the unit again', () => {
    const c = readInUnit(withItem(open([line({})]).cards[0]!, carton), 1);
    expect(withItem(c, { ...carton, id: 'x' })).toMatchObject({ qty: '', price: '' });
    expect(withItem(c, piece)).toMatchObject({ qty: '20', price: '140', unitLevel: 1 });
  });
  it('a new item created for it gets the figures the same way', () => {
    const c = open([line({})]).cards[0]!;
    expect(withCreatedItem(c, piece, false)).toMatchObject({ qty: '20', price: '140' });
    expect(asksUnit(withCreatedItem(c, carton, true))).toBe(true);
  });
  it('survives saving and reopening the bill', () => {
    const { cards } = open([line({ photo_strip: { page: 1, top: 10, bottom: 15 } })]);
    const again = cardsFromDraft({ ...open([]).d, cards: cardDrafts(cards) });
    expect(again[0]!.read).toEqual(cards[0]!.read);
    expect(isBlankCard(again[0]!)).toBe(false);
  });
});

describe('other lines the paper does not settle', () => {
  it('a known item with no unit written asks for the unit', () => {
    const { cards, d } = open([line({ item_id: 'c', flags: ['unit_unclear'] })]);
    expect(cards[0]).toMatchObject({ item: carton, qty: '', price: '' });
    expect(asksUnit(cards[0]!)).toBe(true);
    expect(d.cart).toEqual([]);
    expect(d.aiNote).toContain('does not say which unit');
  });
  it('0113: with one unit there is none to choose, and another one was on the paper: nothing goes in', () => {
    const c = open([line({ item_id: 'p', flags: ['unit_unclear'], source_text: 'Toy 20 DOZ' })])
      .cards[0]!;
    expect(c).toMatchObject({ item: piece, qty: '', price: '' });
    expect(c.read).toMatchObject({ qty: '20', state: 'shown' });
    expect(billFromCards([c]).problems).toHaveLength(1);
  });
  it('a new item with no units keeps its figures on the line', () => {
    const { cards } = open([line({ proposed_item_name: 'Toy 80', flags: [] })]);
    expect(cards[0]).toMatchObject({ item: null, search: 'Toy 80', qty: '' });
    expect(cards[0]!.read).toMatchObject({ qty: '20', price: '140' });
  });
  it('a quantity nobody could read stays empty beside the amount', () => {
    const { cards } = open([line({ item_id: 'p', flags: ['qty_unclear'], qty: 1 })]);
    expect(cards[0]).toMatchObject({ item: piece, qty: '', price: '2800.00', costMode: 'total' });
    expect(billFromCards(cards).problems).toHaveLength(1);
    expect(billFromCards([{ ...cards[0]!, qty: '20' }]).lines[0]).toMatchObject({
      unitPricePaise: 14000,
    });
    const both = open([line({ flags: ['name_unclear', 'qty_unclear'], qty: 1 })]).cards[0]!;
    expect(withItem(both, piece)).toMatchObject({ qty: '', price: '2800.00', costMode: 'total' });
  });
});

describe('what the review of 24 Dec found', () => {
  const known = { item_id: 'p' };
  const made = {
    proposed_item_name: 'Toy 90',
    proposed_item: { unit1: 'Ctn', unit2: 'Pcs', conv1: 20 },
  };
  it('every mix of flags opens: the saved bill is always readable', () => {
    const flags = ['name_unclear', 'unit_unclear', 'qty_unclear', 'qty_from_amount'];
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      setItem: (k: string, v: string) => store.set(k, v),
      getItem: (k: string) => store.get(k) ?? null,
      removeItem: (k: string) => store.delete(k),
      key: (n: number) => [...store.keys()][n] ?? null,
      get length() {
        return store.size;
      },
    });
    for (let mask = 0; mask < 16; mask++)
      for (const [name, base] of Object.entries({
        none: {},
        known,
        carton: { item_id: 'c' },
        made,
      })) {
        const f = flags.filter((_, n) => mask & (1 << n));
        const { d } = open([line({ ...base, flags: f, qty: f.includes('qty_unclear') ? 1 : 20 })]);
        expect(
          () => savePurchaseDraft(purchaseDraftPrefix('u', 's'), 'w', d),
          `${name} ${f.join('+')}`,
        ).not.toThrow();
      }
    vi.unstubAllGlobals();
  });
  it('figures in a unit the item does not have are never put on it', () => {
    const pack = { unit_level: 2 as const, qty: 2, unit_price_paise: 140000, flags: [] };
    for (const o of [
      { ...known, ...pack },
      { ...pack, item_id: 'gone', unit_level: 1 as const },
      { ...pack, flags: ['name_unclear'] },
    ]) {
      const c = withItem(open([line(o)]).cards[0]!, piece);
      expect(c).toMatchObject({ item: piece, qty: '', price: '' });
      // The wrong item was tapped: the right one has more units, so the figures wait for its unit again.
      expect(asksUnit(withItem(c, carton))).toBe(true);
      expect(asksUnit(withItem(dropItem(c, 'x'), carton))).toBe(true);
      expect(withItem({ ...c, qty: '3' }, carton)).toMatchObject({ qty: '', price: '' });
      expect(asksUnit(withItem({ ...c, qty: '3' }, carton))).toBe(false);
      // The boxes are there to fill, and the paper stays beside them.
      expect(waitsForAnswer(c)).toBe(false);
      expect(c.read).toMatchObject({ qty: '2', price: '1400' });
    }
  });
  it('a new item whose unit is not written asks for it before and after it is saved', () => {
    const c = open([line({ ...made, flags: ['unit_unclear'] })]).cards[0]!;
    expect(c).toMatchObject({ item: null, qty: '', price: '', search: 'Toy 90' });
    expect(c.proposed).toMatchObject({ unit1: 'Ctn', unit2: 'Pcs' });
    const saved = withCreatedItem(c, { ...carton, id: 'n', name: 'Toy 90' }, false);
    expect(asksUnit(saved)).toBe(true);
    expect(billFromCards([saved]).lines).toEqual([]);
    expect(pickUnit(saved, 2)).toMatchObject({ unitLevel: 2, qty: '20', price: '140' });
  });
  it('a figure the owner corrected never goes back to the misread one', () => {
    const placed = pickUnit(withItem(open([line({})]).cards[0]!, carton), 2);
    const typed = { ...placed, qty: '26' };
    // Another unit clears both, with the boxes there to fill; the same chip again changes nothing.
    const moved = pickUnit(typed, 1);
    expect(moved).toMatchObject({ qty: '', price: '', unitLevel: 1 });
    expect(waitsForAnswer(moved)).toBe(false);
    expect(pickUnit(moved, 1)).toMatchObject({ qty: '', price: '' });
    expect(withItem(dropItem(typed, 'x'), piece)).toMatchObject({ qty: '', price: '' });
    expect(withItem(typed, piece)).toMatchObject({ qty: '', price: '' });
    // Nothing typed: the wrong item was tapped, and the paper's figures go to the right one.
    expect(withItem(dropItem(placed, 'x'), piece)).toMatchObject({ qty: '20', price: '140' });
  });
  it('emptying the boxes never hides them', () => {
    const both = open([line({ flags: ['name_unclear', 'qty_unclear'], qty: 1 })]).cards[0]!;
    const c = switchCostMode(withItem(both, piece), 'unit');
    expect(c).toMatchObject({ qty: '', price: '' });
    expect(waitsForAnswer(c)).toBe(false);
    expect(billFromCards([c]).problems[0]!.message).toContain('quantity');
  });
  it('a line waiting for its unit says so', () => {
    const c = withItem(open([line({})]).cards[0]!, carton);
    expect(billFromCards([c]).problems[0]!.message).toBe('Tap the unit it was bought in.');
  });
  it('a short delivery and the sale prices are told on every kind of line', () => {
    for (const o of [{}, { item_id: 'c', flags: ['unit_unclear'] }, { ...known, flags: [] }]) {
      const { d, cards } = open([line({ ...o, received_qty: 18 })]);
      expect(d.aiNote).toContain('billed 20, received 18');
      if (cards[0]!.read) expect(cards[0]!.read).toMatchObject({ qty: '18', billed: '20' });
    }
    expect(open([line({ received_qty: 30 })]).cards[0]!.read!.qty).toBe('20');
    const prices = {
      proposed_item: { retail_paise: 16000 },
      item_id: 'c',
      flags: ['unit_unclear'],
    };
    expect(open([line(prices)]).d.aiNote).toContain('sale price ₹160');
  });
  it('a quantity worked out or not clear on a known item shows the handwriting, and changes nothing else', () => {
    const strip = { page: 1, top: 1, bottom: 3 };
    // 0113: recognised from earlier bills. It is an ordinary line, with the paper beside it to compare.
    const cut = { ...strip, left: 5, right: 60, turn: 1 };
    const known_ = open([line({ ...known, flags: ['check'], photo_strip: cut })]);
    expect(known_.cards[0]).toMatchObject({
      item: { id: known.item_id },
      read: { state: 'shown', strip: cut },
    });
    expect(known_.d.aiNote).toContain('compare it with the photo');
    const out = open([line({ ...known, flags: ['qty_from_amount'], photo_strip: strip })]);
    const c = out.cards[0]!;
    expect(c).toMatchObject({
      item: piece,
      qty: '20',
      price: '140',
      read: { workedOut: true, strip },
    });
    expect(waitsForAnswer(c)).toBe(false);
    expect(out.d.aiNote).not.toContain('qty_from_amount');
    const box = open([line({ item_id: 'c', flags: ['qty_from_amount'] })]).cards[0]!;
    // Read in cartons: another unit clears it, as on any line.
    expect(pickUnit(box, 2)).toMatchObject({ qty: '', price: '' });
    expect(open([line({ ...known, flags: [] })]).cards[0]!.read).toBeUndefined();
  });
  it('the names the owner gave are shown beside the bill', () => {
    const d = aiDraftToPurchaseDraft(
      { ...draft, scan_note: 'toy 20, toy 80' },
      [line({})],
      [],
      [],
      '2026-12-24',
      1,
    );
    expect(d.aiNote).toContain('You said: toy 20, toy 80');
  });
});

describe('what is offered for an unclear name', () => {
  const read: BillRead = { text: 'x', qty: '20', price: '140', totalPaise: 280000 };
  const row = (o: Partial<UsualItem>): UsualItem =>
    ({
      itemId: 'c',
      unitLevel: 2,
      unitName: 'Pcs',
      conv1: 20,
      conv2: null,
      unitPricePaise: 14000,
      ...o,
    }) as UsualItem;
  it('the guess first, then this supplier’s items at nearly the same rate', () => {
    const near = { ...piece, id: 'n' };
    const list = [piece, carton, near];
    const rows = [
      row({ itemId: 'n', unitLevel: 1, unitName: 'Pcs', conv1: null, unitPricePaise: 14500 }),
      row({}),
    ];
    const got = readMatches({ ...read, guessId: 'p' }, rows, list, new Set());
    expect(got.map((m) => m.item.id)).toEqual(['p', 'c', 'n']);
    expect(got[0]!.row).toBeUndefined();
    expect(readMatches(read, rows, list, new Set(['c'])).map((m) => m.item.id)).toEqual(['n']);
  });
  it('not an item at another rate, an unknown item, or one whose unit changed since', () => {
    expect(readMatches(read, [row({ unitPricePaise: 15000 })], [carton], new Set())).toEqual([]);
    expect(readMatches(read, [row({})], [], new Set())).toEqual([]);
    expect(readMatches(read, [row({ unitName: 'Dozen' })], [carton], new Set())).toEqual([]);
    const none = { ...read, price: '', totalPaise: null };
    expect(readMatches(none, [row({})], [carton], new Set())).toEqual([]);
  });
  it('without a rate, by what the amount makes for each one billed', () => {
    const got = (r: Partial<BillRead>) =>
      readMatches({ ...read, price: '', ...r }, [row({})], [carton], new Set()).length;
    expect(got({})).toBe(1);
    expect(got({ qty: '15', billed: '20' })).toBe(1);
    expect(got({ totalPaise: 380000 })).toBe(0);
    expect(got({ qty: '' })).toBe(0);
    expect(got({ qty: '0' })).toBe(0);
    expect(got({ totalPaise: 0 })).toBe(0);
  });
  it('a damaged saved line is refused', () => {
    expect(validRead(undefined)).toBe(true);
    expect(validRead(read)).toBe(true);
    expect(validRead(null)).toBe(false);
    expect(validRead({ ...read, qty: 20 })).toBe(false);
    expect(validRead({ ...read, strip: { page: 1 } })).toBe(false);
    const cut = { page: 1, top: 1, bottom: 2, left: 3, right: 4, turn: 1 };
    expect(validRead({ ...read, strip: cut })).toBe(true);
    expect(validRead({ ...read, strip: { ...cut, left: '3' } })).toBe(false);
  });
});

// Second review, 24 Dec: what is spoken on a line of a photographed bill.
describe('a line said aloud', () => {
  const waiting = (o: Partial<BillRead> = {}) => ({
    ...emptyCard(),
    costMode: 'unit' as const,
    read: { text: 'TAAY', qty: '20', price: '140', totalPaise: 280000, ...o },
  });
  const say = (o: { item: Item; level?: 1 | 2 | 3; qty?: string; price?: string }) => ({
    level: null,
    qty: '',
    price: '',
    ...o,
  });
  it('name and figures without a unit: the unit is still asked for, and the figures wait', () => {
    const c = saidOnRead(waiting(), say({ item: carton, qty: '20', price: '140' }), 1);
    expect(asksUnit(c)).toBe(true);
    expect([c.qty, c.price]).toEqual(['', '']);
    expect(evaluateCard(c)).toMatchObject({ kind: 'problem' });
    expect(pickUnit(c, 2)).toMatchObject({ unitLevel: 2, qty: '20', price: '140' });
  });
  it('figures said count over the ones on the paper, which stay to compare with', () => {
    const c = saidOnRead(waiting(), say({ item: carton, qty: '18', price: '150' }), 1);
    expect(c.read).toMatchObject({ qty: '20', price: '140', said: { qty: '18', price: '150' } });
    expect(pickUnit(c, 1)).toMatchObject({ unitLevel: 1, qty: '18', price: '150' });
  });
  it('another item after that: neither the figures said nor the paper’s wrong ones go on it', () => {
    const waits = saidOnRead(waiting(), say({ item: carton, qty: '18', price: '150' }), 1);
    const placed = saidOnRead(waiting(), say({ item: piece, qty: '18', price: '150' }), 1);
    const dozen = saidOnRead(waiting({ otherUnit: true }), say({ item: carton, qty: '18' }), 1);
    expect(placed).toMatchObject({ qty: '18', price: '150' });
    for (const c of [waits, placed, pickUnit(waits, 2), dozen])
      for (const item of [piece, doll]) {
        let next = withItem(dropItem(c, 'x'), item);
        expect(next).toMatchObject({ item, qty: '', price: '' });
        expect(evaluateCard(next)).toMatchObject({ kind: 'problem' });
        // Nor on the one after it, or once a unit is named.
        next = withItem(dropItem(next, 'y'), carton);
        expect(pickUnit(next, 2)).toMatchObject({ unitLevel: 2, qty: '', price: '' });
      }
  });
  it('a rate read for one item never lands on another beside a quantity said', () => {
    // 5 cartons at ₹1,400 of a known item, its quantity worked out: only shown, not waiting.
    const known = { ...waiting({ qty: '5', price: '1400', state: 'shown' }), search: 'x' };
    const c = saidOnRead(known, say({ item: piece, qty: '5' }), 1);
    expect(c).toMatchObject({ qty: '5', price: '' });
    expect(evaluateCard(c)).toMatchObject({ kind: 'problem' });
  });
  it('a unit said is the unit', () => {
    const c = saidOnRead(waiting(), say({ item: carton, level: 2, qty: '20', price: '140' }), 1);
    expect(c).toMatchObject({ unitLevel: 2, qty: '20', price: '140' });
    expect(waitsForAnswer(c)).toBe(false);
  });
  it('the rate on the paper stays when only the same quantity was said, never beside another quantity', () => {
    const same = saidOnRead(waiting(), say({ item: piece, qty: '20' }), 1);
    expect(same).toMatchObject({ qty: '20', price: '140', costMode: 'unit' });
    const other = saidOnRead(waiting(), say({ item: piece, qty: '18' }), 1);
    expect(other).toMatchObject({ qty: '18', price: '' });
    // Two dozen on the paper: "teddy 2" must not become 2 pieces at the dozen's rate.
    const dozen = saidOnRead(
      waiting({ qty: '2', otherUnit: true }),
      say({ item: piece, qty: '2' }),
      1,
    );
    expect(dozen).toMatchObject({ qty: '2', price: '' });
  });
  it('a quantity nobody could read, then said, keeps the amount written on the line', () => {
    const c = saidOnRead(waiting({ qty: '' }), say({ item: piece, qty: '20' }), 1);
    expect(c).toMatchObject({ qty: '20', price: '2800.00', costMode: 'total' });
    expect(evaluateCard(c)).toMatchObject({ kind: 'ok', amountPaise: 280000 });
  });
  it('is saved and opened again with what was said', () => {
    const c = saidOnRead(waiting(), say({ item: carton, qty: '18', price: '150' }), 1);
    expect(validRead(c.read)).toBe(true);
    expect(validRead({ ...c.read, said: { qty: 5 } })).toBe(false);
    expect(validRead({ ...c.read, said: { qty: '5', price: '', costMode: 'x' } })).toBe(false);
    expect(validRead(withItem(c, piece).read)).toBe(true);
  });
  it('the unit after the number must be the item’s only unit, everywhere it stands', () => {
    const on = (text: string, qty: string, item = piece) =>
      withItem(waiting({ text, qty, otherUnit: true }), item).qty;
    for (const t of ['10 box PEN 10 pcs 50 500', 'PEN 10 pcs 10 box', '10-box PEN 10 pcs'])
      expect([t, on(t, '10')]).toEqual([t, '']);
    for (const t of ['PEN 10 pcs box 10 50 500', 'PEN 10 pcs pkt 10'])
      expect([t, on(t, '10')]).toEqual([t, '']);
    expect(on('2 bag TAADY 2 x 480', '2', { ...doll, unit1: 'Bag' })).toBe('2');
    expect(on('2 dz TAADY 2 pcs set', '2')).toBe('');
    expect(on('2pcs TAADY 12 dz', '2')).toBe('');
    expect(on('2 पेटी TAADY 2 pcs', '2')).toBe('');
    for (const t of ['2 pcs TAADY 140', 'TAADY 2 pc 2 x 140', '2pcs TAADY 12 280', 'TAADY 2-piece'])
      expect([t, on(t, '2')]).toEqual([t, '2']);
    expect(on('12 pcs TAADY', '2')).toBe('');
  });
});

it('switching the cost box to Total and back leaves the paper’s figures following the unit', () => {
  const c = readInUnit(
    withItem(
      {
        ...emptyCard(),
        costMode: 'unit' as const,
        read: { text: 'T', qty: '20', price: '140', totalPaise: 280000 },
      },
      carton,
    ),
    1,
  );
  const back = switchCostMode(switchCostMode(c, 'total'), 'unit');
  expect(pickUnit(back, 2)).toMatchObject({ unitLevel: 2, qty: '20' });
});

it('a rate that could not be read is blank, not free; the amount gives it', () => {
  const read = { text: 'T', qty: '20', price: '', totalPaise: 280000 };
  expect(paperFigures(read)).toMatchObject({ qty: '20', price: '2800.00', costMode: 'total' });
  // The amount is for what was billed, not for the fewer that came.
  expect(paperFigures({ ...read, qty: '18', billed: '20' })).toMatchObject({ price: '' });
});
