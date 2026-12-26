// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Item } from '@dsb-pro/adapters';

const api = vi.hoisted(() => ({
  getPurchaseDetail: vi.fn(),
  getPurchaseExtras: vi.fn(),
  QUICK_BILL_CHARGE: 'Items pending (quick bill)',
}));
const phone = vi.hoisted(() => ({
  listOfflinePurchases: vi.fn(async (): Promise<unknown[]> => []),
  readLocalDocument: vi.fn(async (): Promise<Blob | null> => null),
}));
vi.mock('@dsb-pro/adapters', () => api);
vi.mock('../lib/offlineSync', () => ({ listOfflinePurchases: phone.listOfflinePurchases }));
vi.mock('../lib/billDocumentStore', () => ({ readLocalDocument: phone.readLocalDocument }));
vi.mock('./BillDocumentPreview', () => ({
  BillDocumentPreview: (p: { blob?: Blob; path?: string; name: string }) => (
    <span data-photo={p.name}>{p.blob ? 'from the phone' : p.path}</span>
  ),
}));
import { comparedUnit } from '../lib/duplicateBill';
import { DuplicateBillSheet, type EnteredBill } from './DuplicateBillSheet';

const parle = { id: 'i1', name: 'Parle G', unit1: 'CTN', unit2: 'PC', conv1: 120 } as Item;
const host = document.createElement('div');
document.body.append(host);
beforeEach(() => {
  phone.listOfflinePurchases.mockResolvedValue([]);
  phone.readLocalDocument.mockResolvedValue(null);
});
afterEach(() => act(() => render(null, host)));

const line = (level: 1 | 2, pack?: number) => ({
  itemId: 'i1',
  name: 'Parle G',
  qty: '2',
  ...comparedUnit(parle, level, pack),
  unitPricePaise: 58000,
});
async function show(lines: EnteredBill['lines'], photos: EnteredBill['photos'] = []) {
  const entered: EnteredBill = {
    supplierName: 'Acme',
    billNo: null,
    businessDate: '2026-12-26',
    totalPaise: 116000,
    lines,
    photos,
    as: 'new',
    paymentType: 'credit',
  };
  await act(async () => {
    render(
      <DuplicateBillSheet
        shopId="s1"
        items={[parle]}
        matches={[
          {
            reason: 'total',
            bill: {
              id: 'b1',
              partyId: 'p1',
              billNo: null,
              businessDate: '2026-12-25',
              totalPaise: 116000,
            },
          },
        ]}
        entered={entered}
        canAddItems
        onAnswer={() => {}}
      />,
      host,
    );
  });
  await vi.waitFor(() => expect(host.querySelector('[data-testid="dup-agree"]')).toBeTruthy());
  return host.querySelector('[data-testid="dup-agree"]')!.textContent;
}
const saved = (conv1: number | null, level = 1) => {
  api.getPurchaseDetail.mockResolvedValue({
    bill: { id: 'b1', created_at: '2026-12-25T10:00:00Z' },
    lines: [
      {
        item_id: 'i1',
        item_name_snapshot: 'Parle G',
        // The server saves the plain unit; the size is a column of its own.
        unit_name_snapshot: level === 1 ? 'CTN' : 'PC',
        conv1_snapshot: conv1,
        unit_level: level,
        qty: '2.000000',
        unit_price_paise: '58000',
      },
    ],
  });
  api.getPurchaseExtras.mockResolvedValue({
    paymentType: 'credit',
    charges: [],
    images: ['t/s/b1/page.webp'],
    settlement: { status: 'unpaid', allocatedPaise: '0' },
  });
};
const queued = (pack?: number) => ({
  clientId: 'b1',
  createdAt: Date.parse('2026-12-25T10:00:00Z'),
  documentScope: 'scope:',
  documents: [{ id: 'd1', path: 't/s/b1/d1.webp' }],
  lines: [
    { itemId: 'i1', itemName: 'Parle G', qty: '2', unitName: pack ? `CTN of ${pack} PC` : 'CTN' },
  ],
  request: { lines: [{ unitLevel: 1, unitPricePaise: 58000, ...(pack ? { pack } : {}) }] },
});

test('cartons of 144 on both bills are the same line, and the size is shown', async () => {
  saved(144);
  expect(await show([line(1, 144)])).toBe('Every item is the same.');
  expect(host.textContent).toContain('2 CTN of 144 × ₹580.00');
});
test('a carton of 120 is not a carton of 144, also at the same price', async () => {
  saved(144);
  expect(await show([line(1)])).toBe('0 of 1 items are the same.');
  expect(host.textContent).toContain('2 CTN of 120 × ₹580.00');
});
test('pieces have no carton size', async () => {
  saved(144, 2);
  expect(await show([line(2)])).toBe('Every item is the same.');
  expect(host.textContent).not.toContain(' of 144');
});
test('a bill still waiting on this phone: its carton sizes and its photo, from the phone', async () => {
  phone.listOfflinePurchases.mockResolvedValue([queued(144)]);
  phone.readLocalDocument.mockResolvedValue(new Blob(['x']));
  expect(await show([line(1, 144)])).toBe('Every item is the same.');
  await vi.waitFor(() =>
    expect(host.querySelector('[data-photo="Saved bill"]')?.textContent).toBe('from the phone'),
  );
  expect(phone.readLocalDocument).toHaveBeenCalledWith('scope:', 'd1');
  await act(() => render(null, host));
  phone.listOfflinePurchases.mockResolvedValue([queued()]);
  expect(await show([line(1, 144)])).toBe('0 of 1 items are the same.');
});
test('a photo that is no longer on the phone comes from the server', async () => {
  saved(120);
  await show([line(1)], [{ scope: 'mine:', id: 'd9', path: 't/s/mine/d9.webp' }]);
  await vi.waitFor(() =>
    expect(host.querySelector('[data-photo="This bill"]')?.textContent).toBe('t/s/mine/d9.webp'),
  );
  expect(host.querySelector('[data-photo="Saved bill"]')?.textContent).toBe('t/s/b1/page.webp');
});

test('every page of the bill being entered is shown, not only the first', async () => {
  saved(120);
  await show(
    [line(1)],
    [
      { scope: 'mine:', id: 'd1', path: 't/s/mine/page1.webp' },
      { scope: 'mine:', id: 'd2', path: 't/s/mine/page2.webp' },
    ],
  );
  await vi.waitFor(() =>
    expect(
      [...host.querySelectorAll('[data-photo="This bill"]')].map((x) => x.textContent),
    ).toEqual(['t/s/mine/page1.webp', 't/s/mine/page2.webp']),
  );
});
