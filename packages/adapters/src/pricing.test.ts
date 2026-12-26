import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setSalePrices, type SalePriceWrite } from './pricing';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./client', () => ({ getSupabaseClient: () => ({ rpc }) }));
const SHOP = '11111111-1111-4111-8111-111111111111';
const price = (clientId: string, over: Partial<SalePriceWrite> = {}): SalePriceWrite => ({
  itemId: 'i1',
  kind: 'retail',
  unitLevel: 1,
  pricePaise: 1000,
  clientId,
  ...over,
});
beforeEach(() => void rpc.mockReset());

describe('setSalePrices', () => {
  it('sends every price of a bill in one request, a carton size only where there is one', async () => {
    rpc.mockResolvedValue({ data: { a: { id: 'x' }, b: { id: 'y' } }, error: null });
    const saved = await setSalePrices(SHOP, [price('a'), price('b', { unitLevel: 2, pack: 144 })]);
    expect(rpc).toHaveBeenCalledTimes(1);
    const [name, args] = rpc.mock.calls[0]!;
    expect(name).toBe('set_sale_prices');
    expect(args.p_shop_id).toBe(SHOP);
    expect(args.p_prices).toHaveLength(2);
    expect(args.p_prices[0]).not.toHaveProperty('pack');
    expect(args.p_prices[1]).toMatchObject({ client_id: 'b', unit_level: 2, pack: 144 });
    expect([...saved]).toEqual([
      ['a', null],
      ['b', null],
    ]);
  });
  it('says which price was refused, and never calls one saved that the server did not confirm', async () => {
    rpc.mockResolvedValue({
      data: { a: { id: 'x' }, b: { error: 'DSB_INVALID_PACK: 2 or more' } },
      error: null,
    });
    const saved = await setSalePrices(SHOP, [price('a'), price('b'), price('c')]);
    expect(saved.get('a')).toBeNull();
    expect(saved.get('b')).toContain('DSB_INVALID_PACK');
    expect(saved.get('c')).toBeTruthy();
  });
  it('a request that fails is an error for all of them', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'Failed to fetch' } });
    await expect(setSalePrices(SHOP, [price('a')])).rejects.toThrow();
  });
});
