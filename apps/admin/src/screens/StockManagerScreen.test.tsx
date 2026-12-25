// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import type { ItemGroup } from '@dsb-pro/adapters';
import { StockManagerScreen } from './StockManagerScreen';

const api = vi.hoisted(() => ({
  getDefaultShopId: vi.fn(),
  getGroupStock: vi.fn(),
  listItems: vi.fn(),
  listAllCurrentPrices: vi.fn(),
  listCurrentPrices: vi.fn(),
  postGroupCount: vi.fn(),
  createBillingGroup: vi.fn(),
  setItemGroup: vi.fn(),
}));
vi.mock('@dsb-pro/adapters', () => api);

const item = (id: string, name: string, extra: object = {}) => ({
  id,
  name,
  sku: null,
  unit1: 'PKT',
  unit2: 'PC',
  unit3: null,
  conv1: 12,
  conv2: null,
  tax_rate_bp: 0,
  min_stock: 0,
  image_path: null,
  ...extra,
});
const items = [
  item('g', 'Biscuits 5', { is_group: true, group_id: null }),
  item('butter', 'Butter', { group_id: 'g' }),
  item('cream', 'Cream', { group_id: 'g', unit1: 'CTN', conv1: 144 }),
  item('soap', 'Soap'),
];
const part = (id: string, name: string, onHand: number, extra: object = {}) => ({
  id,
  name,
  onHand,
  reserved: 0,
  left: false,
  groupSold: 30,
  count: null,
  ...extra,
});
const group = (parts: ReturnType<typeof part>[]): ItemGroup => ({
  id: 'g',
  name: 'Biscuits 5',
  unit1: 'PKT',
  unit2: 'PC',
  conv1: 12,
  lastCountAt: null,
  closed: false,
  items: parts,
});

let host: HTMLDivElement;
beforeEach(() => {
  localStorage.clear();
  host = document.createElement('div');
  document.body.appendChild(host);
  api.getDefaultShopId.mockResolvedValue('shop');
  api.listItems.mockResolvedValue(items);
  api.listAllCurrentPrices.mockResolvedValue([
    { item_id: 'g', kind: 'retail', unit_level: 2, price_paise: 500 },
  ]);
  api.listCurrentPrices.mockResolvedValue([]);
  api.getGroupStock.mockResolvedValue([
    group([part('butter', 'Butter', 20), part('cream', 'Cream', 40)]),
  ]);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
});
afterEach(() => {
  render(null, host);
  host.remove();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});
const box = (label: string) => host.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!;
async function type(el: HTMLInputElement, v: string) {
  await act(async () => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const button = (text: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(text))!;
const tap = (el: HTMLElement) => act(async () => el.click());
async function show() {
  await act(async () => render(<StockManagerScreen />, host));
  await vi.waitFor(() => expect(box('Butter: PC on the shelf')).toBeTruthy());
}
const why = (text: string) =>
  [...host.querySelectorAll('label')]
    .find((l) => l.textContent!.includes(text))!
    .querySelector('input')!;
const done = {
  kind: 'committed',
  value: {
    stockCountId: 'c',
    saleInvoiceId: null,
    lost: 3,
    found: 0,
    items: [
      { itemId: 'butter', counted: 22, lost: 0, found: 0, sold: 28 },
      { itemId: 'cream', counted: 35, lost: 3, found: 0, sold: 32 },
    ],
  },
};

describe('Stock Manager: the shelf count of a billing group', () => {
  it('needs every item, asks what happened to the missing pieces, and sends only the count', async () => {
    api.postGroupCount.mockResolvedValue(done);
    await show();
    expect(host.textContent).toContain('about 1 PKT 8 PC');
    expect(button('Save this count').disabled).toBe(true);
    await type(box('Butter: PKT on the shelf'), '1');
    await type(box('Butter: PC on the shelf'), '10');
    expect(host.textContent).toContain('Still to count: Cream');
    // Cream comes in cartons of 144; its loose packets are the group's.
    await type(box('Cream: PKT on the shelf'), '2');
    await type(box('Cream: PC on the shelf'), '11');
    expect(host.querySelector('[data-testid="count-result"]')!.textContent).toContain(
      '3 PC missing',
    );
    // Three pieces gone: lost or sold is the owner's word, never a guess.
    expect(button('Save this count').disabled).toBe(true);
    await tap(why('Damaged, stolen or lost'));
    await tap(button('Save this count'));
    await vi.waitFor(() => expect(host.textContent).toContain('count saved'));
    expect(api.postGroupCount).toHaveBeenCalledTimes(1);
    expect(api.postGroupCount.mock.calls[0]![0]).toMatchObject({
      shopId: 'shop',
      groupId: 'g',
      soldBase: 0,
      soldPaise: 0,
      lines: [
        { item_id: 'butter', expected_base: 20, counted_base: 22 },
        { item_id: 'cream', expected_base: 40, counted_base: 35 },
      ],
    });
    expect(host.textContent).toContain('Butter 28, Cream 32');
    expect(host.textContent).toContain('3 lost');
    expect(localStorage.length).toBe(0);
  });

  it('pieces sold without a bill are sent with their money, at the retail price unless typed', async () => {
    api.postGroupCount.mockResolvedValue(done);
    await show();
    await type(box('Butter: PC on the shelf'), '10');
    await type(box('Cream: PC on the shelf'), '40');
    await tap(why('Some of each'));
    expect(button('Save this count').disabled).toBe(true);
    await type(why('Sold without a bill (PC)'), '10');
    expect(button('Save this count').disabled).toBe(true); // that would be all of them
    await type(why('Sold without a bill (PC)'), '6');
    expect(why('₹ you got for them').placeholder).toBe('30.00');
    await tap(button('Save this count'));
    await vi.waitFor(() => expect(api.postGroupCount).toHaveBeenCalled());
    expect(api.postGroupCount.mock.calls[0]![0]).toMatchObject({ soldBase: 6, soldPaise: 3000 });
  });

  it('a corrected count asks for the money again: the amount was for other pieces', async () => {
    await show();
    await type(box('Butter: PC on the shelf'), '10');
    await type(box('Cream: PC on the shelf'), '40');
    await tap(why('Sold without a bill'));
    await type(why('₹ you got for them'), '45');
    await type(box('Butter: PC on the shelf'), '18');
    expect(why('₹ you got for them').value).toBe('');
    expect(why('₹ you got for them').placeholder).toBe('10.00');
  });

  it('an item that left the group, or a closed group, is counted once more', async () => {
    api.listItems.mockResolvedValue(items.filter((i) => i.id !== 'g'));
    api.getGroupStock.mockResolvedValue([
      { ...group([part('butter', 'Butter', 20, { left: true, reserved: 6 })]), closed: true },
    ]);
    await show();
    expect(host.textContent).toContain('closed: count it once more');
    expect(host.textContent).toContain('Left the group. Count it here once more');
    expect(host.textContent).not.toContain('Items in this group');
    await type(box('Butter: PC on the shelf'), '5');
    expect(host.textContent).toContain('6 PC are kept for online orders');
    expect(button('Save this count').disabled).toBe(true);
    await type(box('Butter: PC on the shelf'), '20');
    expect(button('Save this count').disabled).toBe(false);
  });

  it("a count from a supplier's bill needs no second count; a new one replaces it", async () => {
    api.getGroupStock.mockResolvedValue([
      group([
        part('butter', 'Butter', 20, {
          count: { counted: 10, at: '2026-12-24T10:00:00Z', forward: 34, soldSince: 5 },
        }),
        part('cream', 'Cream', 40),
      ]),
    ]);
    api.postGroupCount.mockResolvedValue(done);
    await show();
    expect(host.querySelector('[data-testid="kept-count"]')!.textContent).toContain('10 PC');
    await type(box('Cream: PC on the shelf'), '31');
    // 34 + 31 against 60: five too many, and five were sold since the bill.
    expect(host.textContent).toContain('nothing missing');
    await tap(button('Save this count'));
    await vi.waitFor(() => expect(api.postGroupCount).toHaveBeenCalled());
    expect(api.postGroupCount.mock.calls[0]![0].lines).toEqual([
      { item_id: 'butter', expected_base: 20, counted_base: 34, remembered: true },
      { item_id: 'cream', expected_base: 40, counted_base: 31 },
    ]);
  });

  it('a bill made after the count makes it old, whichever item the split takes it from', async () => {
    await show();
    await type(box('Butter: PC on the shelf'), '20');
    await type(box('Cream: PC on the shelf'), '40');
    expect(button('Save this count').disabled).toBe(false);
    // Meanwhile two biscuits are billed: the split takes them off Cream.
    api.getGroupStock.mockResolvedValue([
      group([part('butter', 'Butter', 20), part('cream', 'Cream', 38, { groupSold: 32 })]),
    ]);
    await tap(button('Save this count'));
    await vi.waitFor(() => expect(host.textContent).toContain('Stock moved after you counted'));
    expect(host.textContent).toContain('Butter, Cream');
    expect(api.postGroupCount).not.toHaveBeenCalled();
    expect(button('Save this count').disabled).toBe(true);
    await tap(button('My counts are right'));
    expect(host.textContent).toContain('2 PC too many');
  });

  it('no answer: the same count is sent again after a reload, never a second one', async () => {
    api.postGroupCount.mockResolvedValueOnce({ kind: 'unknown', message: 'timeout' });
    await show();
    await type(box('Butter: PC on the shelf'), '20');
    await type(box('Cream: PC on the shelf'), '40');
    await tap(button('Save this count'));
    await vi.waitFor(() => expect(host.textContent).toContain('is not confirmed yet'));
    const first = api.postGroupCount.mock.calls[0]![0];
    render(null, host);
    await show();
    // The typed counts are still there, and nothing else can be saved meanwhile.
    expect(box('Butter: PC on the shelf').value).toBe('20');
    expect(box('Butter: PC on the shelf').disabled).toBe(true);
    api.postGroupCount.mockResolvedValueOnce(done);
    await tap(button('Retry'));
    await vi.waitFor(() => expect(host.textContent).toContain('count saved'));
    expect(api.postGroupCount.mock.calls[1]![0]).toMatchObject(first);
    expect(box('Butter: PC on the shelf').value).toBe('');
    expect(localStorage.length).toBe(0);
  });

  it('a refused count keeps what was typed', async () => {
    api.postGroupCount.mockResolvedValueOnce({
      kind: 'rejected',
      code: 'DSB_GROUP_MEMBERS',
      message: 'count every item of Biscuits 5 once; its items changed, open it again',
    });
    await show();
    await type(box('Butter: PC on the shelf'), '20');
    await type(box('Cream: PC on the shelf'), '40');
    await tap(button('Save this count'));
    await vi.waitFor(() => expect(host.textContent).toContain('its items changed'));
    expect(box('Butter: PC on the shelf').value).toBe('20');
    expect(button('Retry')).toBeUndefined();
  });

  it('an item with another price joins only once the owner agrees to change it', async () => {
    const refusal = Object.assign(new Error('Soap is 40.00 here and 5.00 in the group'), {
      name: 'GroupPriceError',
    });
    api.setItemGroup.mockRejectedValueOnce(refusal).mockResolvedValueOnce({ pricesChanged: 2 });
    await show();
    await type(box('Add an item to Biscuits 5'), 'soa');
    await tap(button('+ Soap'));
    expect(host.textContent).toContain('Soap has another price than Biscuits 5');
    expect(api.setItemGroup).toHaveBeenLastCalledWith('shop', 'soap', 'g', false);
    await tap(button("Give it the group's price"));
    expect(api.setItemGroup).toHaveBeenLastCalledWith('shop', 'soap', 'g', true);
    await vi.waitFor(() => expect(host.textContent).toContain('Soap is now billed as Biscuits 5'));
  });

  it('makes a group from an item: the piece price follows from the packet, and a retry sends the same one', async () => {
    api.getGroupStock.mockResolvedValue([]);
    api.createBillingGroup
      .mockResolvedValueOnce({ kind: 'unknown', message: 'timeout' })
      .mockResolvedValueOnce({ kind: 'committed', value: 'new' });
    await act(async () => render(<StockManagerScreen />, host));
    await vi.waitFor(() => expect(host.textContent).toContain('No groups yet'));
    const first = host.querySelector<HTMLInputElement>('.group-new input[type="search"]')!;
    await type(first, 'soap');
    await tap(button('Soap'));
    expect(box('group packet unit').value).toBe('PKT');
    await tap(button('Make the group'));
    expect(host.textContent).toContain('Give the group a name');
    await type(box('group name'), 'Soaps 10');
    await type(box('group Retail ₹ per PC'), '5');
    await type(box('group Wholesale ₹ per PKT'), '54');
    expect(box('group Wholesale ₹ per PC').placeholder).toBe('4.50');
    await tap(button('Make the group'));
    expect(host.textContent).toContain('made once, never twice');
    expect(box('group name').readOnly).toBe(true);
    await tap(button('Make the group'));
    await vi.waitFor(() => expect(host.textContent).toContain('Soaps 10 is ready'));
    const [a, b] = api.createBillingGroup.mock.calls.map((c) => c[0]);
    expect(a).toEqual(b);
    expect(a).toMatchObject({
      itemId: 'soap',
      name: 'Soaps 10',
      packUnit: 'PKT',
      packQty: 12,
      prices: [
        { kind: 'retail', level: 2, pricePaise: 500 },
        { kind: 'retail', level: 1, pricePaise: 6000 },
        { kind: 'wholesale', level: 2, pricePaise: 450 },
        { kind: 'wholesale', level: 1, pricePaise: 5400 },
      ],
    });
  });
});
