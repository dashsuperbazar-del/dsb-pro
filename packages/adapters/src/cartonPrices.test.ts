import { describe, expect, it, vi } from 'vitest';
import { __setSupabaseClientForTest, type DsbSupabaseClient } from './client';
import { listCartonPrices, PriceRefusedError, setCartonPrice } from './pricing';

const input = {
  itemId: 'i',
  shopId: 's',
  kind: 'wholesale' as const,
  pack: 144,
  pricePaise: 72000,
  clientId: 'c',
};
const answers = (rpc: unknown) =>
  __setSupabaseClientForTest({ rpc } as unknown as DsbSupabaseClient);
/** The API's builder: `.order()` as often as asked, then the page. */
const pages = (all: unknown[]) => {
  const asked: Array<[number, number]> = [];
  const query = {
    order: () => query,
    range: (from: number, to: number) => {
      asked.push([from, to]);
      return Promise.resolve({ data: all.slice(from, to + 1), error: null });
    },
  };
  return { asked, rpc: vi.fn(() => query) };
};
const row = (n: number, more = {}) => ({
  item_id: `i${n}`,
  kind: 'retail',
  pack: '144.000',
  price_paise: 72000,
  ...more,
});

describe('prices of carton sizes (0109)', () => {
  it('sends the size with the price', async () => {
    const rpc = vi.fn(() => Promise.resolve({ data: 'id', error: null }));
    answers(rpc);
    await expect(setCartonPrice(input)).resolves.toBe('id');
    expect(rpc).toHaveBeenCalledWith('set_carton_price', {
      p_shop_id: 's',
      p_item_id: 'i',
      p_kind: 'wholesale',
      p_pack: 144,
      p_price_paise: 72000,
      p_client_id: 'c',
    });
  });
  it('a refusal is told apart from a lost connection, and no answer is not a success', async () => {
    answers(() =>
      Promise.resolve({ data: null, error: { code: '42501', message: 'not permitted' } }),
    );
    await expect(setCartonPrice(input)).rejects.toBeInstanceOf(PriceRefusedError);
    answers(() => Promise.resolve({ data: null, error: { message: 'Failed to fetch' } }));
    const lost = await setCartonPrice(input).catch((e: unknown) => e);
    expect(lost).toBeInstanceOf(Error);
    expect(lost).not.toBeInstanceOf(PriceRefusedError);
    answers(() => Promise.resolve({ data: null, error: null }));
    await expect(setCartonPrice(input)).rejects.toThrow('did not return');
  });
  it('reads every page: the server cuts a list at 1000 rows without a word', async () => {
    const { asked, rpc } = pages(Array.from({ length: 2000 }, (_, n) => row(n)));
    answers(rpc);
    const rows = await listCartonPrices('s');
    expect(rows).toHaveLength(2000);
    expect(asked).toEqual([
      [0, 999],
      [1000, 1999],
      [2000, 2999],
    ]);
    expect(rows[1999]).toEqual({
      item_id: 'i1999',
      shop_id: 's',
      kind: 'retail',
      unit_level: 1,
      pack: 144,
      price_paise: 72000,
    });
  });
  it('a price that cannot be read is an error, never a price left out', async () => {
    answers(pages([row(1), row(2, { price_paise: null })]).rpc);
    await expect(listCartonPrices('s')).rejects.toThrow('could not be read');
  });
});
