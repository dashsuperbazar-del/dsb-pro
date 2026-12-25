import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { DsbSyncDb } from './db';
import {
  HELD_CART_CLAIM_LEASE_MS,
  claimHeldCart,
  completeHeldCartResume,
  getHeldCart,
  holdCart,
  listHeldCarts,
  releaseHeldCartClaim,
  saveQuickCart,
  setQuickCheckout,
  resolveHeldCart,
} from './heldCarts';
import type { HeldCartRecord } from './types';

const opened: DsbSyncDb[] = [];
function db(name = crypto.randomUUID()) {
  const value = new DsbSyncDb(`held-cart-test-${name}`);
  opened.push(value);
  return value;
}
afterEach(async () => {
  for (const value of opened.splice(0)) {
    value.close();
    await value.delete();
  }
});
const input = {
  shopId: 'shop-1',
  label: 'Table 3',
  customerId: 'customer-1',
  globalDiscount: '1.25',
  extra: '2.50',
  lines: [
    {
      itemId: 'item-1',
      unitLevel: 1 as const,
      qty: 2,
      priceKind: 'retail' as const,
      discountPaise: 25,
    },
  ],
};

describe('held-cart durable claims', () => {
  it('survives close and reopen without changing its contents', async () => {
    const name = crypto.randomUUID(),
      first = db(name);
    await first.open();
    const held = await holdCart(first, input);
    first.close();
    const reopened = db(name);
    await reopened.open();
    expect(await listHeldCarts(reopened, 'shop-1')).toEqual([held]);
  });
  it('allows exactly one concurrent claimant without deleting the cart', async () => {
    const value = db();
    await value.open();
    const held = await holdCart(value, input);
    const results = await Promise.allSettled([
      claimHeldCart(value, held.id, 'token-a', 1000),
      claimHeldCart(value, held.id, 'token-b', 1000),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(await getHeldCart(value, held.id)).toMatchObject({ id: held.id, lines: held.lines });
  });
  it('recovers a stale lease and prevents its former owner from deleting', async () => {
    const value = db();
    await value.open();
    const held = await holdCart(value, input);
    await claimHeldCart(value, held.id, 'old-token', 1000);
    await expect(
      claimHeldCart(value, held.id, 'new-token', 1000 + HELD_CART_CLAIM_LEASE_MS - 1),
    ).rejects.toThrow(/already being resumed/);
    await expect(
      claimHeldCart(value, held.id, 'new-token', 1000 + HELD_CART_CLAIM_LEASE_MS),
    ).resolves.toMatchObject({ resumeToken: 'new-token' });
    expect(await releaseHeldCartClaim(value, held.id, 'old-token')).toBe(false);
    await expect(completeHeldCartResume(value, held.id, 'old-token')).rejects.toThrow(
      /claim changed/,
    );
    expect(await completeHeldCartResume(value, held.id, 'new-token')).toBe(true);
    expect(await getHeldCart(value, held.id)).toBeUndefined();
  });
  it('releases a handled failure without losing saved work', async () => {
    const value = db();
    await value.open();
    const held = await holdCart(value, input);
    await claimHeldCart(value, held.id, 'token-a', 1000);
    expect(await releaseHeldCartClaim(value, held.id, 'token-a')).toBe(true);
    expect(await getHeldCart(value, held.id)).toEqual(held);
  });
});

const item = { id: 'item-1', name: 'Tea', unit1: 'case', unit2: 'pack', unit3: 'piece' };
const record = (lines: HeldCartRecord['lines'] = input.lines): HeldCartRecord => ({
  id: 'held-1',
  shopId: 'shop-1',
  createdAt: 1,
  label: 'Saved',
  customerId: 'customer-1',
  globalDiscount: '1.25',
  extra: '2.50',
  lines,
});
const price = { shop_id: 'shop-1', kind: 'retail', unit_level: 1, price_paise: 1000 };
const context = {
  shopId: 'shop-1',
  items: [item],
  customerIds: new Set(['customer-1']),
  loadPrices: async () => [price],
};

describe('held-cart all-or-nothing resolution', () => {
  it('preserves customer, adjustments, quantity, kind, discount and current price', async () => {
    await expect(resolveHeldCart(record(), context)).resolves.toEqual({
      customerId: 'customer-1',
      globalDiscount: '1.25',
      extra: '2.50',
      lines: [
        {
          item,
          unitLevel: 1,
          qty: '2',
          priceKind: 'retail',
          unitPricePaise: 1000,
          discountPaise: 25,
        },
      ],
    });
  });
  it('brings a carton of 144 back as 144, at its own price', async () => {
    const parle = { ...item, unit2: 'PC', conv1: 120 };
    const sized = { ...input.lines[0]!, pack: 144 };
    const at = (lines: HeldCartRecord['lines'], prices: object[]) =>
      resolveHeldCart(record(lines), {
        ...context,
        items: [parle],
        loadPrices: async () => prices as never,
      });
    const both = [price, { ...price, pack: 144, price_paise: 1200 }];
    expect((await at([sized, input.lines[0]!], both)).lines).toMatchObject([
      { pack: 144, unitPricePaise: 1200 },
      { unitPricePaise: 1000 },
    ]);
    expect((await at([{ ...sized, pack: 120 }], both)).lines[0]).toMatchObject({
      unitPricePaise: 1000,
    });
    await expect(at([sized], [price])).rejects.toThrow(/No active retail price.*of 144/);
    await expect(at([{ ...sized, unitLevel: 2 }], both)).rejects.toThrow(/carton size/);
  });
  it('rejects missing item, missing price, invalid unit and failed lookup', async () => {
    await expect(resolveHeldCart(record(), { ...context, items: [] })).rejects.toThrow(
      /item.*no longer available/i,
    );
    await expect(
      resolveHeldCart(record(), { ...context, loadPrices: async () => [] }),
    ).rejects.toThrow(/No active retail price/);
    await expect(
      resolveHeldCart(record([{ ...input.lines[0], unitLevel: 3 }]), {
        ...context,
        items: [{ ...item, unit3: null }],
      }),
    ).rejects.toThrow(/unit.*no longer available/i);
    await expect(
      resolveHeldCart(record(), {
        ...context,
        loadPrices: async () => {
          throw new Error('lookup failed');
        },
      }),
    ).rejects.toThrow('lookup failed');
  });
  it('does not return a partial candidate when a later line is invalid', async () => {
    const lines = [input.lines[0], { ...input.lines[0], itemId: 'missing' }];
    await expect(resolveHeldCart(record(lines), context)).rejects.toThrow(
      /item.*no longer available/i,
    );
  });
  it('rejects wrong shop, missing customer, invalid quantity and invalid discounts', async () => {
    await expect(resolveHeldCart({ ...record(), shopId: 'other-shop' }, context)).rejects.toThrow(
      /different shop/,
    );
    await expect(resolveHeldCart(record(), { ...context, customerIds: new Set() })).rejects.toThrow(
      /customer.*no longer available/i,
    );
    await expect(resolveHeldCart(record([{ ...input.lines[0], qty: 0 }]), context)).rejects.toThrow(
      /Quantity is invalid/,
    );
    await expect(resolveHeldCart({ ...record(), globalDiscount: '-1' }, context)).rejects.toThrow(
      /Invoice discount is invalid/,
    );
    await expect(
      resolveHeldCart(record([{ ...input.lines[0], discountPaise: 0.5 }]), context),
    ).rejects.toThrow(/Line discount is invalid/);
  });
});

describe('Quick Bill held carts (4 Dec 2026)', () => {
  const ft = {
    itemId: '',
    unitLevel: 1 as const,
    qty: '1',
    priceKind: 'retail' as const,
    discountPaise: 0,
    freeText: { name: 'Misc', taxRateBp: 500, unitPricePaise: 2000 },
  };
  it('old records without source/freeText still resolve unchanged', async () => {
    const old = record();
    delete (old as { source?: string }).source;
    await expect(resolveHeldCart(old, context)).resolves.toMatchObject({
      lines: [{ item, unitPricePaise: 1000 }],
    });
  });
  it('maps a free-text line only where typed prices are allowed', async () => {
    await expect(resolveHeldCart(record([...input.lines, ft]), context)).rejects.toThrow(
      /typed price.*owner or a manager/,
    );
    await expect(
      resolveHeldCart(record([...input.lines, ft]), { ...context, allowFreeText: true }),
    ).resolves.toMatchObject({
      lines: [
        { item, unitPricePaise: 1000 },
        {
          freeText: { name: 'Misc', taxRateBp: 500 },
          unitLevel: 1,
          qty: '1',
          priceKind: 'retail',
          unitPricePaise: 2000,
          discountPaise: 0,
        },
      ],
    });
  });
  it('rejects a damaged free-text line', async () => {
    const ctx = { ...context, allowFreeText: true };
    await expect(
      resolveHeldCart(record([{ ...ft, freeText: { ...ft.freeText, name: ' ' } }]), ctx),
    ).rejects.toThrow(/invalid name/);
    await expect(
      resolveHeldCart(record([{ ...ft, freeText: { ...ft.freeText, unitPricePaise: 0 } }]), ctx),
    ).rejects.toThrow(/Price is invalid/);
    await expect(
      resolveHeldCart(record([{ ...ft, freeText: { ...ft.freeText, taxRateBp: 10001 } }]), ctx),
    ).rejects.toThrow(/GST/);
    await expect(resolveHeldCart(record([{ ...ft, qty: 'x' }]), ctx)).rejects.toThrow(/Quantity/);
  });
  it('a typed catalog price (price rule): owner/manager only, list price kept for the audit', async () => {
    const typed = { ...input.lines[0]!, typedPricePaise: 5900, discountPaise: 1 };
    await expect(resolveHeldCart(record([typed]), context)).rejects.toThrow(
      /typed price.*owner or a manager/,
    );
    const ctx = { ...context, allowFreeText: true };
    await expect(resolveHeldCart(record([typed]), ctx)).resolves.toMatchObject({
      lines: [{ item, unitPricePaise: 5900, discountPaise: 1, typed: { listPricePaise: 1000 } }],
    });
    // no list price: still resolves at the typed price
    await expect(
      resolveHeldCart(record([typed]), { ...ctx, loadPrices: async () => [] }),
    ).resolves.toMatchObject({
      lines: [{ unitPricePaise: 5900, typed: { listPricePaise: null } }],
    });
    for (const bad of [0, -5, 1.5])
      await expect(
        resolveHeldCart(record([{ ...typed, typedPricePaise: bad }]), ctx),
      ).rejects.toThrow(/Typed price is invalid/);
    // a plain line without a list price is still refused
    await expect(resolveHeldCart(record(), { ...ctx, loadPrices: async () => [] })).rejects.toThrow(
      /No active/,
    );
  });
  it('quick carts are listed only for Quick Bill', async () => {
    const value = db();
    await value.open();
    const pos = await holdCart(value, input);
    const quick = await holdCart(value, { ...input, label: 'Quick 1', source: 'quick' });
    expect((await listHeldCarts(value, 'shop-1', { source: 'pos' })).map((r) => r.id)).toEqual([
      pos.id,
    ]);
    expect((await listHeldCarts(value, 'shop-1', { source: 'quick' })).map((r) => r.id)).toEqual([
      quick.id,
    ]);
    expect(await listHeldCarts(value, 'shop-1')).toHaveLength(2);
  });
});

describe('saveQuickCart', () => {
  const line = {
    itemId: 'item-1',
    unitLevel: 1 as const,
    qty: '2',
    priceKind: 'retail' as const,
    discountPaise: 0,
  };
  it('one record per slot, updated in place, empty removes it', async () => {
    const value = db();
    await value.open();
    const a = await saveQuickCart(value, { shopId: 'shop-1', slot: 1, lines: [line] }, 100);
    const b = await saveQuickCart(value, { shopId: 'shop-1', slot: 1, lines: [line, line] }, 200);
    expect(b).toMatchObject({ id: a!.id, createdAt: 100, label: 'Quick 1', source: 'quick' });
    expect(await listHeldCarts(value, 'shop-1', { source: 'quick' })).toHaveLength(1);
    expect(await listHeldCarts(value, 'shop-1', { source: 'pos' })).toHaveLength(0);
    expect(await saveQuickCart(value, { shopId: 'shop-1', slot: 1, lines: [] }, 300)).toBeNull();
    expect(await listHeldCarts(value, 'shop-1')).toHaveLength(0);
  });
  it('refuses to change a bill the POS is resuming, until the lease ends', async () => {
    const value = db();
    await value.open();
    const a = await saveQuickCart(value, { shopId: 'shop-1', slot: 2, lines: [line] }, 1000);
    await claimHeldCart(value, a!.id, 't', 1000);
    await expect(
      saveQuickCart(value, { shopId: 'shop-1', slot: 2, lines: [] }, 1001),
    ).rejects.toThrow(/open at the POS/);
    await expect(
      saveQuickCart(
        value,
        { shopId: 'shop-1', slot: 2, lines: [line] },
        1000 + HELD_CART_CLAIM_LEASE_MS,
      ),
    ).resolves.toMatchObject({ resumeToken: null });
  });
});

describe('quick checkout lock', () => {
  it('Charge locks the bill against edits until checkout is cancelled', async () => {
    const value = db();
    await value.open();
    const line = {
      itemId: 'item-1',
      unitLevel: 1 as const,
      qty: '2',
      priceKind: 'retail' as const,
      discountPaise: 0,
    };
    const a = await saveQuickCart(value, { shopId: 'shop-1', slot: 3, lines: [line] });
    expect(await setQuickCheckout(value, a!.id, true, 5)).toBe(true);
    await expect(
      saveQuickCart(value, { shopId: 'shop-1', slot: 3, lines: [line, line] }),
    ).rejects.toThrow(/at the POS checkout/);
    expect(await setQuickCheckout(value, a!.id, false)).toBe(true);
    await expect(
      saveQuickCart(value, { shopId: 'shop-1', slot: 3, lines: [line, line] }),
    ).resolves.toMatchObject({ lines: [line, line] });
    expect(await setQuickCheckout(value, 'nope', true)).toBe(false);
  });
});
