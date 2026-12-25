import { beforeEach, expect, it, vi } from 'vitest';
import { listCartonStock, setCartonStock } from './cartonSizes';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./client', () => ({ getSupabaseClient: () => ({ rpc }) }));
beforeEach(() => rpc.mockReset());
/** What the API answers to one page of a list. */
const list = (data: unknown[] | null) => {
  const asked: number[] = [];
  const query = {
    order: () => query,
    range: (from: number, to: number) => {
      asked.push(from);
      return Promise.resolve({ data: data && data.slice(from, to + 1), error: null });
    },
  };
  rpc.mockReturnValue(query);
  return asked;
};

it('groups the sizes per item, the one to use up first in front', async () => {
  list([
    { item_id: 'a', pack: 120, pieces: 240, seq: 1, newest: false },
    { item_id: 'a', pack: '144', pieces: '144', seq: 2, newest: true },
  ]);
  const out = await listCartonStock('shop');
  expect(rpc).toHaveBeenCalledWith('list_carton_stock', { p_shop_id: 'shop' });
  expect(out.get('a')).toEqual([
    { pack: 120, pieces: 240, newest: false },
    { pack: 144, pieces: 144, newest: true },
  ]);
});
it('refuses an answer it cannot read instead of showing a wrong split', async () => {
  list([{ item_id: 'a', pack: null, pieces: 1, seq: 1, newest: true }]);
  await expect(listCartonStock('shop', ['a'])).rejects.toThrow(/could not be read/);
  list(null);
  await expect(listCartonStock('shop')).rejects.toThrow(/could not be read/);
});
it('reads on past the 1000 rows the server sends at a time', async () => {
  const rows = Array.from({ length: 1001 }, (_, n) => ({
    item_id: `i${n}`,
    pack: 144,
    pieces: 1,
    seq: 1,
    newest: true,
  }));
  const asked = list(rows);
  expect((await listCartonStock('shop')).size).toBe(1001);
  expect(asked).toEqual([0, 1000]);
});
it('sends the count as text figures under one id, and is not saved until the server says so', async () => {
  rpc.mockResolvedValueOnce({ data: 'c1', error: null });
  const sizes = [
    { pack: 120, pieces: 120 },
    { pack: 144, pieces: 144 },
  ];
  expect(await setCartonStock('shop', 'a', sizes, 'id')).toEqual({
    kind: 'committed',
    value: 'c1',
  });
  expect(rpc).toHaveBeenCalledWith('set_carton_stock', {
    p_shop_id: 'shop',
    p_item_id: 'a',
    p_sizes: [
      { pack: '120', pieces: '120' },
      { pack: '144', pieces: '144' },
    ],
    p_client_id: 'id',
  });
  rpc.mockResolvedValueOnce({ data: null, error: null });
  expect((await setCartonStock('shop', 'a', sizes, 'id')).kind).toBe('unknown');
});
