// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { useState } from 'preact/hooks';
import { act } from 'preact/test-utils';
import type { Item } from '@dsb-pro/adapters';
import { billFromCards, emptyCard, type BillCard } from '../lib/billCards';
import { PurchaseBillCards } from './PurchaseBillCards';

// The billing group of an item inside New Bill (0110): "Part of", and what was left on the shelf.
const api = vi.hoisted(() => ({
  listItemPurchasePrices: vi.fn().mockResolvedValue([]),
  listCurrentPrices: vi.fn().mockResolvedValue([]),
  setItemGroup: vi.fn(),
  createBillingGroup: vi.fn(),
}));
vi.mock('@dsb-pro/adapters', () => api);
vi.mock('./CameraScanner', () => ({ CameraScanner: () => null }));

const base = { unit1: 'PKT', unit2: 'PC', unit3: null, conv1: 12, conv2: null, tax_rate_bp: 0 };
const group = { ...base, id: 'g', name: 'Biscuits 5', is_group: true } as unknown as Item;
const other = {
  ...base,
  id: 'k',
  name: 'Soaps 10',
  is_group: true,
  tax_rate_bp: 1800,
} as unknown as Item;
const butter = { ...base, id: 'b', name: 'Butter', group_id: 'g' } as unknown as Item;
const cream = { ...base, id: 'c', name: 'Cream', group_id: null } as unknown as Item;
const line = (item: Item): BillCard => ({
  ...emptyCard(),
  item,
  search: item.name,
  unitLevel: 1,
  qty: '10',
  price: '48',
});

const host = document.createElement('div');
let cards: BillCard[] = [];
const changed = vi.fn().mockResolvedValue(undefined);
function Harness(props: { start: BillCard[]; edit?: boolean; offline?: boolean }) {
  const [now, setNow] = useState(props.start);
  cards = now;
  return (
    <PurchaseBillCards
      cards={now}
      items={[butter, cream]}
      groups={[group, other]}
      onGroupChanged={props.offline ? undefined : changed}
      onEditItem={vi.fn()}
      countShelf={!props.edit}
      onChange={setNow}
      shopId="shop"
      parties={[]}
      canSeePrices
      onMessage={() => {}}
    />
  );
}
const at = <T extends Element = HTMLInputElement>(label: string) =>
  host.querySelector<T>(`[aria-label="${label}"]`)!;
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;
const show = (start: BillCard[], more: object = {}) =>
  act(async () => render(<Harness start={start} {...more} />, host));
const type = (label: string, value: string) =>
  act(async () => {
    at(label).value = value;
    at(label).dispatchEvent(new Event('input', { bubbles: true }));
  });
const tap = (el: HTMLElement) =>
  act(async () => {
    el.click();
    await new Promise((r) => setTimeout(r, 0));
  });
const openEdit = () =>
  tap(
    [...host.querySelectorAll('button')].find((b) =>
      /edit item/i.test(b.textContent! + (b.getAttribute('aria-label') ?? '')),
    )!,
  );

beforeEach(() => document.body.append(host));
afterEach(async () => {
  await act(async () => render(null, host));
  host.remove();
  vi.clearAllMocks();
});

test('left on the shelf: optional, per packet and piece, and it goes with the line', async () => {
  await show([line(butter)]);
  expect(host.textContent).toContain('On the shelf now, without this delivery');
  // Not typed: the bill is what it always was.
  expect(billFromCards(cards).problems).toEqual([]);
  expect(billFromCards(cards).lines[0]).not.toHaveProperty('leftBefore');
  await type('Item 1 left: PKT', '1');
  await type('Item 1 left: PC', '3');
  expect(billFromCards(cards).lines[0]).toMatchObject({ leftBefore: '15' });
  await tap(host.querySelector<HTMLInputElement>('.shelf-count input[type="checkbox"]')!);
  // 15 with a delivery of 120 cannot be: said on the line, and the bill waits.
  expect(host.querySelector('.shelf-count [role="alert"]')).toBeTruthy();
  expect(billFromCards(cards).problems).toHaveLength(1);
  await type('Item 1 left: PKT', '11');
  expect(host.textContent).toContain('So 15 PC were left before it');
  expect(billFromCards(cards).lines[0]).toMatchObject({ leftBefore: '15' });
  await type('Item 1 left: PKT', '');
  await type('Item 1 left: PC', '');
  expect(cards[0]!.left).toBeUndefined();
});

test('not asked for an item billed by its own name, nor on a correction', async () => {
  await show([line(cream)]);
  expect(host.querySelector('.shelf-count')).toBeNull();
  await show([line(butter)], { edit: true });
  expect(host.querySelector('.shelf-count')).toBeNull();
});

test('an item joins a group from its line; a group of another GST is not offered', async () => {
  api.setItemGroup.mockResolvedValue({ pricesChanged: 0 });
  await show([line(cream)]);
  await openEdit();
  const pick = at<HTMLSelectElement>('Item 1 part of');
  expect([...pick.options].map((o) => o.textContent)).toEqual([
    'No group',
    'Biscuits 5',
    '+ New group…',
  ]);
  await act(async () => {
    pick.value = 'g';
    pick.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await tap(button('Add to this group'));
  expect(api.setItemGroup).toHaveBeenCalledWith('shop', 'c', 'g', false);
  expect(changed).toHaveBeenCalledWith('Cream is now billed as Biscuits 5.');
});

test('a failed change says so and leaves the item where it was', async () => {
  api.setItemGroup.mockRejectedValue(new Error('no connection'));
  await show([line(butter)]);
  await openEdit();
  await tap(button('Take out'));
  expect(api.setItemGroup).toHaveBeenCalledWith('shop', 'b', null, false);
  expect(changed).not.toHaveBeenCalled();
  expect(host.querySelector('.group-box [role="alert"]')!.textContent).toBeTruthy();
});

test('offline the group cannot be changed, but the shelf count still goes with the bill', async () => {
  await show([line(butter)], { offline: true });
  await openEdit();
  expect(host.querySelector('.group-box')).toBeNull();
  await type('Item 1 left: PC', '0');
  expect(billFromCards(cards).lines[0]).toMatchObject({ leftBefore: '0' });
});
