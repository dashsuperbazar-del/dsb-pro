import { describe, expect, it, vi } from 'vitest';
import { collectPaginatedRows, createItem, updateItem } from './masterData';

const client = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('./client', () => ({ getSupabaseClient: () => client }));

describe('hasAnyItem reads at most one row', () => {
  it('limits the read to one row and reports presence', async () => {
    const limit = vi.fn().mockResolvedValue({ data: [{ id: 'i' }], error: null });
    client.from.mockReturnValue({ select: () => ({ limit }) });
    const { hasAnyItem } = await import('./masterData');
    expect(await hasAnyItem()).toBe(true);
    expect(limit).toHaveBeenCalledWith(1);
    limit.mockResolvedValue({ data: [], error: null });
    expect(await hasAnyItem()).toBe(false);
  });
});

describe('collectPaginatedRows', () => {
  it('loads all 10,000 rows instead of stopping at the API response cap', async () => {
    const source = Array.from({ length: 10_000 }, (_, i) => i);
    const readPage = vi.fn(async (from: number, to: number) => source.slice(from, to + 1));

    const rows = await collectPaginatedRows(readPage, 1000);

    expect(rows).toEqual(source);
    expect(readPage).toHaveBeenCalledTimes(11);
    expect(readPage).toHaveBeenLastCalledWith(10_000, 10_999);
  });

  it('rejects an invalid page size instead of looping forever', async () => {
    await expect(collectPaginatedRows(async () => [], 0)).rejects.toThrow(
      'Page size must be a positive integer.',
    );
  });
});

describe('createItem (0073: online create shares create_item_v2 lock and rule)', () => {
  const C = 'b7300000-0000-4000-8000-000000000001';
  const itemRead = (row: unknown) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      single: async () => ({ data: row, error: null }),
    };
    client.from.mockReturnValue(chain);
  };
  it('creates through create_item_v2 with the client id as the item id (a retry is a replay)', async () => {
    client.rpc.mockResolvedValueOnce({
      data: { itemId: C, requestedItemId: C, created: true, mapped: false },
      error: null,
    });
    itemRead({ id: C, name: 'Tea' });
    await expect(
      createItem({
        tenantId: 't1',
        name: 'Tea',
        unit1: 'box',
        unit2: 'pack',
        conv1: 10,
        taxRateBp: 500,
        clientId: C,
      }),
    ).resolves.toEqual({ id: C, name: 'Tea', mapped: false });
    expect(client.rpc).toHaveBeenCalledWith('create_item_v2', {
      p_item_id: C,
      p_client_id: C,
      p_item: {
        name: 'Tea',
        sku: null,
        unit1: 'box',
        unit2: 'pack',
        unit3: null,
        conv1: 10,
        conv2: null,
        tax_rate_bp: 500,
      },
    });
  });
  it('returns the existing item, marked mapped, when the name and units already exist', async () => {
    client.rpc.mockResolvedValueOnce({
      data: { itemId: 'i-old', requestedItemId: C, created: false, mapped: true, name: 'Tea' },
      error: null,
    });
    itemRead({ id: 'i-old', name: 'Tea' });
    await expect(
      createItem({ tenantId: 't1', name: 'tea', unit1: 'box', clientId: C }),
    ).resolves.toEqual({
      id: 'i-old',
      name: 'Tea',
      mapped: true,
    });
  });
  it('refuses a taken name with other units in plain words', async () => {
    client.rpc.mockResolvedValueOnce({
      data: null,
      error: {
        message:
          'DSB_ITEM_NAME_TAKEN: an item called Tea already exists with different units; pick that item or use another name',
      },
    });
    await expect(
      createItem({ tenantId: 't1', name: 'Tea', unit1: 'kg', clientId: C }),
    ).rejects.toThrow(
      'An item called “Tea” already exists with different units, so it was not created. Choose that item, or give this one a distinct name (for example “Sugar 50kg bag” next to “Sugar”).',
    );
  });
  it('rejects a malformed answer instead of guessing', async () => {
    client.rpc.mockResolvedValueOnce({
      data: { itemId: 'other', requestedItemId: C, mapped: false },
      error: null,
    });
    await expect(
      createItem({ tenantId: 't1', name: 'Tea', unit1: 'kg', clientId: C }),
    ).rejects.toThrow();
  });
});

describe('updateItem', () => {
  const refuse = (message: string, code = 'P0001') => {
    client.rpc.mockResolvedValueOnce({ data: null, error: { message, code } });
    return updateItem('i', { unit1: 'pcs' }, 'n').then(
      () => null,
      (e: { code: string; message: string }) => ({ code: e.code, message: e.message }),
    );
  };
  it('sends only the changes and returns the item as saved', async () => {
    client.rpc.mockResolvedValueOnce({ data: { itemId: 'i', changed: true }, error: null });
    const single = vi.fn().mockResolvedValue({ data: { id: 'i', name: 'Vim' }, error: null });
    client.from.mockReturnValue({ select: () => ({ eq: () => ({ single }) }) });
    expect(await updateItem('i', { name: 'Vim' }, 'n', true)).toEqual({
      item: { id: 'i', name: 'Vim' },
      replaced: false,
      pricesLeft: 0,
    });
    expect(client.rpc).toHaveBeenLastCalledWith('update_item', {
      p_item_id: 'i',
      p_changes: { name: 'Vim' },
      p_relabel: true,
      p_new_id: 'n',
      p_client_id: 'n',
    });
  });
  it('reads the new item when the wrong one was replaced, and refuses an answer about any other', async () => {
    const eq = vi.fn(() => ({
      single: vi.fn().mockResolvedValue({ data: { id: 'n' }, error: null }),
    }));
    client.from.mockReturnValue({ select: () => ({ eq }) });
    client.rpc.mockResolvedValueOnce({
      data: { itemId: 'n', changed: true, replaced: true, pricesLeft: 2 },
      error: null,
    });
    expect(await updateItem('i', { conv1: '24' }, 'n')).toEqual({
      item: { id: 'n' },
      replaced: true,
      pricesLeft: 2,
    });
    expect(eq).toHaveBeenLastCalledWith('id', 'n');
    client.rpc.mockResolvedValueOnce({ data: { itemId: 'x', replaced: true }, error: null });
    await expect(updateItem('i', { conv1: '24' }, 'n')).rejects.toMatchObject({ code: 'unknown' });
  });
  it('tells a refusal from a lost answer, which may have been saved', async () => {
    expect((await refuse('DSB_ITEM_NOT_FOUND: this item is not on the server'))!.code).toBe(
      'refused',
    );
    expect((await refuse('TypeError: Failed to fetch', ''))!.code).toBe('unknown');
    // An expired sign-in says nothing about an earlier try.
    expect((await refuse('JWT expired', 'PGRST301'))!.code).toBe('unknown');
    expect((await refuse('DSB_PAYLOAD_MISMATCH: this correction was already saved'))!.code).toBe(
      'unknown',
    );
  });
  it('says in plain words why an edit was refused, and which way is left', async () => {
    expect(
      await refuse(
        'DSB_ITEM_IN_USE: this item already has stock or bills, so its pack size cannot change',
      ),
    ).toEqual({
      code: 'in_use',
      message: 'This item already has stock or bills, so its pack size cannot change.',
    });
    expect((await refuse('DSB_ITEM_RELABEL: converts nothing'))!.code).toBe('relabel');
    expect(await refuse('DSB_ITEM_NAME_TAKEN: an item called Soap already exists')).toEqual({
      code: 'refused',
      message: '“Soap” already exists. Give this item another name.',
    });
  });
});
