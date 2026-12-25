import type { DsbSyncDb } from './db';
import { soldPack } from './cartonPrices';
import type { HeldCartLine, HeldCartRecord } from './types';
import { canonicalQuantity, quantityTimesPaise } from '@dsb-pro/core';

export const HELD_CART_CLAIM_LEASE_MS = 60_000;

export type HeldCartResolvableItem = {
  id: string;
  name: string;
  unit1: string;
  unit2: string | null;
  unit3: string | null;
  conv1?: number | null;
};
export type HeldCartResolvablePrice = {
  shop_id: string | null;
  kind: string;
  unit_level: number;
  price_paise: number;
  /** Set on the price of another carton size (0109). */
  pack?: number;
};
export type ResolvedHeldCartLine<T extends HeldCartResolvableItem> = {
  item: T;
  unitLevel: 1 | 2 | 3;
  qty: string;
  priceKind: 'retail' | 'wholesale';
  unitPricePaise: number;
  discountPaise: number;
  /** a typed price (owner/manager): unitPricePaise is the typed one; the list price, if any, for the audit */
  typed?: { listPricePaise: number | null };
  /** The carton size, when it is not the item's own. */
  pack?: number;
};
export type ResolvedFreeTextLine = {
  freeText: { name: string; taxRateBp: number };
  unitLevel: 1;
  qty: string;
  priceKind: 'retail';
  unitPricePaise: number;
  discountPaise: number;
};
export type ResolvedHeldCart<T extends HeldCartResolvableItem> = {
  customerId: string;
  globalDiscount: string;
  extra: string;
  lines: Array<ResolvedHeldCartLine<T> | ResolvedFreeTextLine>;
};
export const isResolvedFreeText = <T extends HeldCartResolvableItem>(
  l: ResolvedHeldCartLine<T> | ResolvedFreeTextLine,
): l is ResolvedFreeTextLine => 'freeText' in l;

// A held cart is not posted, reserved or synced. It is durable local work that
// must survive refreshes, failed validation and a crash during resume.
export async function holdCart(
  db: DsbSyncDb,
  input: {
    shopId: string;
    label: string;
    customerId: string;
    globalDiscount: string;
    extra: string;
    lines: HeldCartLine[];
    source?: 'quick';
  },
): Promise<HeldCartRecord> {
  if (!input.lines.length) throw new Error('Cannot hold an empty cart.');
  const record: HeldCartRecord = {
    id: crypto.randomUUID(),
    shopId: input.shopId,
    createdAt: Date.now(),
    label: input.label.trim() || 'Held cart',
    customerId: input.customerId,
    globalDiscount: input.globalDiscount,
    extra: input.extra,
    lines: input.lines,
    resumeToken: null,
    resumingAt: null,
    ...(input.source ? { source: input.source } : {}),
  };
  await db.heldCarts.put(record);
  return record;
}
/**
 * Quick Bill (4 Dec 2026): one durable held cart per quick slot on this device ('quick' source, label "Quick N").
 * Saving an empty slot removes it. Refused while the POS is resuming it (an active claim), so a bill being
 * checked out can never change under the cashier.
 */
export async function saveQuickCart(
  db: DsbSyncDb,
  input: { shopId: string; slot: number; lines: HeldCartLine[] },
  now = Date.now(),
): Promise<HeldCartRecord | null> {
  const id = `quick:${input.shopId}:${input.slot}`;
  return db.transaction('rw', db.heldCarts, async () => {
    const existing = await db.heldCarts.get(id);
    if (existing?.atCheckout)
      throw new Error(
        'This quick bill is at the POS checkout. Finish the sale there, or cancel checkout.',
      );
    if (existing?.resumeToken && (existing.resumingAt ?? 0) > now - HELD_CART_CLAIM_LEASE_MS)
      throw new Error(
        'This quick bill is open at the POS checkout. Finish or cancel it there first.',
      );
    if (!input.lines.length) {
      if (existing) await db.heldCarts.delete(id);
      return null;
    }
    const record: HeldCartRecord = {
      id,
      shopId: input.shopId,
      createdAt: existing?.createdAt ?? now,
      label: `Quick ${input.slot}`,
      customerId: '',
      globalDiscount: '0',
      extra: '0',
      lines: input.lines,
      resumeToken: null,
      resumingAt: null,
      source: 'quick',
    };
    await db.heldCarts.put(record);
    return record;
  });
}
/** Quick Bill Charge (true) / cancel checkout (false). Returns false when the bill no longer exists. */
export async function setQuickCheckout(
  db: DsbSyncDb,
  id: string,
  on: boolean,
  now = Date.now(),
): Promise<boolean> {
  return db.transaction('rw', db.heldCarts, async () => {
    const r = await db.heldCarts.get(id);
    if (!r || r.source !== 'quick') return false;
    await db.heldCarts.put({ ...r, atCheckout: on ? now : null });
    return true;
  });
}
export async function listHeldCarts(
  db: DsbSyncDb,
  shopId: string,
  opts: { source?: 'pos' | 'quick' } = {},
): Promise<HeldCartRecord[]> {
  const all = (await db.heldCarts.where('shopId').equals(shopId).toArray()).sort(
    (a, b) => a.createdAt - b.createdAt,
  );
  if (opts.source === 'quick') return all.filter((r) => r.source === 'quick');
  if (opts.source === 'pos') return all.filter((r) => r.source !== 'quick');
  return all;
}
export async function getHeldCart(db: DsbSyncDb, id: string): Promise<HeldCartRecord | undefined> {
  return db.heldCarts.get(id);
}
export async function discardHeldCart(db: DsbSyncDb, id: string): Promise<void> {
  await db.heldCarts.delete(id);
}

// Claiming never removes cart contents. A second tab cannot claim an active
// lease; after 60 seconds a crashed claimant can be replaced. Completion is
// token-checked, so an expired claimant cannot delete a newer claimant's cart.
export async function claimHeldCart(
  db: DsbSyncDb,
  id: string,
  token: string,
  now = Date.now(),
  leaseMs = HELD_CART_CLAIM_LEASE_MS,
): Promise<HeldCartRecord | undefined> {
  if (!token) throw new Error('Held-cart resume token is required.');
  return db.transaction('rw', db.heldCarts, async () => {
    const record = await db.heldCarts.get(id);
    if (!record) return undefined;
    const claimedAt = record.resumingAt ?? 0;
    const active = Boolean(record.resumeToken) && claimedAt > now - leaseMs;
    if (active && record.resumeToken !== token)
      throw new Error(
        'This held cart is already being resumed. Retry shortly if the other window was closed.',
      );
    const claimed = { ...record, resumeToken: token, resumingAt: now };
    await db.heldCarts.put(claimed);
    return claimed;
  });
}
export async function releaseHeldCartClaim(
  db: DsbSyncDb,
  id: string,
  token: string,
): Promise<boolean> {
  return db.transaction('rw', db.heldCarts, async () => {
    const record = await db.heldCarts.get(id);
    if (!record || record.resumeToken !== token) return false;
    await db.heldCarts.put({ ...record, resumeToken: null, resumingAt: null });
    return true;
  });
}
export async function completeHeldCartResume(
  db: DsbSyncDb,
  id: string,
  token: string,
): Promise<boolean> {
  return db.transaction('rw', db.heldCarts, async () => {
    const record = await db.heldCarts.get(id);
    if (!record) return false;
    if (record.resumeToken !== token)
      throw new Error('Held-cart resume claim changed before cleanup. The held copy was kept.');
    await db.heldCarts.delete(id);
    return true;
  });
}

function validAdjustment(value: string, label: string) {
  if (value.trim() === '' || !Number.isFinite(Number(value)) || Number(value) < 0)
    throw new Error(`${label} is invalid in this held cart.`);
}
function unitAvailable(item: HeldCartResolvableItem, level: number) {
  return level === 1
    ? Boolean(item.unit1)
    : level === 2
      ? Boolean(item.unit2)
      : level === 3
        ? Boolean(item.unit3)
        : false;
}

// Resolve everything before the caller mutates active-cart state. This makes a
// late invalid line indistinguishable from an early one: both leave the active
// cart empty and the durable held record intact.
export async function resolveHeldCart<T extends HeldCartResolvableItem>(
  record: HeldCartRecord,
  input: {
    shopId: string;
    items: readonly T[];
    customerIds: ReadonlySet<string>;
    loadPrices: (itemId: string) => Promise<readonly HeldCartResolvablePrice[]>;
    /** Free-text lines carry a typed price: owner/manager only (0070). Default false = refuse them. */
    allowFreeText?: boolean;
  },
): Promise<ResolvedHeldCart<T>> {
  if (record.shopId !== input.shopId)
    throw new Error('This held cart belongs to a different shop.');
  if (!record.lines.length) throw new Error('This held cart has no lines.');
  if (record.customerId && !input.customerIds.has(record.customerId))
    throw new Error('The customer in this held cart is no longer available.');
  validAdjustment(record.globalDiscount, 'Invoice discount');
  validAdjustment(record.extra, 'Extra charges');
  const lines: Array<ResolvedHeldCartLine<T> | ResolvedFreeTextLine> = [];
  for (const line of record.lines) {
    if (line.freeText) {
      const ft = line.freeText;
      const name = typeof ft.name === 'string' ? ft.name.trim() : '';
      if (!input.allowFreeText)
        throw new Error(
          `"${name || 'Typed item'}" has a typed price. Ask the owner or a manager to resume this cart.`,
        );
      if (!name || name.length > 120)
        throw new Error('A typed item in this held cart has an invalid name.');
      if (!Number.isInteger(ft.taxRateBp) || ft.taxRateBp < 0 || ft.taxRateBp > 10000)
        throw new Error(`GST % is invalid for ${name}.`);
      if (!Number.isSafeInteger(ft.unitPricePaise) || ft.unitPricePaise <= 0)
        throw new Error(`Price is invalid for ${name}.`);
      if (!Number.isSafeInteger(line.discountPaise) || line.discountPaise < 0)
        throw new Error(`Line discount is invalid for ${name}.`);
      let ftQty: string;
      try {
        ftQty = canonicalQuantity(line.qty);
      } catch {
        throw new Error(`Quantity is invalid for ${name}.`);
      }
      if (!(Number(ftQty) > 0)) throw new Error(`Quantity is invalid for ${name}.`);
      if (line.discountPaise > quantityTimesPaise(ftQty, ft.unitPricePaise))
        throw new Error(`Line discount is larger than the line for ${name}.`);
      lines.push({
        freeText: { name, taxRateBp: ft.taxRateBp },
        unitLevel: 1,
        qty: ftQty,
        priceKind: 'retail',
        unitPricePaise: ft.unitPricePaise,
        discountPaise: line.discountPaise,
      });
      continue;
    }
    const item = input.items.find((candidate) => candidate.id === line.itemId);
    if (!item) throw new Error('An item in this held cart is no longer available.');
    let qty: string;
    try {
      qty = canonicalQuantity(line.qty);
    } catch {
      throw new Error(`Quantity is invalid for ${item.name}.`);
    }
    if (!unitAvailable(item, line.unitLevel))
      throw new Error(`The saved unit is no longer available for ${item.name}.`);
    if (line.priceKind !== 'retail' && line.priceKind !== 'wholesale')
      throw new Error(`Price kind is invalid for ${item.name}.`);
    if (!Number.isSafeInteger(line.discountPaise) || line.discountPaise < 0)
      throw new Error(`Line discount is invalid for ${item.name}.`);
    const typed = line.typedPricePaise;
    if (typed !== undefined) {
      if (!input.allowFreeText)
        throw new Error(
          `${item.name} has a typed price. Ask the owner or a manager to resume this cart.`,
        );
      if (!Number.isSafeInteger(typed) || typed <= 0)
        throw new Error(`Typed price is invalid for ${item.name}.`);
    }
    const pack = soldPack(item, line.unitLevel, line.pack);
    const prices = await input.loadPrices(item.id);
    const matching = prices.filter(
      (price) =>
        price.kind === line.priceKind && price.unit_level === line.unitLevel && price.pack === pack,
    );
    const chosen =
      matching.find((price) => price.shop_id === input.shopId) ??
      matching.find((price) => price.shop_id === null);
    const list =
      chosen && Number.isSafeInteger(chosen.price_paise) && chosen.price_paise >= 0
        ? chosen.price_paise
        : null;
    if (list === null && typed === undefined)
      throw new Error(
        `No active ${line.priceKind} price for ${item.name}${pack === undefined ? '' : ` (${item.unit1} of ${pack})`}.`,
      );
    const unitPricePaise = typed ?? list!;
    if (!(Number(qty) > 0)) throw new Error(`Quantity is invalid for ${item.name}.`);
    if (line.discountPaise > quantityTimesPaise(qty, unitPricePaise))
      throw new Error(`Line discount is larger than the line for ${item.name}.`);
    lines.push({
      item,
      unitLevel: line.unitLevel,
      qty,
      priceKind: line.priceKind,
      unitPricePaise,
      discountPaise: line.discountPaise,
      ...(typed !== undefined ? { typed: { listPricePaise: list } } : {}),
      ...(pack === undefined ? {} : { pack }),
    });
  }
  return {
    customerId: record.customerId,
    globalDiscount: record.globalDiscount,
    extra: record.extra,
    lines,
  };
}
