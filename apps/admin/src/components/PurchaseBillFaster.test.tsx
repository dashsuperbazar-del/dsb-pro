// @vitest-environment jsdom
// Faster bill entry (owner, 23 Dec): last rate in one tap, finished lines fold, the mic knows pack sizes.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { useState } from 'preact/hooks';
import { act } from 'preact/test-utils';
import type { CartonSize, Item } from '@dsb-pro/adapters';
import { PurchaseBillCards } from './PurchaseBillCards';
import { billFromCards, emptyCard, type BillCard } from '../lib/billCards';
import { usualItems } from '../lib/usualItems';

const history = vi.hoisted(() => ({ rows: [] as unknown[], wait: null as Promise<void> | null }));
vi.mock('@dsb-pro/adapters', () => ({
  listItemPurchasePrices: vi.fn(async () => {
    await history.wait;
    return history.rows;
  }),
}));

const items = [
  { id: 'dal', name: 'Toor Dal 30kg', unit1: 'Bag' },
  { id: 'soap', name: 'Lux Soap 100gm', unit1: 'Box', unit2: 'pc', conv1: 24 },
  { id: 'salt', name: 'Tata Salt 1kg', unit1: 'Bag' },
] as unknown as Item[];
const lines = (o: Record<string, unknown> = {}) =>
  usualItems([
    {
      item_id: 'soap',
      purchase_bill_id: 'b1',
      item_name_snapshot: 'Lux Soap 100gm',
      unit_level: 2,
      unit_name_snapshot: 'pc',
      conv1_snapshot: 24,
      conv2_snapshot: null,
      unit_price_paise: 3250,
      discount_bp: 0,
      gst_bp: null,
      business_date: '2026-12-18',
      ...o,
    } as never,
  ]);
const host = document.createElement('div');
let current: BillCard[] = [];
let messages: string[] = [];
let rec: { onresult: (e: unknown) => void; onend: () => void };

let unpriced: string[] = [];
let loading: string[] = [];
function Harness(p: {
  start: BillCard[];
  usual: ReturnType<typeof lines>;
  canSee: boolean;
  cartons?: ReadonlyMap<string, CartonSize[]>;
}) {
  const [cards, setCards] = useState(p.start);
  current = cards;
  return (
    <PurchaseBillCards
      cards={cards}
      items={items}
      onChange={setCards}
      shopId="shop"
      parties={[{ id: 'other', name: 'Other Traders' }] as never}
      canSeePrices={p.canSee}
      cartons={p.cartons}
      lastLine={(i) => p.usual.find((u) => u.itemId === i.id)}
      saleLoads={Object.fromEntries(
        items.map((i) => [
          i.id,
          loading.includes(i.id)
            ? { state: 'loading' as const }
            : {
                state: 'ok' as const,
                prices: (unpriced.includes(i.id)
                  ? []
                  : [
                      {
                        kind: 'retail',
                        unit_level: 1,
                        shop_id: null,
                        price_paise: 400000,
                        item_id: i.id,
                      },
                    ]) as never,
              },
        ]),
      )}
      onMessage={(m) => messages.push(m)}
    />
  );
}
const byLabel = <T extends Element = HTMLInputElement>(label: string) =>
  host.querySelector<T>(`[aria-label="${label}"]`)!;
const button = (text: RegExp) =>
  [...host.querySelectorAll('button')].find((b) => text.test(b.textContent ?? ''))!;
const click = (b: HTMLElement) =>
  act(async () => {
    b.click();
    await new Promise((r) => setTimeout(r, 0));
  });
async function type(label: string, value: string) {
  await act(async () => {
    const el = byLabel(label);
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function mount(start: BillCard[], usual = lines(), canSee = true) {
  await act(async () => render(<Harness start={start} usual={usual} canSee={canSee} />, host));
  await act(async () => new Promise((r) => setTimeout(r, 0)));
}
const card = (item: Item, o: Partial<BillCard> = {}): BillCard => ({
  ...emptyCard(),
  item,
  search: item.name,
  ...o,
});
async function pick(n: number, name: string) {
  await type(`Item ${n} name`, name);
  await click(button(new RegExp(`^${name}`)));
  // The last cost is fetched once the item is on the line.
  await act(async () => new Promise((r) => setTimeout(r, 0)));
}
const more = (n: number) => host.querySelector<HTMLElement>(`[data-testid="item-${n}-more"]`)!;

beforeEach(() => {
  document.body.append(host);
  history.rows = [];
  history.wait = null;
  loading = [];
  unpriced = [];
  messages = [];
  localStorage.clear();
  vi.stubGlobal(
    'webkitSpeechRecognition',
    class {
      start = vi.fn();
      stop = vi.fn();
      constructor() {
        rec = this as never;
      }
    },
  );
});
afterEach(async () => {
  await act(async () => render(null, host));
  host.remove();
  vi.unstubAllGlobals();
});

test('an item picked by typing offers its last rate from this supplier; nothing is filled until tapped', async () => {
  await mount([emptyCard()]);
  await pick(1, 'Lux Soap 100gm');
  const last = byLabel<HTMLButtonElement>('Use the last rate for item 1');
  expect(last.textContent).toMatch(/^Last ₹32\.50 18 Dec 2026$/);
  expect(current[0]).toMatchObject({ unitLevel: 2, qty: '', price: '' });
  await type('Item 1 quantity', '24');
  expect(billFromCards(current).lines).toEqual([]);
  await click(last);
  expect(current[0]).toMatchObject({ costMode: 'unit', price: '32.50', qty: '24' });
  expect(byLabel('Use the last rate for item 1')).toBeNull();
  expect(host.textContent).toContain('Last rate (2026-12-18) · check');
  // Another unit: that rate is not for it.
  await click(button(/^Box$/));
  expect(byLabel('Use the last rate for item 1')).toBeNull();
});

test('anything entered on a line keeps the carton size shown on it when the sizes arrive late', async () => {
  const line = card(items[1]!, { qty: '2', price: '600', packOpen: true });
  const newer = new Map([['soap', [{ pack: 30, pieces: 60, newest: true }]]]);
  const arrive = () =>
    act(async () => render(<Harness start={[]} usual={lines()} canSee cartons={newer} />, host));
  await mount([line]);
  await arrive();
  expect(current[0]).toMatchObject({ pack: 30, price: '600' }); // read from paper, nobody saw a size
  await act(async () => render(null, host));
  await mount([line]);
  await type('Item 1 discount %', '5');
  await arrive();
  expect(current[0]).toMatchObject({ pack: 24, price: '600' });
  await act(async () => render(null, host));
  // The last rate (from another supplier) tapped under "24 pc" is the rate of 24.
  history.rows = [
    {
      billId: 'b',
      lineNo: 1,
      createdAt: '',
      businessDate: '2026-12-10',
      partyId: 'other',
      unitName: 'Box',
      unitLevel: 1,
      qty: 2,
      baseQty: 48,
      unitPricePaise: 60000,
      lineTotalPaise: 120000,
    },
  ];
  await mount([emptyCard()], lines({ item_id: 'salt' }));
  await pick(1, 'Lux Soap 100gm');
  await click(byLabel<HTMLButtonElement>('Use the last rate for item 1'));
  await arrive();
  expect(current[0]).toMatchObject({ pack: 24, price: '600.00' });
});

test('a last line with discount and GST brings both, and says so', async () => {
  await mount([emptyCard()], lines({ discount_bp: 200, gst_bp: 500 }));
  await pick(1, 'Lux Soap 100gm');
  const last = byLabel<HTMLButtonElement>('Use the last rate for item 1');
  expect(last.textContent).toContain('₹32.50 −2% +5% GST');
  await click(last);
  expect(current[0]).toMatchObject({ price: '32.50', discount: '2', gst: '5' });
});

test('never bought from this supplier: the last rate from anyone is offered with the name; changed units are not', async () => {
  const row = {
    billId: 'b',
    lineNo: 1,
    createdAt: '',
    businessDate: '2026-12-10',
    partyId: 'other',
    unitName: 'Bag',
    unitLevel: 1,
    qty: 2,
    baseQty: 2,
    unitPricePaise: 310000,
    lineTotalPaise: 620000,
  };
  history.rows = [row];
  await mount([emptyCard()], []);
  await pick(1, 'Toor Dal 30kg');
  expect(byLabel('Use the last rate for item 1').textContent).toBe(
    'Last ₹3,100.00 10 Dec 2026 · Other Traders',
  );
  await act(async () => render(null, host));
  history.rows = [{ ...row, baseQty: 60 }]; // a bag held 30 then
  await mount([emptyCard()], []);
  await pick(1, 'Toor Dal 30kg');
  expect(byLabel('Use the last rate for item 1')).toBeNull();
});

test('a role that may not see purchase prices is never offered one', async () => {
  await mount([emptyCard()], lines(), false);
  await pick(1, 'Lux Soap 100gm');
  expect(byLabel('Use the last rate for item 1')).toBeNull();
});

test('starting the next line folds only finished ones; opened by hand stays open; all open in one tap', async () => {
  await mount([
    card(items[0]!, { qty: '2', price: '6400', costMode: 'total' }),
    card(items[1]!, { qty: '', price: '30' }),
    card(items[2]!, { qty: '5', price: '20', costMode: 'unit', discount: '3' }),
  ]);
  expect([1, 2, 3].map((n) => more(n).hidden)).toEqual([false, false, false]);
  await click(button(/^\+ Add item$/));
  expect([1, 2, 3].map((n) => more(n).hidden)).toEqual([true, false, true]);
  // What a folded line holds is named on it, and its figures stay in sight.
  expect(host.querySelector('[data-testid="item-3-badge"]')!.textContent).toBe('−3%');
  expect(host.querySelector('[data-testid="item-1-amount"]')!.textContent).toContain('₹6,400.00');
  await click(more(1).closest('section')!.querySelector<HTMLElement>('.bill-row-more')!);
  expect(more(1).hidden).toBe(false);
  await click(button(/^\+ Add item$/));
  expect([1, 2, 3].map((n) => more(n).hidden)).toEqual([false, false, true]);
  await click(button(/^Fold finished items$/));
  expect(more(1).hidden).toBe(true);
  await click(button(/^Open all items$/));
  expect([1, 2, 3].map((n) => more(n).hidden)).toEqual([false, false, false]);
});

test('a line whose cost change asks for a new sale price is not folded, and says so when folded by hand', async () => {
  history.rows = [
    {
      billId: 'b',
      lineNo: 1,
      createdAt: '',
      businessDate: '2026-12-10',
      partyId: 'other',
      unitName: 'Bag',
      unitLevel: 1,
      qty: 1,
      baseQty: 1,
      unitPricePaise: 300000,
      lineTotalPaise: 300000,
    },
  ];
  await mount([card(items[0]!, { qty: '2', price: '3300', costMode: 'unit' })], []);
  expect(more(1).textContent).toContain('keep margin');
  await click(button(/^\+ Add item$/));
  expect(more(1).hidden).toBe(false);
  await click(more(1).closest('section')!.querySelector<HTMLElement>('.bill-row-more')!);
  expect(more(1).hidden).toBe(true);
  expect(host.querySelector('[data-testid="item-1-badge"]')!.textContent).toBe('cost changed');
});

test('a line whose item has no sale price stays open until one is typed; folded by hand it says so', async () => {
  unpriced = ['dal'];
  await mount([card(items[0]!, { qty: '2', price: '3300', costMode: 'unit' })], []);
  await click(button(/^\+ Add item$/));
  expect(more(1).hidden).toBe(false);
  await click(more(1).closest('section')!.querySelector<HTMLElement>('.bill-row-more')!);
  expect(more(1).hidden).toBe(true);
  expect(host.querySelector('[data-testid="item-1-badge"]')!.textContent).toBe('no sale price');
});

async function say(n: number, text: string) {
  await click(byLabel<HTMLElement>(`Speak item ${n}`));
  await act(async () => {
    rec.onresult({ results: [[{ transcript: text }]] });
    rec.onend();
  });
}

test('the mic: "toor dal 30 kg 2 3200" is 2 bags at ₹3,200, not 30', async () => {
  await mount([emptyCard()]);
  await say(1, 'Toor Dal 30 kg 2 3200');
  expect(current[0]).toMatchObject({
    item: { id: 'dal' },
    qty: '2',
    price: '3200',
    costMode: 'unit',
  });
  expect(billFromCards(current).itemsTotalPaise).toBe(640000);
});

test('the mic fills no figure it is not sure of', async () => {
  await mount([emptyCard()]);
  await say(1, 'tata salt 1 kg 50');
  expect(current[0]).toMatchObject({ item: null, qty: '', price: '', search: 'Tata Salt' });
  expect(messages.at(-1)).toContain('not sure of the quantity');
  await say(1, 'toor dal 2 carton 500');
  expect(current[0]).toMatchObject({ item: null, qty: '', search: 'Toor Dal 30kg' });
  expect(messages.at(-1)).toContain('not sure of the unit');
});

// Review findings, 23 Dec.
const enter = (label: string) =>
  act(async () => {
    byLabel(label).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
  });
test('Enter never picks another pack size: a new size stays a new name', async () => {
  await mount([emptyCard()]);
  for (const name of ['Toor Dal 0 kg', 'Toor Dal 3 kg', 'Lux Soap 10 gm', 'Lux Soap 00gm']) {
    await type('Item 1 name', name);
    await enter('Item 1 name');
    expect([name, current[0]!.item]).toEqual([name, null]);
  }
  await type('Item 1 name', 'soap lux 100 gm');
  await enter('Item 1 name');
  expect(current[0]!.item?.id).toBe('soap');
});

test('a typed total with a big cost jump keeps its line open; a typed sale price settles it', async () => {
  history.rows = [
    {
      billId: 'b',
      lineNo: 1,
      createdAt: '',
      businessDate: '2026-12-10',
      partyId: 'other',
      unitName: 'Bag',
      unitLevel: 1,
      qty: 1,
      baseQty: 1,
      unitPricePaise: 100000,
      lineTotalPaise: 100000,
    },
  ];
  await mount([card(items[0]!, { qty: '1', price: '3900', costMode: 'total' })], []);
  await act(async () => new Promise((r) => setTimeout(r, 0)));
  expect(more(1).textContent).toContain('keep margin');
  await click(button(/^\+ Add item$/));
  expect(more(1).hidden).toBe(false);
  await click(button(/^Use ₹/));
  await click(button(/^\+ Add item$/));
  expect(more(1).hidden).toBe(true);
  expect(host.querySelector('[data-testid="item-1-badge"]')!.textContent).toBe('prices');
});

test('a last line with 0% GST brings the 0%, not a blank', async () => {
  await mount([emptyCard()], lines({ gst_bp: 0 }));
  await pick(1, 'Lux Soap 100gm');
  await click(byLabel<HTMLButtonElement>('Use the last rate for item 1'));
  expect(current[0]).toMatchObject({ price: '32.50', gst: '0' });
});

// Codex, 23 Dec: on a weak signal the answers come after the next line is started.
test('a line is not folded before its sale price and last cost are known', async () => {
  loading = ['dal'];
  await mount([card(items[0]!, { qty: '2', price: '3300', costMode: 'unit' })], []);
  await click(button(/^\+ Add item$/));
  expect(more(1).hidden).toBe(false);
  await act(async () => render(null, host));

  loading = [];
  let answer!: () => void;
  history.wait = new Promise((r) => (answer = r));
  await mount([card(items[0]!, { qty: '2', price: '3300', costMode: 'unit' })], []);
  await click(button(/^\+ Add item$/));
  expect(more(1).hidden).toBe(false);
  // Folded by hand meanwhile, it does not claim a changed cost.
  expect(host.querySelector('[data-testid="item-1-badge"]')).toBeNull();
  await act(async () => {
    answer();
    await new Promise((r) => setTimeout(r, 0));
  });
  await click(button(/^\+ Add item$/));
  expect(more(1).hidden).toBe(true);
});
