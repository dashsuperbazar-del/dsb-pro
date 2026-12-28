// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { useState } from 'preact/hooks';
import { act } from 'preact/test-utils';
import type { Item } from '@dsb-pro/adapters';
import { billFromCards, emptyCard, type BillCard } from '../lib/billCards';
import type { UsualItem } from '../lib/usualItems';

vi.mock('@dsb-pro/adapters', () => ({ listItemPurchasePrices: vi.fn().mockResolvedValue([]) }));
vi.mock('./CameraScanner', () => ({
  CameraScanner: (p: { onCode: (code: string) => void }) => (
    <button type="button" onClick={() => p.onCode('8901')}>
      Fake scan
    </button>
  ),
}));
const store = vi.hoisted(() => ({ readLocalDocument: vi.fn() }));
vi.mock('../lib/billDocumentStore', () => store);
const cut = vi.hoisted(() => ({ cutOut: vi.fn() }));
vi.mock('../lib/cutOut', () => cut);
const { PurchaseBillCards } = await import('./PurchaseBillCards');

const piece = { id: 'p', name: 'Toy 20', unit1: 'Pcs' } as unknown as Item;
const carton = {
  id: 'c',
  name: 'Toy 80',
  unit1: 'Ctn',
  unit2: 'Pcs',
  conv1: 20,
} as unknown as Item;
const row = {
  itemId: 'c',
  name: 'Toy 80',
  unitLevel: 2,
  unitName: 'Pcs',
  conv1: 20,
  conv2: null,
  unitPricePaise: 13800,
  discountBp: 0,
  gstBp: null,
  lastDate: '2026-12-01',
  bills: 2,
} as UsualItem;
const unclear = (o: Partial<NonNullable<BillCard['read']>> = {}): BillCard => ({
  ...emptyCard(),
  read: { text: 'TAAY 80-00', qty: '20', price: '140', totalPaise: 280000, ...o },
});
const host = document.createElement('div');
let cards: BillCard[] = [];
const said: string[] = [];
function Harness(props: { start: BillCard[]; rows?: UsualItem[]; items?: Item[] }) {
  const [list, setList] = useState(props.start);
  cards = list;
  return (
    <PurchaseBillCards
      cards={list}
      items={props.items ?? [piece, carton]}
      onChange={setList}
      shopId="shop"
      parties={[]}
      canSeePrices
      onMessage={(m) => said.push(m)}
      usualRows={props.rows}
      photoScope="scope:"
      findBarcode={async () => ({ item: carton, unitLevel: 1 })}
    />
  );
}
const mount = (start: BillCard[], rows?: UsualItem[], items?: Item[]) =>
  act(async () => render(<Harness start={start} rows={rows} items={items} />, host));
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(text))!;
const tap = (text: string) => act(async () => button(text).click());
const type = (value: string) =>
  act(async () => {
    const el = host.querySelector<HTMLInputElement>('[aria-label="Item 1 name"]')!;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
beforeEach(() => {
  document.body.append(host);
  store.readLocalDocument.mockReset().mockResolvedValue(null);
  vi.stubGlobal(
    'webkitSpeechRecognition',
    class {
      constructor() {
        mic = this as Fake;
      }
      start() {}
      stop() {}
    },
  );
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await act(async () => render(null, host));
  host.remove();
});

test('the paper’s words and figures are shown, and the line waits for an item', async () => {
  await mount([unclear({ workedOut: true })]);
  expect(host.textContent).toContain('20 × ₹140 = ₹2,800');
  expect(host.textContent).toContain('“TAAY 80-00” · quantity worked out from the amount');
  expect(host.textContent).toContain('Name not clear');
  expect(billFromCards(cards).problems).toHaveLength(1);
});

test('an item with one unit: one tap completes the line', async () => {
  await mount([unclear()]);
  await type('Toy 2');
  await tap('Toy 20');
  expect(cards[0]).toMatchObject({ item: piece, qty: '20', price: '140' });
  expect(host.textContent).not.toContain('Name not clear');
});

test('an item with more units: no unit looks chosen until one is tapped', async () => {
  await mount([unclear()]);
  await type('Toy 8');
  await tap('Toy 80');
  expect(host.textContent).toContain('20 of what?');
  const units = [...host.querySelectorAll('.bill-card-units button')];
  expect(units.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
  expect(billFromCards(cards).problems).toHaveLength(1);
  await tap('Pcs');
  expect(cards[0]).toMatchObject({ unitLevel: 2, qty: '20', price: '140' });
  expect(host.textContent).not.toContain('of what?');
});

test('an item at nearly the same rate is offered, not chosen; its tap also settles the unit', async () => {
  await mount([unclear()], [row]);
  expect(cards[0]!.item).toBeNull();
  await tap('Toy 80 last ₹138.00 / Pcs');
  expect(cards[0]).toMatchObject({ item: carton, unitLevel: 2, qty: '20', price: '140' });
});

test('the handwriting comes from the photo on this phone; without it the line still works', async () => {
  URL.createObjectURL = vi.fn(() => 'blob:strip');
  cut.cutOut.mockResolvedValue({ url: 'blob:strip', wide: 400, tall: 50 });
  URL.revokeObjectURL = vi.fn();
  store.readLocalDocument.mockResolvedValueOnce(new Blob(['x'], { type: 'image/webp' }));
  const strip = { page: 1, top: 10, bottom: 15, left: 5, right: 60, turn: 2, doc: 'd1' };
  await mount([unclear({ strip })]);
  await vi.waitFor(() => expect(host.querySelector('.bill-read-strip')).not.toBeNull());
  expect(store.readLocalDocument).toHaveBeenCalledWith('scope:', 'd1');
  expect(cut.cutOut.mock.calls[0]![1]).toEqual({
    page: 1,
    top: 10,
    bottom: 15,
    left: 5,
    right: 60,
    turn: 2,
  });
  await act(async () => render(null, host));
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:strip');
  store.readLocalDocument.mockClear();
  await mount([unclear({ strip: { ...strip, doc: undefined } })]);
  expect(store.readLocalDocument).not.toHaveBeenCalled();
  expect(host.textContent).toContain('Name not clear');
});

const boxesHidden = () => host.querySelector<HTMLElement>('.bill-row-figs')!.hidden;
test('a corrected quantity: the same unit chip again never brings the misread one back', async () => {
  await mount([unclear()]);
  await type('Toy 8');
  await tap('Toy 80');
  expect(boxesHidden()).toBe(true);
  await tap('Pcs');
  expect(boxesHidden()).toBe(false);
  const qty = host.querySelector<HTMLInputElement>('[aria-label="Item 1 quantity"]')!;
  await act(async () => {
    qty.value = '26';
    qty.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await tap('Ctn');
  expect(boxesHidden()).toBe(false);
  expect(cards[0]).toMatchObject({ qty: '', price: '', unitLevel: 1 });
  expect(host.textContent).toContain('Enter the quantity below');
  await tap('Ctn');
  expect(cards[0]!.qty).toBe('');
});

test('figures in a unit the item does not have: the boxes open empty, with the reason', async () => {
  await mount([unclear({ qty: '2', price: '1400', otherUnit: true })]);
  await type('Toy 2');
  await tap('Toy 20');
  expect(cards[0]).toMatchObject({ item: piece, qty: '', price: '' });
  expect(boxesHidden()).toBe(false);
  expect(host.textContent).toContain('may count in another unit');
});

test('a short delivery is written on the line', async () => {
  await mount([unclear({ qty: '18', billed: '20' })]);
  expect(host.textContent).toContain('billed 20, received 18 × ₹140 = ₹2,800');
});

// Second review, 24 Dec: speaking and scanning on a line of the paper.
type Fake = { onresult?: (e: unknown) => void; onend?: () => void };
let mic: Fake;
async function speak(text: string) {
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[aria-label="Speak item 1"]')!.click(),
  );
  await act(async () => {
    mic.onresult!({ results: [[{ transcript: text }]] });
    mic.onend?.();
  });
}
test('the name said with figures but no unit: the unit is asked for, never guessed', async () => {
  await mount([unclear()]);
  await speak('toy 80 20 140');
  expect(cards).toHaveLength(1);
  expect(cards[0]).toMatchObject({ item: carton, qty: '', price: '' });
  expect(billFromCards(cards).itemsTotalPaise).toBe(0);
  await tap('Pcs');
  expect(cards[0]).toMatchObject({ unitLevel: 2, qty: '20', price: '140' });
  expect(billFromCards(cards).itemsTotalPaise).toBe(280000);
});
test('speaking or scanning on a line waiting for its unit stays on that line', async () => {
  await mount([unclear()]);
  await speak('toy 80');
  expect(cards[0]).toMatchObject({ item: carton, qty: '' });
  await speak('toy 80 20 pcs 140');
  expect(cards).toHaveLength(1);
  expect(cards[0]).toMatchObject({ unitLevel: 2, qty: '20', price: '140' });

  await act(async () => render(null, host));
  await mount([unclear()]);
  await speak('toy 80');
  await act(async () => {
    button('Fake scan').click();
    await new Promise((r) => setTimeout(r, 0));
  });
  expect(cards).toHaveLength(1);
  expect(cards[0]).toMatchObject({ item: carton, qty: '' });
});
test('Enter in the name box while the unit is asked for goes to the unit, not to a hidden box', async () => {
  await mount([unclear()]);
  await speak('toy 80');
  await act(async () => {
    host
      .querySelector('[aria-label="Item 1 name"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  expect(document.activeElement!.closest('.bill-card-units')).not.toBeNull();
});

// Third review, 24 Dec.
const bigs = ['Teddy Big', 'Teddy Small'].map((name) => ({ id: name, name, unit1: 'Pcs' }) as Item);
test('two items match the name said with other figures: the misread ones never go on the one tapped', async () => {
  await mount([unclear()], undefined, bigs);
  await speak('teddy 26 140');
  expect(said.at(-1)).toContain('2 items match');
  expect(said.at(-1)).toContain('then type the quantity and rate');
  await tap('Teddy Big');
  expect(cards[0]).toMatchObject({ item: bigs[0], qty: '', price: '' });
  expect(host.querySelector('.bill-read')!.textContent).toContain('You said other figures');
  expect(billFromCards(cards).itemsTotalPaise).toBe(0);
});
test('two items match the bare name: the paper’s figures go on the one tapped', async () => {
  await mount([unclear()], undefined, bigs);
  await speak('teddy');
  await tap('Teddy Big');
  expect(cards[0]).toMatchObject({ item: bigs[0], qty: '20', price: '140' });
});
test('the unit is asked for the quantity said, not the one on the paper', async () => {
  await mount([unclear()]);
  await speak('toy 80 26 140');
  expect(host.querySelector('.bill-read')!.textContent).toContain('26 of what?');
  await tap('Pcs');
  expect(cards[0]).toMatchObject({ unitLevel: 2, qty: '26', price: '140' });
});
test('Enter in a rate goes to the next line’s unit when that is what it waits for', async () => {
  await mount([
    { ...emptyCard(), item: piece, search: 'Toy 20', qty: '2', price: '10' },
    { ...unclear(), item: carton, search: 'Toy 80' },
  ]);
  await act(async () => {
    host
      .querySelector('[data-field="price"]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  const at = document.activeElement!;
  expect(at.closest('.bill-card-units')).not.toBeNull();
  expect(at.closest('[data-card]')!.getAttribute('data-card')).toBe(cards[1]!.key);
});

test('a likely item says which carton its last rate was for', async () => {
  await mount(
    [unclear({ text: 'Toy 80' })],
    [{ ...row, unitLevel: 1, unitName: 'Ctn', conv1: 144 }],
  );
  expect(button('Toy 80').textContent).toContain('last ₹138.00 / Ctn of 144');
});

// Owner, 28 Dec: "10 pkt 50kg each, you typed 500 kg directly"; "able to read items but unable to add them as items".
const packs = {
  text: 'DESI CHNA 10 pkt 55.50/kg',
  qty: '10',
  price: '2775',
  totalPaise: 2775000,
  otherUnit: true,
  pack: { size: 50, unit: 'Kg' },
  name: 'DESI CHNA',
};
test('a name not read for sure is one tap away from its item, and the packs of the paper go on the line', async () => {
  const chana = {
    id: 'ch', name: 'Desi Chna Big', unit1: 'Bag', unit2: 'Kg', conv1: 30,
  } as unknown as Item; // prettier-ignore
  await mount([unclear(packs)], undefined, [piece, carton, chana]);
  expect(host.textContent).toContain('10 × ₹2775');
  expect(host.textContent).toContain('50 Kg in each');
  expect(cards[0]!.item).toBeNull();
  await tap('Find or add “DESI CHNA”');
  await tap('Desi Chna Big');
  expect(cards[0]).toMatchObject({ qty: '10', price: '2775', unitLevel: 1, pack: 50 });
  expect(billFromCards(cards).lines).toHaveLength(1);
});
test('a new item from such a line opens with the pack and what it holds', async () => {
  const made: unknown[] = [];
  await act(async () =>
    render(
      <PurchaseBillCards
        cards={[unclear(packs)].map((c) => ({ ...c, search: 'Desi Chana' }))}
        items={[piece]}
        onChange={() => undefined}
        shopId="shop"
        parties={[]}
        canSeePrices
        onMessage={() => undefined}
        photoScope="scope:"
        findBarcode={async () => null}
        onCreateItem={async (i: unknown) => {
          made.push(i);
          return null as never;
        }}
      />,
      host,
    ),
  );
  await tap('+ Create');
  const field = (k: string) => host.querySelector<HTMLInputElement>(`[data-field="${k}"]`)!.value;
  expect([field('unit1'), field('unit2'), field('conv1')]).toEqual(['Pkt', 'Kg', '50']);
});
