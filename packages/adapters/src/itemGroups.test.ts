import { beforeEach, expect, it, vi } from 'vitest';
import { createBillingGroup, getGroupStock, postGroupCount, setItemGroup } from './itemGroups';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./client', () => ({ getSupabaseClient: () => ({ rpc }) }));
const ID = '11111111-1111-4111-8111-111111111111';
const SALE = '22222222-2222-4222-8222-222222222222';
beforeEach(() => rpc.mockReset());

it('reads the groups with exact figures, and refuses an answer it cannot read', async () => {
  rpc.mockResolvedValueOnce({
    error: null,
    data: {
      groups: [
        {
          id: 'g',
          name: 'Biscuits 5',
          unit1: 'PKT',
          unit2: 'PC',
          conv1: 12,
          lastCountAt: null,
          closed: true,
          items: [
            {
              id: 'a',
              name: 'Butter',
              left: false,
              onHandBase: '20.000000',
              reservedBase: '0',
              groupSoldBase: '30',
              count: null,
            },
            {
              id: 'b',
              name: 'Cream',
              left: true,
              onHandBase: '-2',
              reservedBase: '3',
              groupSoldBase: '0',
              count: { countedBase: '5', at: 't', forwardBase: '29.5', soldSinceBase: '4' },
            },
          ],
        },
      ],
    },
  });
  const [g] = await getGroupStock('s');
  expect(g!.items[0]).toMatchObject({ onHand: 20, groupSold: 30, count: null });
  expect(g).toMatchObject({ closed: true, items: [{ left: false }, { left: true, reserved: 3 }] });
  expect(g!.items[1]!.count).toEqual({ counted: 5, at: 't', forward: 29.5, soldSince: 4 });
  // A figure that is not there is never shown as 0 in stock.
  rpc.mockResolvedValueOnce({
    error: null,
    data: {
      groups: [{ id: 'g', conv1: null, items: [{ id: 'a', groupSoldBase: '0', count: null }] }],
    },
  });
  await expect(getGroupStock('s')).rejects.toThrow('could not be read');
  rpc.mockResolvedValueOnce({ error: null, data: null });
  await expect(getGroupStock('s')).rejects.toThrow('could not be read');
});

it('a price refusal is told apart from the others, without its code', async () => {
  rpc.mockResolvedValueOnce({
    data: null,
    error: { code: 'P0001', message: 'DSB_GROUP_PRICE: Soap is 40.00 here and 5.00 in the group' },
  });
  await expect(setItemGroup('s', 'i', 'g')).rejects.toMatchObject({
    name: 'GroupPriceError',
    message: 'Soap is 40.00 here and 5.00 in the group',
  });
  rpc.mockResolvedValueOnce({
    data: null,
    error: { code: 'P0001', message: 'DSB_GROUP_GST: another GST rate' },
  });
  await expect(setItemGroup('s', 'i', 'g')).rejects.toMatchObject({
    name: 'Error',
    message: 'another GST rate',
  });
  rpc.mockResolvedValueOnce({ data: { pricesChanged: 2 }, error: null });
  expect(await setItemGroup('s', 'i', null)).toEqual({ pricesChanged: 2 });
  expect(rpc).toHaveBeenLastCalledWith('set_item_group', {
    p_shop_id: 's',
    p_item_id: 'i',
    p_group_id: null,
    p_take_price: false,
  });
});

const count = {
  shopId: 's',
  groupId: 'g',
  lines: [],
  soldBase: 0,
  soldPaise: 0,
  notes: '',
  clientId: 'c',
};
it('a count is only done when the server says which one it saved', async () => {
  rpc.mockResolvedValueOnce({
    error: null,
    data: {
      stockCountId: ID,
      saleInvoiceId: SALE,
      lostBase: '3',
      foundBase: '0',
      items: [{ itemId: 'a', countedBase: '22', lostBase: '3', foundBase: '0', soldBase: '15' }],
    },
  });
  expect(await postGroupCount(count)).toEqual({
    kind: 'committed',
    value: {
      stockCountId: ID,
      saleInvoiceId: SALE,
      lost: 3,
      found: 0,
      items: [{ itemId: 'a', counted: 22, lost: 3, found: 0, sold: 15 }],
    },
  });
  rpc.mockResolvedValueOnce({ data: {}, error: null });
  expect((await postGroupCount(count)).kind).toBe('unknown');
  rpc.mockResolvedValueOnce({ data: null, error: { message: 'TypeError: Failed to fetch' } });
  expect((await postGroupCount(count)).kind).toBe('unknown');
  rpc.mockResolvedValueOnce({
    data: null,
    error: { code: 'P0001', message: 'DSB_STOCK_CHANGED: stock moved; count again' },
  });
  expect(await postGroupCount(count)).toMatchObject({
    kind: 'rejected',
    message: 'stock moved; count again',
  });
});

it('a new group is only made when the server returns its id', async () => {
  const input = {
    shopId: 's',
    itemId: 'i',
    name: ' Biscuits 5 ',
    packUnit: 'PKT',
    packQty: 12,
    prices: [],
    newId: ID,
    clientId: 'c',
  };
  rpc.mockResolvedValueOnce({ data: { groupId: ID }, error: null });
  expect(await createBillingGroup(input)).toEqual({ kind: 'committed', value: ID });
  expect(rpc.mock.calls[0]![1]).toMatchObject({ p_name: 'Biscuits 5', p_new_id: ID });
  rpc.mockResolvedValueOnce({ data: { groupId: 'x' }, error: null });
  expect((await createBillingGroup(input)).kind).toBe('unknown');
});
