// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { useState } from 'preact/hooks';
import { act } from 'preact/test-utils';
import type { Item, ItemChanges, ItemEdit } from '@dsb-pro/adapters';
import { PurchaseBillCards } from './PurchaseBillCards';
import {
  billFromCards,
  cardDrafts,
  askItemAgain,
  emptyCard,
  type BillCard,
  type BillCardDraft,
} from '../lib/billCards';
import { ITEM_FIELD_LABELS, ITEM_UNITS_HINT, type NewItemFields } from '../lib/newItem';

vi.mock('@dsb-pro/adapters', () => ({ listItemPurchasePrices: vi.fn().mockResolvedValue([]) }));
// jsdom has no camera: a stand-in scanner reports whatever code the test sets.
const scan = vi.hoisted(() => ({ code: '' }));
vi.mock('./CameraScanner', () => ({
  CameraScanner: (p: { onCode: (code: string) => void }) => (
    <button type="button" class="fake-scan" onClick={() => p.onCode(scan.code)}>
      scan
    </button>
  ),
}));

const items = [
  { id: 'a', name: 'Item A', unit1: 'piece' },
  { id: 'c', name: 'Item C', unit1: 'box', unit2: 'pack', conv1: 12 },
] as unknown as Item[];
const host = document.createElement('div');
let current: BillCard[] = [];

function Harness(props: {
  start: BillCard[];
  onMessage?: (m: string) => void;
  findBarcode?: (code: string) => Promise<{ item: Item; unitLevel: 1 | 2 | 3 } | null>;
  onCreateItem?: (fields: NewItemFields, clientId: string) => Promise<Item>;
  onEditItem?: (
    item: Item,
    changes: ItemChanges,
    newId: string,
    relabel: boolean,
  ) => Promise<ItemEdit>;
  disabled?: boolean;
}) {
  const [cards, setCards] = useState(props.start);
  const [list, setList] = useState(items);
  current = cards;
  const create = props.onCreateItem;
  return (
    <PurchaseBillCards
      cards={cards}
      items={list}
      onCreateItem={
        create &&
        (async (fields, clientId) => {
          // The screen refreshes its item list after a create; the harness does the same.
          const item = await create(fields, clientId);
          setList((l) => [...l, item]);
          return item;
        })
      }
      onChange={setCards}
      shopId="shop"
      parties={[]}
      canSeePrices
      onMessage={props.onMessage ?? (() => {})}
      findBarcode={props.findBarcode}
      onEditItem={props.onEditItem}
      disabled={props.disabled}
    />
  );
}
const q = <T extends Element = HTMLElement>(sel: string) => host.querySelector<T>(sel)!;
const byLabel = <T extends Element = HTMLInputElement>(label: string) =>
  q<T>(`[aria-label="${label}"]`);
const button = (text: string, root: ParentNode = host) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === text)!;
async function type(label: string, value: string) {
  await act(async () => {
    const el = byLabel(label);
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
// One macrotask after the click lets an async handler (an item create) settle inside act.
const click = (b: HTMLElement) =>
  act(async () => {
    b.click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
async function mount(
  start: BillCard[] = [emptyCard()],
  onCreateItem?: (fields: NewItemFields, clientId: string) => Promise<Item>,
) {
  await act(async () => render(<Harness start={start} onCreateItem={onCreateItem} />, host));
}

beforeEach(() => {
  document.body.append(host);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(async () => {
  await act(async () => render(null, host));
  host.remove();
  vi.restoreAllMocks();
});

test('items are rows: + Add item appends an empty row and focuses its item name', async () => {
  await mount();
  expect(host.querySelectorAll('section[aria-label^="Item "]')).toHaveLength(1);
  expect(host.textContent).not.toMatch(/\bline\b/i);
  await click(button('+ Add item'));
  expect(host.querySelectorAll('section[aria-label^="Item "]')).toHaveLength(2);
  expect(document.activeElement).toBe(byLabel('Item 2 name'));
  await click(button('+ Add item'));
  expect(current).toHaveLength(3);
});

test('typing shows matching items to tap; unit buttons carry the real unit names', async () => {
  await mount();
  await type('Item 1 name', 'item');
  const matches = byLabel<HTMLElement>('Matches for item 1');
  expect([...matches.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
    'Item A',
    'Item C',
  ]);
  await click(button('Item C', matches));
  expect(host.querySelector('[aria-label="Matches for item 1"]')).toBeNull();
  const units = byLabel<HTMLElement>('Item 1 purchased in');
  expect([...units.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['box', 'pack']);
  expect(button('box', units).getAttribute('aria-pressed')).toBe('true');
  await click(button('pack', units));
  expect(button('pack', units).getAttribute('aria-pressed')).toBe('true');
  expect(current[0]).toMatchObject({ unitLevel: 2, item: { id: 'c' } });
  expect(host.textContent).toContain('Qty · pack');
  // Changing the name drops the chosen item, so a card can never post an item it no longer shows.
  await type('Item 1 name', 'Item');
  expect(current[0]).toMatchObject({ item: null, unitLevel: 1 });
});

test('per unit and total: the amount updates live; a total that does not divide evenly stands', async () => {
  await mount();
  await type('Item 1 name', 'Item A');
  await click(button('Item A', byLabel<HTMLElement>('Matches for item 1')));
  await type('Item 1 quantity', '3');
  expect(q('[data-testid="item-1-amount"]').textContent).toBe('Enter the cost per unit.');
  await type('Item 1 rate ₹', '0.07');
  expect(q('[data-testid="item-1-amount"]').textContent).toBe('Amount ₹0.21');
  await click(button('Total'));
  expect(byLabel('Item 1 total ₹').value).toBe('0.21');
  await type('Item 1 total ₹', '100');
  expect(q('[data-testid="cost-derivation"]').textContent).toContain(
    '≈ ₹33.33 per piece · ₹0.01 goes to rounding',
  );
  expect(q('[data-testid="item-1-amount"]').textContent).toBe('Amount ₹100.00');
  expect(billFromCards(current)).toMatchObject({
    itemsTotalPaise: 10000,
    lines: [{ qty: '3', unitPricePaise: 3333, unitLevel: 1, wantPaise: 10000 }],
  });
  // Too far from any whole-paise rate (0.4 paise each): refused as before.
  await type('Item 1 quantity', '1000');
  await type('Item 1 total ₹', '4');
  expect(q('[data-testid="cost-derivation"]').textContent).toContain('cannot be stored exactly');
  expect(billFromCards(current).lines).toEqual([]);
});

test('× removes that card only; a filled card asks first', async () => {
  const filled: BillCard = {
    ...emptyCard(),
    item: items[0]!,
    search: 'Item A',
    qty: '1',
    price: '5',
  };
  await mount([emptyCard(), filled, { ...filled, key: 'other', qty: '2' }]);
  await click(byLabel<HTMLElement>('Remove item 1'));
  expect(window.confirm).not.toHaveBeenCalled();
  expect(current.map((c) => c.qty)).toEqual(['1', '2']);
  vi.mocked(window.confirm).mockReturnValueOnce(false);
  await click(byLabel<HTMLElement>('Remove item 1'));
  expect(current).toHaveLength(2);
  await click(byLabel<HTMLElement>('Remove item 1'));
  expect(current.map((c) => c.qty)).toEqual(['2']);
  expect(host.querySelectorAll('section[aria-label^="Item "]')).toHaveLength(1);
});

test('Speak fills only its own card, and only when exactly one item matches', async () => {
  let rec!: { onresult: (e: unknown) => void; onend: () => void };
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
  const messages: string[] = [];
  const done: BillCard = {
    ...emptyCard(),
    item: items[0]!,
    search: 'Item A',
    qty: '1',
    price: '5',
  };
  await act(async () =>
    render(<Harness start={[done, emptyCard()]} onMessage={(m) => messages.push(m)} />, host),
  );
  async function say(text: string) {
    await click(byLabel<HTMLElement>('Speak item 2'));
    await act(async () => {
      rec.onresult({ results: [[{ transcript: text }]] });
      rec.onend();
    });
  }
  await say('item 3');
  expect(current[1]).toMatchObject({ item: null, search: 'Item', qty: '' });
  expect(messages.at(-1)).toContain('2 items match');
  await say('item c 6 pack 20');
  expect(current[1]).toMatchObject({
    item: { id: 'c' },
    unitLevel: 2,
    qty: '6',
    price: '20',
    costMode: 'unit',
  });
  expect(current[0]).toEqual(done);
  expect(billFromCards(current).itemsTotalPaise).toBe(500 + 12000);
  // Speaking on a filled card never overwrites it: the heard item goes on a new card.
  await say('item a 2 3');
  expect(current).toHaveLength(3);
  expect(current[1]).toMatchObject({ item: { id: 'c' }, qty: '6' });
  expect(current[2]).toMatchObject({ item: { id: 'a' }, qty: '2', price: '3' });
  vi.unstubAllGlobals();
});

test('price history opens per card on request only', async () => {
  const filled: BillCard = { ...emptyCard(), item: items[0]!, search: 'Item A' };
  await mount([filled]);
  const peek = button('Past prices for Item A');
  expect(peek.getAttribute('aria-expanded')).toBe('false');
  await click(peek);
  expect(peek.getAttribute('aria-expanded')).toBe('true');
});

test('picking another item or unit clears qty, rate and cost mode', async () => {
  const filled: BillCard = {
    ...emptyCard(),
    item: items[1]!,
    search: 'Item C',
    unitLevel: 2,
    qty: '2',
    price: '1800',
    costMode: 'total',
  };
  await mount([filled]);
  await click(button('box', byLabel<HTMLElement>('Item 1 purchased in')));
  expect(current[0]).toMatchObject({ unitLevel: 1, qty: '', price: '', costMode: 'unit' });
  await type('Item 1 quantity', '2');
  await type('Item 1 rate ₹', '9');
  await type('Item 1 name', 'Item A');
  expect(current[0]).toMatchObject({ item: null, qty: '', price: '', costMode: 'unit' });
  await type('Item 1 quantity', '2');
  await click(button('Item A', byLabel<HTMLElement>('Matches for item 1')));
  expect(current[0]).toMatchObject({ item: { id: 'a' }, qty: '2' });
});

test('a scan fills an untouched card; on a filled card it opens a new card', async () => {
  const messages: string[] = [];
  const findBarcode = vi.fn(async (code: string) =>
    code === 'C3' ? { item: items[1]!, unitLevel: 2 as const } : null,
  );
  const filled: BillCard = {
    ...emptyCard(),
    item: items[0]!,
    search: 'Item A',
    qty: '2',
    price: '18',
  };
  await act(async () =>
    render(
      <Harness
        start={[filled, { ...emptyCard(), search: 'ite' }]}
        onMessage={(m) => messages.push(m)}
        findBarcode={findBarcode}
      />,
      host,
    ),
  );
  scan.code = 'C3';
  await click(host.querySelectorAll<HTMLElement>('.fake-scan')[1]!);
  expect(current).toHaveLength(2);
  expect(current[1]).toMatchObject({ item: { id: 'c' }, unitLevel: 2, qty: '', price: '' });
  await click(host.querySelectorAll<HTMLElement>('.fake-scan')[0]!);
  expect(current).toHaveLength(3);
  expect(current[0]).toEqual(filled);
  expect(current[2]).toMatchObject({ item: { id: 'c' }, unitLevel: 2, qty: '', price: '' });
  expect(messages.at(-1)).toContain('Scanned Item C into item 3');
});

test('a scan that finishes after its card was removed changes nothing', async () => {
  const messages: string[] = [];
  let answer!: (v: { item: Item; unitLevel: 1 | 2 | 3 }) => void;
  const findBarcode = () => new Promise<{ item: Item; unitLevel: 1 | 2 | 3 }>((r) => (answer = r));
  await act(async () =>
    render(
      <Harness
        start={[emptyCard(), emptyCard()]}
        onMessage={(m) => messages.push(m)}
        findBarcode={findBarcode}
      />,
      host,
    ),
  );
  await click(host.querySelectorAll<HTMLElement>('.fake-scan')[0]!);
  await click(byLabel<HTMLElement>('Remove item 1'));
  await act(async () => answer({ item: items[0]!, unitLevel: 1 }));
  expect(current).toHaveLength(1);
  expect(current[0]!.item).toBeNull();
  expect(messages.join(' ')).not.toContain('Scanned');
});

const created = (fields: Partial<NewItemFields> & { name: string; unit1: string }): Item =>
  ({
    id: 'new',
    name: fields.name,
    sku: null,
    unit1: fields.unit1,
    unit2: fields.unit2 || null,
    unit3: fields.unit3 || null,
    conv1: fields.conv1 ? Number(fields.conv1) : null,
    conv2: fields.conv2 ? Number(fields.conv2) : null,
  }) as unknown as Item;
const alertIn = (label: string) =>
  byLabel<HTMLElement>(label).querySelector('[role="alert"]')?.textContent ?? '';

test('+ Create appears only for a name no item has; it opens a labelled form prefilled with that name', async () => {
  const create = vi.fn(async (f: NewItemFields) => created(f));
  await mount([emptyCard()], create);
  await type('Item 1 name', 'item a');
  // An existing name (any case) is chosen, never created again.
  expect(host.textContent).not.toContain('+ Create');
  await type('Item 1 name', 'Item');
  expect(button('+ Create “Item”')).toBeTruthy();
  await type('Item 1 name', 'Basmati 5kg ');
  await click(button('+ Create “Basmati 5kg”'));
  const form = byLabel<HTMLElement>('New item for item 1');
  expect(byLabel('Item 1 new item name').value).toBe('Basmati 5kg');
  for (const label of [
    'Item 1 big unit',
    'Item 1 small unit',
    'Item 1 small units per big',
    'Item 1 piece unit',
    'Item 1 pieces per small',
  ])
    expect(form.contains(byLabel(label))).toBe(true);
  // The visible labels and hint are the Add item form's own wording: level 1 is the BIG unit.
  const labels = [...form.querySelectorAll('label')].map((l) =>
    l.childNodes[0]!.textContent!.trim(),
  );
  expect(labels).toEqual(Object.values(ITEM_FIELD_LABELS));
  expect(form.textContent).toContain(ITEM_UNITS_HINT);
  // Unit fields suggest the shop's learned units (box, pack and piece come from its items).
  const list = byLabel('Item 1 big unit').getAttribute('list')!;
  const options = [...document.getElementById(list)!.querySelectorAll('option')].map(
    (o) => o.value,
  );
  expect(options.slice(0, 3)).toEqual(['box', 'pack', 'piece']);
  expect(byLabel('Item 1 small unit').getAttribute('list')).toBe(list);
  expect(byLabel('Item 1 piece unit').getAttribute('list')).toBe(list);
  expect(create).not.toHaveBeenCalled();
  // Nothing is created by typing; the card is still started and cannot post.
  expect(billFromCards(current).problems).toEqual([{ index: 0, message: 'Choose the item.' }]);
});

test('Save creates the item with the typed fields, selects it with qty and cost empty, and other cards find it', async () => {
  const create = vi.fn(async (f: NewItemFields) => created(f));
  await mount([emptyCard(), emptyCard()], create);
  await type('Item 1 quantity', '7');
  await type('Item 1 name', 'Basmati 5kg');
  await click(button('+ Create “Basmati 5kg”'));
  await type('Item 1 big unit', 'bag');
  await type('Item 1 small unit', 'pkt');
  await type('Item 1 small units per big', '10');
  await click(button('Save item'));
  expect(create).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith(
    {
      name: 'Basmati 5kg',
      unit1: 'bag',
      unit2: 'pkt',
      conv1: '10',
      unit3: '',
      conv2: '',
    },
    expect.any(String),
  );
  expect(current[0]).toMatchObject({
    item: { id: 'new', name: 'Basmati 5kg' },
    search: 'Basmati 5kg',
    unitLevel: 1,
    qty: '',
    price: '',
    costMode: 'unit',
  });
  expect(host.querySelector('[aria-label="New item for item 1"]')).toBeNull();
  const units = byLabel<HTMLElement>('Item 1 purchased in');
  expect([...units.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['bag', 'pkt']);
  await type('Item 2 name', 'basmati');
  const matches = byLabel<HTMLElement>('Matches for item 2');
  expect([...matches.querySelectorAll('button')].map((b) => b.textContent)).toContain(
    'Basmati 5kg',
  );
  await type('Item 2 name', 'basmati 5KG');
  expect(host.textContent).not.toContain('+ Create');
});

test('rows in the new-item state say "Not added yet"; Save all new items appears from two such rows, keeps qty and cost, creates each once', async () => {
  const create = vi.fn(async (f: NewItemFields) => ({ ...created(f), id: `id-${f.name}` }) as Item);
  const messages: string[] = [];
  await act(async () =>
    render(
      <Harness
        start={[emptyCard(), emptyCard(), emptyCard()]}
        onCreateItem={create}
        onMessage={(m) => messages.push(m)}
      />,
      host,
    ),
  );
  // Blank rows show a dash, not a number.
  expect(host.querySelector('.bill-row-no')!.textContent).toBe('—');
  const open = async (n: number, name: string, unit: string, qty: string, price: string) => {
    await type(`Item ${n} name`, name);
    await click(button(`+ Create “${name}”`));
    if (unit) await type(`Item ${n} big unit`, unit);
    await type(`Item ${n} quantity`, qty);
    await type(`Item ${n} rate ₹`, price);
  };
  await open(1, 'Alpha', 'kg', '3', '10');
  expect(host.textContent).toContain('Not added yet — tap Save item');
  expect(host.textContent).not.toContain('Save all new items');
  await open(2, 'Beta', '', '2', '5'); // no big unit: stays open with its error
  await open(3, 'Gamma', 'box', '1', '7');
  expect(host.querySelectorAll('[data-testid="not-added-badge"]').length).toBe(3);
  expect(host.querySelector('.bill-card-pending')).toBeTruthy();
  expect(button('Save all new items (3)')).toBeTruthy();
  // Pressing it twice quickly still creates each valid item once.
  await act(async () => {
    button('Save all new items (3)').click();
    await new Promise((r) => setTimeout(r, 0));
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 250));
  });
  expect(create.mock.calls.map((c) => c[0].name)).toEqual(['Alpha', 'Gamma']);
  expect(current[0]).toMatchObject({ item: { id: 'id-Alpha' }, qty: '3', price: '10' });
  expect(current[2]).toMatchObject({ item: { id: 'id-Gamma' }, qty: '1', price: '7' });
  // The failed row stays open with its own error and its figures.
  expect(current[1]).toMatchObject({ item: null, qty: '2', price: '5' });
  expect(alertIn('New item for item 2')).toContain('Enter the big unit.');
  expect(messages.at(-1)).toContain('2 new items saved; 1 needs a look');
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
  expect(host.textContent).not.toContain('Save all new items');
  expect(create).toHaveBeenCalledTimes(2);
});

test('Save all uses an item that now has the same name instead of creating it', async () => {
  const create = vi.fn(async (f: NewItemFields) => created(f));
  await mount([emptyCard(), emptyCard()], create);
  for (const n of [1, 2]) {
    await type(`Item ${n} name`, 'Dup');
    await click(button('+ Create “Dup”'));
    await type(`Item ${n} big unit`, 'kg');
    await type(`Item ${n} quantity`, String(n));
    await type(`Item ${n} rate ₹`, '4');
  }
  await click(button('Save all new items (2)'));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 250));
  });
  expect(create).toHaveBeenCalledTimes(1);
  expect(current.map((c) => c.item?.name)).toEqual(['Dup', 'Dup']);
  expect(current.map((c) => c.qty)).toEqual(['1', '2']);
});

test('the card new-item form has presets, a live example and a folded piece unit that keeps its values', async () => {
  const create = vi.fn(async (f: NewItemFields) => created(f));
  await mount([emptyCard()], create);
  await type('Item 1 name', 'Sugar');
  await click(button('+ Create “Sugar”'));
  const form = byLabel<HTMLElement>('New item for item 1');
  const piece = form.querySelector<HTMLElement>('[id^="piece-"]')!;
  expect(piece.hidden).toBe(true);
  expect(button('Add a piece unit', form)).toBeTruthy();
  await click(button('Kg / Gms', form));
  expect(byLabel('Item 1 big unit').value).toBe('Kg');
  expect(byLabel('Item 1 small units per big').value).toBe('1000');
  expect(form.querySelector('[data-testid="unit-example"]')!.textContent).toContain(
    '1 Kg = 1000 Gms',
  );
  // typing a piece unit opens the fold; folding keeps the values and summarises them
  await type('Item 1 piece unit', 'pcs');
  expect(piece.hidden).toBe(false);
  await type('Item 1 pieces per small', '4');
  await click(button('Hide piece unit', form));
  expect(piece.hidden).toBe(true);
  expect(form.querySelector('[data-testid="piece-summary"]')!.textContent).toContain(
    'pcs, 4 per Gms',
  );
  await click(button('Save item', form));
  expect(create).toHaveBeenCalledWith(
    expect.objectContaining({
      name: 'Sugar',
      unit1: 'Kg',
      unit2: 'Gms',
      conv1: '1000',
      unit3: 'pcs',
      conv2: '4',
    }),
    expect.any(String),
  );
});

test('Save all never adopts a same-named item that has other units', async () => {
  const create = vi.fn(async (f: NewItemFields) => created(f));
  await mount([emptyCard(), emptyCard()], create);
  for (const [n, unit] of [
    [1, 'kg'],
    [2, 'bag'],
  ] as const) {
    await type(`Item ${n} name`, 'Dup');
    await click(button('+ Create “Dup”'));
    await type(`Item ${n} big unit`, unit);
    await type(`Item ${n} quantity`, '1');
    await type(`Item ${n} rate ₹`, '4');
  }
  await click(button('Save all new items (2)'));
  await act(async () => {
    await new Promise((r) => setTimeout(r, 250));
  });
  expect(create).toHaveBeenCalledTimes(1);
  expect(current[0]!.item?.name).toBe('Dup');
  expect(current[1]!.item).toBeNull();
  expect(alertIn('New item for item 2')).toContain('already exists with other units');
});

test('offline, the card says the item was not created and keeps the form; nothing is sent', async () => {
  const create = vi.fn(async (f: NewItemFields) => created(f));
  await mount([emptyCard()], create);
  await type('Item 1 name', 'Jaggery');
  await click(button('+ Create “Jaggery”'));
  await type('Item 1 big unit', 'kg');
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await click(button('Save item'));
  expect(alertIn('Item 1')).toContain('not created');
  expect(create).not.toHaveBeenCalled();
  expect(byLabel('Item 1 big unit').value).toBe('kg');
  expect(current[0]).toMatchObject({ item: null, search: 'Jaggery' });
});

test('a failed create shows its error in the card, keeps every typed value, and a retry reuses its identity', async () => {
  const create = vi.fn<(f: NewItemFields, clientId: string) => Promise<Item>>(async () => {
    throw new Error("Something didn't save. Please try again in a moment.");
  });
  await mount([emptyCard()], create);
  await type('Item 1 name', 'Ghee 1L');
  await click(button('+ Create “Ghee 1L”'));
  await type('Item 1 big unit', 'ctn');
  await type('Item 1 small unit', 'tin');
  await type('Item 1 small units per big', '12');
  await click(button('Save item'));
  expect(alertIn('Item 1')).toContain("Something didn't save");
  expect(byLabel('Item 1 big unit').value).toBe('ctn');
  expect(byLabel('Item 1 small unit').value).toBe('tin');
  expect(byLabel('Item 1 small units per big').value).toBe('12');
  expect(byLabel('Item 1 new item name').value).toBe('Ghee 1L');
  expect(current[0]).toMatchObject({ item: null, search: 'Ghee 1L' });
  expect(billFromCards(current).problems).toEqual([{ index: 0, message: 'Choose the item.' }]);
  // The first attempt may have been saved: its fields are locked, so a retry can only send the same item.
  for (const label of ['new item name', 'big unit', 'small unit', 'small units per big'])
    expect(byLabel(`Item 1 ${label}`).readOnly).toBe(true);
  expect(alertIn('Item 1')).toContain('Cancel to change them');
  create.mockImplementationOnce(async (f) => created(f));
  await click(button('Save item'));
  expect(create).toHaveBeenCalledTimes(2);
  expect(create.mock.calls[1]).toEqual(create.mock.calls[0]);
  expect(current[0]).toMatchObject({ item: { name: 'Ghee 1L' } });
});

test('Cancel after a failed create unlocks a fresh form with a new identity', async () => {
  const create = vi.fn<(f: NewItemFields, clientId: string) => Promise<Item>>(async () => {
    throw new Error("Something didn't save. Please try again in a moment.");
  });
  await mount([emptyCard()], create);
  await type('Item 1 name', 'Ghee 1L');
  await click(button('+ Create “Ghee 1L”'));
  await type('Item 1 big unit', 'ctn');
  await click(button('Save item'));
  expect(byLabel('Item 1 big unit').readOnly).toBe(true);
  await click(button('Cancel'));
  await click(button('+ Create “Ghee 1L”'));
  expect(byLabel('Item 1 big unit').readOnly).toBe(false);
  await type('Item 1 big unit', 'tin');
  await click(button('Save item'));
  expect(create).toHaveBeenCalledTimes(2);
  expect(create.mock.calls[1]![1]).not.toBe(create.mock.calls[0]![1]);
  expect(create.mock.calls[1]![0]).toMatchObject({ unit1: 'tin' });
});

test('the unit rules are checked in plain words before anything is sent', async () => {
  const create = vi.fn(async (f: NewItemFields) => created(f));
  await mount([emptyCard()], create);
  await type('Item 1 name', 'Oil 1L');
  await click(button('+ Create “Oil 1L”'));
  await type('Item 1 big unit', 'ctn');
  await type('Item 1 small unit', 'jar');
  await click(button('Save item'));
  expect(alertIn('Item 1')).toBe('Enter how many small units make one big unit (more than zero).');
  await type('Item 1 small units per big', '0');
  await click(button('Save item'));
  expect(alertIn('Item 1')).toContain('more than zero');
  await type('Item 1 small units per big', '12');
  await type('Item 1 piece unit', 'pouch');
  await click(button('Save item'));
  expect(alertIn('Item 1')).toBe('Enter how many pieces make one small unit (more than zero).');
  await type('Item 1 piece unit', '');
  await type('Item 1 small unit', '');
  await click(button('Save item'));
  expect(alertIn('Item 1')).toBe('Enter the small unit, or clear small units per big.');
  expect(create).not.toHaveBeenCalled();
  await type('Item 1 small unit', ' jar ');
  await click(button('Save item'));
  expect(create).toHaveBeenCalledTimes(1);
  expect(current[0]).toMatchObject({ item: { name: 'Oil 1L', unit2: 'jar' } });
});

test('a create that finishes after its card was removed puts nothing on the bill', async () => {
  let finish!: (item: Item) => void;
  const create = vi.fn(
    () =>
      new Promise<Item>((resolve) => {
        finish = resolve;
      }),
  );
  const onMessage = vi.fn();
  await act(async () =>
    render(
      <Harness start={[emptyCard(), emptyCard()]} onCreateItem={create} onMessage={onMessage} />,
      host,
    ),
  );
  await type('Item 1 name', 'Poha');
  await click(button('+ Create “Poha”'));
  await type('Item 1 big unit', 'kg');
  await click(button('Save item'));
  await click(byLabel<HTMLElement>('Remove item 1'));
  await act(async () => {
    finish(created({ name: 'Poha', unit1: 'kg' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(current).toHaveLength(1);
  expect(current[0]!.item).toBeNull();
  expect(onMessage).toHaveBeenLastCalledWith(expect.stringContaining('card was removed'));
});

test('two cards cannot create the same name at once', async () => {
  let finish!: (item: Item) => void;
  const create = vi.fn(
    () =>
      new Promise<Item>((resolve) => {
        finish = resolve;
      }),
  );
  await mount([emptyCard(), emptyCard()], create);
  for (const n of [1, 2]) {
    await type(`Item ${n} name`, n === 1 ? 'Rava' : ' rava ');
    await click(button(n === 1 ? '+ Create “Rava”' : '+ Create “rava”'));
    await type(`Item ${n} big unit`, 'kg');
  }
  await click(button('Save item', byLabel<HTMLElement>('Item 1')));
  await click(button('Save item', byLabel<HTMLElement>('Item 2')));
  expect(create).toHaveBeenCalledTimes(1);
  expect(alertIn('Item 2')).toContain('already being created');
  await act(async () => {
    finish(created({ name: 'Rava', unit1: 'kg' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(current[0]).toMatchObject({ item: { name: 'Rava' } });
  expect(current[1]!.item).toBeNull();
});

test('while its create runs the card name is locked; a create finishing on a locked bill only reports', async () => {
  let finish!: (item: Item) => void;
  const create = vi.fn(
    () =>
      new Promise<Item>((resolve) => {
        finish = resolve;
      }),
  );
  const onMessage = vi.fn();
  const start = [emptyCard()];
  const view = (disabled: boolean) => (
    <Harness start={start} onCreateItem={create} onMessage={onMessage} disabled={disabled} />
  );
  await act(async () => render(view(false), host));
  await type('Item 1 name', 'Suji');
  await click(button('+ Create “Suji”'));
  await type('Item 1 big unit', 'kg');
  await click(button('Save item'));
  expect(byLabel('Item 1 name').disabled).toBe(true);
  // The bill is posted (locked) before the create answers.
  await act(async () => render(view(true), host));
  await act(async () => {
    finish(created({ name: 'Suji', unit1: 'kg' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(current[0]).toMatchObject({ item: null, search: 'Suji' });
  expect(onMessage).toHaveBeenLastCalledWith(expect.stringContaining('bill is locked'));
});

test('a missing name or base unit, a negative conversion, or a name that now exists is refused in the card', async () => {
  const create = vi.fn(async (f: NewItemFields) => created(f));
  await mount([emptyCard()], create);
  await type('Item 1 name', 'Tea 250g');
  await click(button('+ Create “Tea 250g”'));
  await click(button('Save item'));
  expect(alertIn('Item 1')).toContain('big unit');
  await type('Item 1 big unit', 'pkt');
  await type('Item 1 small units per big', '-1');
  await click(button('Save item'));
  expect(alertIn('Item 1')).toContain('Small units per big');
  await type('Item 1 small units per big', '');
  await type('Item 1 new item name', ' ');
  await click(button('Save item'));
  expect(alertIn('Item 1')).toContain('item name');
  await type('Item 1 new item name', 'item c');
  await click(button('Save item'));
  expect(alertIn('Item 1')).toContain('already exists');
  expect(create).not.toHaveBeenCalled();
  expect(byLabel('Item 1 big unit').value).toBe('pkt');
  // Cancel closes the form and keeps the typed name; the card still cannot post.
  await click(button('Cancel'));
  expect(host.querySelector('[aria-label="New item for item 1"]')).toBeNull();
  expect(current[0]).toMatchObject({ item: null, search: 'Tea 250g' });
  expect(billFromCards(current).problems).toHaveLength(1);
});

test('Save twice while the first create is still running creates one item', async () => {
  let finish!: (item: Item) => void;
  const create = vi.fn(
    () =>
      new Promise<Item>((resolve) => {
        finish = resolve;
      }),
  );
  await mount([emptyCard()], create);
  await type('Item 1 name', 'Salt');
  await click(button('+ Create “Salt”'));
  await type('Item 1 big unit', 'kg');
  await click(button('Save item'));
  expect(button('Saving…').disabled).toBe(true);
  await click(button('Saving…'));
  expect(create).toHaveBeenCalledTimes(1);
  await act(async () => {
    finish(created({ name: 'Salt', unit1: 'kg' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(current[0]).toMatchObject({ item: { name: 'Salt' } });
});

test('a create that finishes after its card got another item never replaces that item', async () => {
  let finish!: (item: Item) => void;
  const create = vi.fn(
    () =>
      new Promise<Item>((resolve) => {
        finish = resolve;
      }),
  );
  const onMessage = vi.fn();
  await act(async () =>
    render(<Harness start={[emptyCard()]} onCreateItem={create} onMessage={onMessage} />, host),
  );
  await type('Item 1 name', 'Item');
  await click(button('+ Create “Item”'));
  await type('Item 1 big unit', 'kg');
  await click(button('Save item'));
  await click(button('Item A', byLabel<HTMLElement>('Matches for item 1')));
  await act(async () => {
    finish(created({ name: 'Item', unit1: 'kg' }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(current[0]).toMatchObject({ item: { id: 'a' } });
  expect(onMessage).toHaveBeenLastCalledWith(expect.stringContaining('Created Item'));
});

test('without a create handler the card offers no create', async () => {
  await mount();
  await type('Item 1 name', 'Unknown thing');
  expect(host.textContent).not.toContain('+ Create');
});

test('typed total names the unit and the small-unit cost (1 box = 12 pack)', async () => {
  await mount();
  await type('Item 1 name', 'Item C');
  await click(button('Item C', byLabel<HTMLElement>('Matches for item 1')));
  await type('Item 1 quantity', '2');
  await click(button('Total'));
  await type('Item 1 total ₹', '780');
  expect(q('[data-testid="cost-derivation"]').textContent).toContain(
    '₹390.00 per box · ₹32.50 per pack',
  );
});

const proposal = (name: string, o: Partial<BillCard> = {}): BillCard => ({
  ...emptyCard(),
  search: name,
  unitLevel: 2,
  qty: '12',
  price: '230.5',
  sale: { level: 2, retail: '260' },
  proposed: { unit1: 'Bag', unit2: 'Pkt', conv1: '10', level: 2 },
  ...o,
});
const settle = (ms = 250) =>
  act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });

test('new items read by the AI are saved in one tap and keep their unit, quantity, rate and sale price', async () => {
  const create = vi.fn(async (f: NewItemFields) => ({
    ...created(f),
    id: `id-${f.name}`,
    unit2: f.unit2,
    conv1: Number(f.conv1),
  })) as unknown as (f: NewItemFields) => Promise<Item>;
  await mount([proposal('Sarvottam Atta 5kg'), proposal('Tata Salt 1kg')], create);
  await settle(0);
  // Nothing to type: one line per item with its units, and one button for all.
  expect(host.textContent).toContain('Bag; 10 Pkt per Bag');
  expect(host.querySelector('[aria-label="Item 1 big unit"]')).toBeNull();
  await click(button('Save all new items (2)'));
  await settle();
  expect(create).toHaveBeenCalledTimes(2);
  expect(current[0]).toMatchObject({
    item: { id: 'id-Sarvottam Atta 5kg' },
    unitLevel: 2,
    qty: '12',
    price: '230.5',
    sale: { level: 2, retail: '260' },
  });
  expect(current[0]!.proposed).toBeUndefined();
});

test('a new item like one already in the list is never saved by Save all: the owner picks', async () => {
  const create = vi.fn(async (f: NewItemFields) => ({ ...created(f), id: f.name }));
  // "Item A" is in the list; the AI read it as a new "Item A Loose".
  await mount([proposal('A Item'), proposal('Tata Salt 1kg')], create);
  await settle(0);
  await click(button('Save all new items (2)'));
  await settle();
  expect(create.mock.calls.map((c) => c[0].name)).toEqual(['Tata Salt 1kg']);
  expect(host.textContent).toContain('looks like “Item A”');
  // Choosing the listed item: its units differ, so the figures read for another unit are not kept.
  await click(
    host.querySelector<HTMLButtonElement>('[aria-label="Similar items for item 1"] button')!,
  );
  expect(current[0]).toMatchObject({ item: { id: 'a' }, unitLevel: 1, qty: '', price: '' });
  expect(current[0]!.sale).toBeUndefined();
});

test('changing the unit the bill line was read in drops the figures; a corrected pack count keeps them', async () => {
  const create = vi.fn(
    async (f: NewItemFields) =>
      ({ ...created(f), id: f.name, unit2: f.unit2, conv1: Number(f.conv1) }) as Item,
  );
  await mount([proposal('Alpha Atta'), proposal('Beta Salt')], create);
  await settle(0);
  const change = () =>
    [...host.querySelectorAll('button')].filter((b) => b.textContent === 'Change');
  await click(change()[0]!);
  await type('Item 1 small units per big', '12');
  await click(change()[0]!);
  await type('Item 2 small unit', 'Kg');
  await click(button('Save all new items (2)'));
  await settle();
  expect(current[0]).toMatchObject({
    item: { conv1: 12 },
    unitLevel: 2,
    qty: '12',
    price: '230.5',
  });
  expect(current[1]).toMatchObject({ item: { unit2: 'Kg' }, unitLevel: 1, qty: '', price: '' });
});

test('an AI item says which unit its figures are in, and Save all still stops at a look-alike after Change', async () => {
  const create = vi.fn(async (f: NewItemFields) => ({ ...created(f), id: f.name }));
  await mount([proposal('Item A Loose'), proposal('Tata Salt 1kg')], create);
  await settle(0);
  const label = (aria: string) =>
    host.querySelector(`[aria-label="${aria}"]`)!.closest('label')!.textContent;
  expect(label('Item 1 quantity')).toContain('Qty · Pkt');
  expect(label('Item 1 rate ₹')).toContain('Rate ₹ per Pkt');
  await click(button('Change'));
  expect(host.querySelector('[aria-label="Similar items for item 1"]')).not.toBeNull();
  await click(button('Save all new items (2)'));
  await settle();
  expect(create.mock.calls.map((c) => c[0].name)).toEqual(['Tata Salt 1kg']);
  expect(host.textContent).toContain('looks like “Item A”');
  // Another name is another question: the note goes, and the row's name box follows the form.
  await type('Item 1 new item name', 'Rin Bar 250g');
  expect(host.textContent).not.toContain('looks like');
  expect(current[0]!.search).toBe('Rin Bar 250g');
});

test('what the owner corrected in an AI item is still there when the bill is opened again', async () => {
  const create = vi.fn(
    async (f: NewItemFields) =>
      ({ ...created(f), id: f.name, unit2: f.unit2, conv1: Number(f.conv1) }) as Item,
  );
  await mount([proposal('Alpha Atta'), proposal('Beta Salt')], create);
  await settle(0);
  await click(button('Change'));
  await type('Item 1 small units per big', '24');
  await type('Item 1 new item name', 'Alpha Atta 5kg');
  // Left and opened again from what was saved.
  const saved = JSON.parse(JSON.stringify(cardDrafts(current))) as BillCardDraft[];
  act(() => render(null, host));
  await mount(
    saved.map((c, i) => ({ ...c, key: `again-${i}` })),
    create,
  );
  await settle(0);
  expect(
    host.querySelector<HTMLInputElement>('[aria-label="Item 1 small units per big"]')!.value,
  ).toBe('24');
  await click(button('Save all new items (2)'));
  await settle();
  expect(create.mock.calls[0]![0]).toMatchObject({ name: 'Alpha Atta 5kg', conv1: '24' });
  expect(current[0]).toMatchObject({
    item: { conv1: 24 },
    unitLevel: 2,
    qty: '12',
    price: '230.5',
  });
});

test('a unit quick setup on an AI item is kept whole: no big unit from the AI with a pack count from the setup', async () => {
  await mount([proposal('Loose Dal')], vi.fn());
  await settle(0);
  await click(button('Change'));
  await click(button('Kg / Gms'));
  const typed = current[0]!.proposed!.typed!;
  expect([typed.unit1, typed.unit2, typed.conv1]).toEqual(['Kg', 'Gms', '1000']);
});

test('speaking another item on an AI row drops the units and price read for the first one', async () => {
  let rec!: { onresult: (e: unknown) => void; onend: () => void };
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
  await mount([proposal('Haldi Powder', { qty: '', price: '' })], vi.fn());
  await settle(0);
  expect(host.textContent).toContain('Bag; 10 Pkt per Bag');
  await click(host.querySelector('[aria-label="Speak item 1"]')!);
  await act(async () => {
    rec.onresult({ results: [[{ transcript: 'Dhania Powder 6' }]] });
    rec.onend();
  });
  await settle(0);
  expect(current[0]!.search).toBe('Dhania Powder');
  expect(current[0]!.proposed).toBeUndefined();
  expect(current[0]!.sale).toBeUndefined();
  expect(host.textContent).not.toContain('Bag; 10 Pkt per Bag');
});

test('✎ Edit item corrects the item on every line that has it and keeps what was typed', async () => {
  const a = items[0]!;
  const fixed = { ...a, id: 'a2', unit1: 'ctn', unit2: 'piece', conv1: 24 } as Item;
  const edit = vi.fn(async () => ({ item: fixed, replaced: true, pricesLeft: 1 }));
  const line = (qty: string) => ({ ...emptyCard(), item: a, search: a.name, qty, price: '5' });
  const said: string[] = [];
  await act(async () =>
    render(
      <Harness
        start={[line('2'), line('3'), { ...emptyCard(), item: items[1]!, search: 'Item C' }]}
        onEditItem={edit}
        onMessage={(m) => said.push(m)}
      />,
      host,
    ),
  );
  await click(byLabel('Edit the item on item 1'));
  await type('Item 1 correct big unit', 'ctn');
  await type('Item 1 correct small unit', 'piece');
  await type('Item 1 correct small units per big', '24');
  await click(button('Save changes'));
  expect(edit).toHaveBeenCalledWith(
    a,
    { unit1: 'ctn', unit2: 'piece', conv1: '24' },
    expect.any(String),
    false,
  );
  // 2 pieces stay 2 pieces, on both lines; the other item is untouched.
  expect(current.map((c) => [c.item!.id, c.unitLevel, c.qty, c.price])).toEqual([
    ['a2', 2, '2', '5'],
    ['a2', 2, '3', '5'],
    ['c', 1, '', ''],
  ]);
  expect(byLabel('Item 1 correct name')).toBeNull();
  expect(said.at(-1)).toContain('Check the quantity and rate');
  expect(said.at(-1)).toContain('sale prices were for the old units');
});

test('when the unit typed in is gone the figures are cleared and named once', async () => {
  const a = items[0]!;
  const box = { ...a, id: 'a2', unit1: 'box' } as Item;
  const said: string[] = [];
  await act(async () =>
    render(
      <Harness
        start={[{ ...emptyCard(), item: a, search: a.name, qty: '288', price: '4' }]}
        onEditItem={async () => ({ item: box, replaced: true, pricesLeft: 0 })}
        onMessage={(m) => said.push(m)}
      />,
      host,
    ),
  );
  await click(byLabel('Edit the item on item 1'));
  await type('Item 1 correct big unit', 'box');
  await click(button('Save changes'));
  expect(current.map((c) => [c.item!.id, c.qty, c.price])).toEqual([['a2', '', '']]);
  expect(said.at(-1)).toContain('Enter the quantity and rate again (was 288 piece)');
});

test('a saved line whose item was archived since shows what was typed and asks which item it is now', async () => {
  const gone = { ...items[0]!, id: 'gone', name: 'Item A' } as Item;
  await mount([
    { ...askItemAgain({ ...emptyCard(), item: gone, qty: '2', price: '5' }), key: 'k' },
  ]);
  expect(host.textContent).toContain('You had typed: “Item A, 2 piece”');
  expect(host.textContent).toContain('Which item is it now?');
  const pick = [...host.querySelectorAll('.bill-card-matches button')].find(
    (b) => b.textContent === 'Item A',
  ) as HTMLElement;
  expect(pick).toBeDefined();
  await click(pick);
  expect(current[0]).toMatchObject({ qty: '2', price: '5', unitLevel: 1 });
});

test('without the right to change items there is no Edit item button', async () => {
  await mount([{ ...emptyCard(), item: items[0]!, search: 'Item A' }]);
  expect(byLabel('Edit the item on item 1')).toBeNull();
});
