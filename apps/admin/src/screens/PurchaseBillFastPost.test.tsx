// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import 'fake-indexeddb/auto';
import { InventoryScreen } from './InventoryScreen';
import { removeLocalDocument, saveLocalDocument } from '../lib/billDocumentStore';
import { shopContext } from '../lib/shopContext';
import { resetCatalogDirtyForTests } from '../lib/catalogRead';

// Fast post: once the server has confirmed the bill the form is free at once; the stock reload, sale prices
// and list refresh finish in the background. The duplicate check never waits more than a moment.
const TENANT = 'a0000000-0000-0000-0000-000000000001';
const SHOP = 'a0000000-0000-0000-0000-000000000002';
const api = vi.hoisted(() => ({
  BILL_DOCUMENT_PATH:
    /^([0-9a-f-]{36})\/([0-9a-f-]{36})\/([0-9a-f-]{36})\/([0-9a-f-]{36})\.(webp|pdf)$/,
  billDocumentPath: vi.fn(
    (tenant, shop, client, id, mime) =>
      `${tenant}/${shop}/${client}/${id}.${mime === 'application/pdf' ? 'pdf' : 'webp'}`,
  ),
  billDocumentHash: vi.fn().mockResolvedValue('a'.repeat(64)),
  uploadBillDocument: vi.fn().mockResolvedValue(undefined),
  readBillDocument: vi.fn(),
  onAuthStateChange: vi.fn().mockReturnValue(() => {}),
  getSession: vi.fn().mockResolvedValue({ user: { id: 'user' } }),
  getCurrentMembership: vi.fn(),
  getDefaultShopId: vi.fn(),
  getShopBusinessDate: vi.fn().mockResolvedValue('2026-10-12'),
  listItems: vi.fn(),
  listParties: vi.fn(),
  listStock: vi.fn().mockResolvedValue([]),
  listCurrentPrices: vi.fn().mockResolvedValue([]),
  setItemPrice: vi.fn(),
  listPurchaseHistory: vi.fn().mockResolvedValue([]),
  listExpiryMarks: vi.fn().mockResolvedValue({}),
  setPurchaseLineExpiry: vi.fn(),
  getPurchaseDetail: vi.fn(),
  listSupplierPurchaseLines: vi.fn().mockResolvedValue([]),
  listSupplierBillsForDuplicateCheck: vi.fn().mockResolvedValue([]),
  findSupplierBillDuplicates: vi.fn().mockResolvedValue([]),
  getPurchaseExtras: vi.fn(),
  postPurchaseOutcome: vi.fn(),
  postPurchaseV2Outcome: vi.fn(),
  postQuickPurchaseOutcome: vi.fn(),
  editPurchaseBillOutcome: vi.fn(),
  getPurchaseBillVersion: vi.fn().mockResolvedValue('v1'),
  QUICK_BILL_CHARGE: 'Items pending (quick bill)',
  listAiDrafts: vi.fn().mockResolvedValue([]),
  rejectAiDraft: vi.fn().mockResolvedValue(undefined),
  listItemPurchasePrices: vi.fn().mockResolvedValue([]),
  listItemSaleMovements: vi.fn().mockResolvedValue({ sales: [], returns: [], truncated: false }),
}));
vi.mock('@dsb-pro/adapters', () => api);
const offline = vi.hoisted(() => ({
  cartonPricesOf: vi.fn(async (): Promise<unknown[]> => []),
  cartonPricesNow: vi.fn(async (): Promise<unknown[]> => []),
  saveCartonPrice: vi.fn(async () => 'cp'),
  saveSalePrices: vi.fn(
    async (_shop: string, prices: { clientId: string }[]) =>
      new Map<string, string | null>(prices.map((p) => [p.clientId, null])),
  ),
  keptCartonSizes: vi.fn(async () => null),
  keepCartonSizes: vi.fn(async () => undefined),
  getSyncedOfflineCatalog: vi.fn(),
  runSyncNow: vi.fn(),
  // Offline purchases (docs/OFFLINE_PURCHASES_PLAN.md).
  cacheOfflineSuppliers: vi.fn(async () => undefined),
  listOfflinePurchases: vi.fn(async () => []),
  listOfflineItems: vi.fn(async () => []),
  listOfflineBillChanges: vi.fn(async () => []),
  closeRejectedBillChange: vi.fn(),
  queueBillChangeOffline: vi.fn(),
  queueItemOffline: vi.fn(),
  queuePurchaseOffline: vi.fn(),
  closeRejectedPurchase: vi.fn(),
  getOfflineSuppliers: vi.fn(async () => null),
  getOfflineSuppliersSavedAt: vi.fn(async () => null),
  getOfflineStock: vi.fn(async () => []),
  getOfflineItems: vi.fn(async () => []),
  getOfflineBusinessDate: vi.fn(async () => null),
  getOfflineRuntimeIdentity: vi.fn(() => null),
  waitForOfflineRuntime: vi.fn(async () => undefined),
}));
vi.mock('../lib/offlineSync', () => offline);
const router = vi.hoisted(() => ({ route: vi.fn() }));
vi.mock('preact-router', async (real) => ({ ...(await real<object>()), ...router }));
const host = document.createElement('div');
const itemA = { id: 'a', name: 'Item A', unit1: 'piece', min_stock: 0 };
let onLine = true;
beforeEach(() => {
  shopContext.invalidate();
  resetCatalogDirtyForTests();
  offline.getSyncedOfflineCatalog.mockResolvedValue(null);
  offline.runSyncNow.mockResolvedValue(undefined);
  api.getCurrentMembership.mockResolvedValue({ tenantId: TENANT, role: 'owner' });
  api.getDefaultShopId.mockResolvedValue(SHOP);
  api.listItems.mockResolvedValue([itemA]);
  api.findSupplierBillDuplicates.mockResolvedValue([]);
  api.listSupplierBillsForDuplicateCheck.mockResolvedValue([]);
  api.listParties.mockResolvedValue([{ id: 'p1', name: 'Acme' }]);
  onLine = true;
  vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => onLine);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  document.body.append(host);
});
afterEach(() => {
  act(() => render(null, host));
  vi.clearAllMocks();
  localStorage.clear();
  vi.restoreAllMocks();
});

async function setField(sel: string, value: string, event = 'input') {
  await act(async () => {
    const el = host.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(sel)!;
    el.value = value;
    el.dispatchEvent(new Event(event, { bubbles: true }));
  });
}
const label = (text: string) => `[aria-label="${text}"]`;
const button = (text: string, root: ParentNode = host) =>
  [...root.querySelectorAll('button')].find((b) => b.textContent === text)!;
const click = (el: HTMLElement) => act(async () => el.click());
const postButton = () => host.querySelector<HTMLButtonElement>('.bill-bar button.primary')!;
async function mountEditor() {
  await act(async () => {
    render(<InventoryScreen purchaseOnly />, host);
  });
  await vi.waitFor(() =>
    expect(host.querySelector('select[name="partyId"] option[value="p1"]')).not.toBeNull(),
  );
  await vi.waitFor(() =>
    expect(host.querySelector<HTMLInputElement>('input[name="date"]')!.value).toBe('2026-10-12'),
  );
}
async function item(
  n: number,
  qty: string,
  rate: string,
  more: { disc?: string; gst?: string } = {},
) {
  if (n > 1) await click(button('+ Add item'));
  await setField(label(`Item ${n} name`), 'Item A');
  await click(button('Item A', host.querySelector(label(`Matches for item ${n}`))!));
  await setField(label(`Item ${n} quantity`), qty);
  await setField(label(`Item ${n} rate ₹`), rate);
  if (more.disc !== undefined) await setField(label(`Item ${n} discount %`), more.disc);
  if (more.gst !== undefined) await setField(label(`Item ${n} GST %`), more.gst);
}

const committed = () => ({
  kind: 'committed',
  value: {
    billId: 'bill-1',
    paymentId: null,
    totalPaise: 1000,
    roundOffPaise: 0,
    businessDate: '2026-10-12',
  },
});
// Makes the NEXT n catalogue reads (the reload after a post) wait until released.
function slowReloads(n: number) {
  const gates: { release: () => void; fail: (e: Error) => void }[] = [];
  for (let i = 0; i < n; i++)
    api.listItems.mockImplementationOnce(
      () =>
        new Promise((resolve, reject) => {
          gates.push({ release: () => resolve([itemA]), fail: reject });
        }),
    );
  return gates;
}
const busyLabel = () => postButton().textContent;

test('the form is free and the message is shown while the stock reload is still running', async () => {
  await mountEditor();
  await item(1, '1', '10');
  const gates = slowReloads(1);
  api.postPurchaseV2Outcome.mockResolvedValue(committed());
  await click(postButton());
  // The stock moves with the bill on the server: it is said at once, not after the lists have been read again.
  await vi.waitFor(() =>
    expect(host.textContent).toContain('Purchase posted (1 item) and stock updated.'),
  );
  expect(busyLabel()).not.toBe('Posting…');
  expect(host.querySelector<HTMLInputElement>(label('Item 1 name'))!.value).toBe('');
  await vi.waitFor(() => expect(gates).toHaveLength(1));
  await act(async () => gates[0]!.release());
  expect(host.textContent).toContain('Purchase posted (1 item) and stock updated.');
});

test('a failed stock reload is still reported, after the bill was announced as posted', async () => {
  await mountEditor();
  await item(1, '1', '10');
  const gates = slowReloads(1);
  api.postPurchaseV2Outcome.mockResolvedValue(committed());
  await click(postButton());
  await vi.waitFor(() => expect(gates).toHaveLength(1));
  expect(host.textContent).not.toContain('Refresh failed');
  await act(async () => gates[0]!.fail(new Error('network down')));
  await vi.waitFor(() => expect(host.textContent).toContain('Refresh failed: network down'));
  expect(host.textContent).toContain('Purchase posted (1 item) and stock updated.');
});

test('a second post while the first reload is in flight is safe: both posted, the late first reload stays silent', async () => {
  await mountEditor();
  await item(1, '1', '10');
  const gates = slowReloads(2);
  api.postPurchaseV2Outcome.mockResolvedValue(committed());
  await click(postButton());
  await vi.waitFor(() => expect(gates).toHaveLength(1));
  await item(1, '2', '11');
  await item(2, '1', '5');
  await click(postButton());
  await vi.waitFor(() => expect(api.postPurchaseV2Outcome).toHaveBeenCalledTimes(2));
  const [first, second] = api.postPurchaseV2Outcome.mock.calls.map(([r]) => r);
  expect(second.clientId).not.toBe(first.clientId);
  await vi.waitFor(() => expect(gates).toHaveLength(2));
  // The first reload ends late: the message of the newer post stays.
  await act(async () => gates[0]!.release());
  expect(host.textContent).toContain('Purchase posted (2 items) and stock updated.');
  await act(async () => gates[1]!.release());
  expect(host.textContent).toContain('Purchase posted (2 items) and stock updated.');
  expect(host.textContent).not.toContain('Purchase posted (1 item)');
});

const opened = () => router.route.mock.calls.map(([to]) => to as string);
async function postWithPrice() {
  api.listCurrentPrices.mockResolvedValue([]);
  await mountEditor();
  await item(1, '1', '10');
  await setField(label('Item 1 retail ₹'), '12.50');
  api.postPurchaseV2Outcome.mockResolvedValue(committed());
  const gates = slowReloads(1);
  await click(postButton());
  return gates;
}

test('owner, 26 Dec: the bill opens once its prices are saved, not after the lists have been read again', async () => {
  let save = () => {};
  offline.saveSalePrices.mockImplementationOnce(
    (_shop, prices) =>
      new Promise((done) => (save = () => done(new Map(prices.map((p) => [p.clientId, null]))))),
  );
  const gates = await postWithPrice();
  await vi.waitFor(() =>
    expect(host.textContent).toContain(
      'Purchase posted (1 item) and stock updated. Saving 1 sale price…',
    ),
  );
  expect(opened()).toEqual([]);
  await act(async () => save());
  await vi.waitFor(() => expect(opened()).toEqual(['/purchases?bill=bill-1']));
  await vi.waitFor(() => expect(gates).toHaveLength(1)); // the lists are still being read
  await act(async () => gates[0]!.release());
  await vi.waitFor(() => expect(host.textContent).toContain('Sale price updated: 1.'));
  expect(opened()).toHaveLength(1);
});

test('a price that was not saved keeps the form open with its Retry', async () => {
  offline.saveSalePrices.mockRejectedValueOnce(new Error('network down'));
  await postWithPrice();
  await vi.waitFor(() =>
    expect(host.textContent).toContain('Bill saved. Sale price not updated for Item A'),
  );
  expect(opened()).toEqual([]);
});

test('a reload that ends after the screen is gone does not touch it', async () => {
  await mountEditor();
  await item(1, '1', '10');
  const gates = slowReloads(1);
  api.postPurchaseV2Outcome.mockResolvedValue(committed());
  await click(postButton());
  await vi.waitFor(() => expect(gates).toHaveLength(1));
  await act(async () => render(null, host));
  await act(async () => gates[0]!.release());
  expect(host.textContent).toBe('');
});

test('a slow supplier-bill read delays Post by at most about a second and a half, and never blocks it', async () => {
  api.listSupplierBillsForDuplicateCheck.mockImplementation(() => new Promise(() => {}));
  await mountEditor();
  await setField('select[name="partyId"]', 'p1', 'change');
  await item(1, '1', '10');
  api.postPurchaseV2Outcome.mockResolvedValue(committed());
  const started = Date.now();
  await click(postButton());
  await vi.waitFor(() => expect(api.postPurchaseV2Outcome).toHaveBeenCalledTimes(1), {
    timeout: 4000,
  });
  const waited = Date.now() - started;
  expect(waited).toBeGreaterThanOrEqual(1400);
  expect(waited).toBeLessThan(3000);
  expect(window.confirm).not.toHaveBeenCalled();
});

test('the supplier bills are read when the supplier is chosen, so Post does not wait for them', async () => {
  api.listSupplierBillsForDuplicateCheck.mockResolvedValue([
    {
      id: 'old-1',
      status: 'POSTED',
      bill_no: 'INV-9',
      business_date: '2026-10-10',
      total_paise: 1000,
    },
  ]);
  await mountEditor();
  await setField('select[name="partyId"]', 'p1', 'change');
  await vi.waitFor(() => expect(api.listSupplierBillsForDuplicateCheck).toHaveBeenCalledTimes(1));
  await item(1, '1', '10');
  await setField('input[name="billNo"]', 'inv-9');
  api.postPurchaseV2Outcome.mockResolvedValue(committed());
  await click(postButton());
  await vi.waitFor(() => expect(sheet()?.textContent).toContain('INV-9'));
  // The read was reused for the check (not repeated at Post time).
  expect(api.listSupplierBillsForDuplicateCheck).toHaveBeenCalledTimes(1);
  await answer('Different bill: post it');
  await vi.waitFor(() => expect(api.postPurchaseV2Outcome).toHaveBeenCalledTimes(1));
});

test('a bill voided on another device does not raise the duplicate warning (backlog 0070)', async () => {
  api.listSupplierBillsForDuplicateCheck.mockResolvedValue([
    {
      id: 'old-1',
      status: 'VOID',
      bill_no: 'INV-9',
      business_date: '2026-10-10',
      total_paise: 1000,
    },
  ]);
  await mountEditor();
  await setField('select[name="partyId"]', 'p1', 'change');
  await vi.waitFor(() => expect(api.listSupplierBillsForDuplicateCheck).toHaveBeenCalledTimes(1));
  await item(1, '1', '10');
  await setField('input[name="billNo"]', 'inv-9');
  api.postPurchaseV2Outcome.mockResolvedValue(committed());
  await click(postButton());
  await vi.waitFor(() => expect(api.postPurchaseV2Outcome).toHaveBeenCalledTimes(1));
  expect(window.confirm).not.toHaveBeenCalled();
});

const deepRow = (over = {}) => ({
  id: 'ancient-1',
  status: 'POSTED',
  bill_no: 'INV-9',
  business_date: '2025-01-10',
  total_paise: '7777',
  ...over,
});
async function postWithBillNo(no: string) {
  await mountEditor();
  await setField('select[name="partyId"]', 'p1', 'change');
  await vi.waitFor(() => expect(api.listSupplierBillsForDuplicateCheck).toHaveBeenCalled());
  await item(1, '1', '10');
  await setField('input[name="billNo"]', no);
  api.postPurchaseV2Outcome.mockResolvedValue(committed());
  await click(postButton());
}

// Owner, 26 Dec: the saved bill opens beside this one, and what happens next is the user's answer.
const sheet = () =>
  host.querySelector<HTMLElement>('[role="dialog"][aria-label="Is this the same bill?"]');
const answer = async (text: string) => {
  await vi.waitFor(() => expect(button(text, sheet()!)).toBeTruthy());
  await click(button(text, sheet()!));
};
const savedLine = (over = {}) => ({
  id: 'l1',
  item_id: 'a',
  line_no: 1,
  item_name_snapshot: 'Item A',
  unit_name_snapshot: 'piece',
  conv1_snapshot: null,
  conv2_snapshot: null,
  unit_level: 1,
  qty: '1.000000',
  unit_price_paise: '1000',
  line_total_paise: '1000',
  ...over,
});
function savedBill(lines: object[], over: { bill?: object; extras?: object } = {}) {
  api.findSupplierBillDuplicates.mockResolvedValue([deepRow()]);
  api.getPurchaseDetail.mockResolvedValue({
    bill: {
      ...deepRow(),
      party_id: 'p1',
      created_at: '2025-01-10T06:00:00Z',
      discount_paise: '0',
      extra_charges_paise: '0',
      ...over.bill,
    },
    lines,
    balance: null,
  });
  api.getPurchaseExtras.mockResolvedValue({
    paymentType: 'credit',
    notes: null,
    lines: [],
    charges: [],
    images: [],
    settlement: { status: 'unpaid', allocatedPaise: '0' },
    ...over.extras,
  });
}
const quickExtras = {
  charges: [{ lineNo: 1, label: 'Items pending (quick bill)', amountPaise: '7777' }],
};

test('a bill number older than the latest-1,000 list opens the saved bill beside this one; "Different bill" posts it', async () => {
  savedBill([savedLine(), savedLine({ id: 'l2', item_id: 'z', item_name_snapshot: 'Item Z' })]);
  await postWithBillNo('inv-9');
  await vi.waitFor(() => expect(sheet()?.textContent).toContain('1 of 2 items are the same'));
  // The lookup was asked for this supplier and bill number, and the bill it found was opened.
  expect(api.findSupplierBillDuplicates.mock.calls[0]!.slice(1, 3)).toEqual(['p1', 'inv-9']);
  expect(api.getPurchaseDetail).toHaveBeenCalledWith(SHOP, 'ancient-1');
  expect(sheet()!.textContent).toContain(
    'Acme already has a saved bill with the same bill number, but another total',
  );
  expect(sheet()!.textContent).toContain('10 Jan 2025');
  expect(sheet()!.textContent).toContain('₹77.77');
  expect(sheet()!.textContent).toContain('Item Z');
  // Nothing is posted, and the form cannot change, while it is being compared.
  expect(api.postPurchaseV2Outcome).not.toHaveBeenCalled();
  expect(postButton().disabled).toBe(true);
  await answer('Different bill: post it');
  await vi.waitFor(() => expect(api.postPurchaseV2Outcome).toHaveBeenCalledTimes(1));
  expect(sheet()).toBeNull();
});

test('going back posts nothing and keeps the entry as typed', async () => {
  savedBill([savedLine()]);
  await postWithBillNo('INV-9');
  await answer('Go back and check my entry');
  await vi.waitFor(() => expect(sheet()).toBeNull());
  expect(api.postPurchaseV2Outcome).not.toHaveBeenCalled();
  expect(host.querySelector<HTMLInputElement>('input[name="billNo"]')!.value).toBe('INV-9');
  expect(postButton().disabled).toBe(false);
});

test('"Same bill" removes this entry and its AI draft after a yes, and posts nothing', async () => {
  savedBill([savedLine()]);
  await postWithBillNo('INV-9');
  const drafts = Object.keys(localStorage).filter((k) => localStorage[k].includes('INV-9'));
  expect(drafts).toHaveLength(1);
  const id = JSON.parse(localStorage[drafts[0]!]).clientId as string;
  api.listAiDrafts.mockResolvedValue([{ id: 'someone-else' }, { id }]);
  // No: the entry stays.
  vi.mocked(window.confirm).mockReturnValueOnce(false);
  await answer('Same bill: remove this entry');
  await vi.waitFor(() => expect(sheet()).toBeNull());
  expect(host.querySelector<HTMLInputElement>('input[name="billNo"]')!.value).toBe('INV-9');
  // Yes: it goes, with its draft on this phone and in AI bills.
  await click(postButton());
  await answer('Same bill: remove this entry');
  await vi.waitFor(() =>
    expect(host.textContent).toContain('This entry was removed and nothing was posted'),
  );
  expect(vi.mocked(window.confirm).mock.calls[1]![0]).toContain('bill no. INV-9 stays as it is');
  expect(api.rejectAiDraft.mock.calls).toEqual([[id, 'Already saved: bill no. INV-9']]);
  expect(host.querySelector<HTMLInputElement>('input[name="billNo"]')!.value).toBe('');
  expect(Object.keys(localStorage).filter((k) => localStorage[k].includes('INV-9'))).toEqual([]);
  expect(api.postPurchaseV2Outcome).not.toHaveBeenCalled();
});

test('the saved bill is a quick bill: these items go into it as its correction, so it counts once', async () => {
  savedBill([], { extras: { ...quickExtras, notes: 'by van' }, bill: { total_paise: '1000' } });
  await postWithBillNo('INV-9');
  await answer('Same bill: put 1 item into it');
  await vi.waitFor(() => expect(host.textContent).toContain('Nothing is saved yet'));
  expect(sheet()).toBeNull();
  expect(api.postPurchaseV2Outcome).not.toHaveBeenCalled();
  expect(api.editPurchaseBillOutcome).not.toHaveBeenCalled();
  expect(host.querySelector<HTMLInputElement>('input[name="date"]')!.value).toBe('2025-01-10');
  api.editPurchaseBillOutcome.mockResolvedValue({
    kind: 'committed',
    value: { billId: 'new-1', totalPaise: 1000, carriedPaise: 0, paymentId: null },
  });
  expect(postButton().textContent).toBe('Save corrected bill');
  api.findSupplierBillDuplicates.mockResolvedValue([deepRow()]);
  await click(postButton());
  await vi.waitFor(() => expect(api.editPurchaseBillOutcome).toHaveBeenCalledTimes(1));
  expect(api.editPurchaseBillOutcome.mock.calls[0]![0]).toMatchObject({
    originalId: 'ancient-1',
    partyId: 'p1',
    billNo: 'INV-9',
    notes: 'by van',
    paymentType: 'credit',
    lines: [{ itemId: 'a', unitPricePaise: 1000 }],
  });
  // The bill it corrects is not a duplicate of itself, and the total agrees: no more questions.
  expect(sheet()).toBeNull();
  expect(window.confirm).not.toHaveBeenCalled();
});

const committedEdit = {
  kind: 'committed',
  value: { billId: 'new-1', totalPaise: 1000, carriedPaise: 0, paymentId: null },
};
const statusText = () =>
  [...host.querySelectorAll('[role=status]')].map((x) => x.textContent).join(' ');
const intoSavedBill = async () => {
  await answer('Same bill: put 1 item into it');
  await vi.waitFor(() => expect(host.textContent).toContain('Nothing is saved yet'));
  api.editPurchaseBillOutcome.mockResolvedValue(committedEdit);
};

test('review: a Cash payment chosen here is not recorded by a Credit bill, and that is said', async () => {
  savedBill([], { extras: quickExtras, bill: { total_paise: '1000' } });
  await mountEditor();
  await setField('select[name="partyId"]', 'p1', 'change');
  await item(1, '1', '10');
  await setField('input[name="billNo"]', 'INV-9');
  await click(
    [...host.querySelectorAll('button')].find((b) => b.textContent!.trim() === 'Cash') ??
      host.querySelector<HTMLElement>('input[value="cash"]')!,
  );
  await click(postButton());
  await vi.waitFor(() => expect(sheet()?.textContent).toContain('PaymentCashCredit'));
  expect(sheet()!.textContent).toContain('the Cash payment you chose is NOT recorded');
  await intoSavedBill();
  expect(statusText()).toContain('the Cash payment you chose is NOT recorded');
  await click(postButton());
  await vi.waitFor(() => expect(statusText()).toContain('Bill corrected'));
  expect(api.editPurchaseBillOutcome.mock.calls[0]![0].paymentType).toBe('credit');
  expect(statusText()).toContain('use Pay Now in Ledger');
});

test('review: a quick total typed before the items is not left for the next bill', async () => {
  const total = () => host.querySelector<HTMLInputElement>('.quick-total input')!.value;
  await mountEditor();
  await setField('.quick-total input', '50');
  await setField('select[name="partyId"]', 'p1', 'change');
  await item(1, '1', '10');
  api.postPurchaseV2Outcome.mockResolvedValue(committed());
  await click(postButton());
  await vi.waitFor(() => expect(statusText()).toContain('Purchase posted'));
  expect(total()).toBe('');
});

test('review: a quick bill leaves nothing for the next bill: no date, no discount, no extra charge', async () => {
  const value = (selector: string) => host.querySelector<HTMLInputElement>(selector)!.value;
  await mountEditor();
  const today = value('input[name="date"]');
  await setField('select[name="partyId"]', 'p1', 'change');
  await setField('input[name="date"]', '2026-10-01');
  await setField('input[name="discount"]', '7');
  await click(button('+ Add charge'));
  await setField(label('Extra charge 1 name'), 'Transport');
  await setField(label('Extra charge 1 amount ₹'), '200');
  await setField('.quick-total input', '500');
  api.postQuickPurchaseOutcome.mockResolvedValue({
    kind: 'committed',
    value: { billId: 'q1', paymentId: null },
  });
  await click(postButton());
  await vi.waitFor(() => expect(host.textContent).toContain('Quick bill posted'));
  expect(value('input[name="discount"]')).toBe('');
  expect(host.querySelector(label('Extra charge 1 name'))).toBeNull();
  // "+ New Bill" again: the next bill is today's and carries its own figures only.
  for (const active of [false, true])
    await act(async () => {
      render(<InventoryScreen purchaseOnly purchaseContextActive={active} />, host);
    });
  await vi.waitFor(() => expect(value('input[name="date"]')).toBe(today));
  await setField('select[name="partyId"]', 'p1', 'change');
  await item(1, '1', '10');
  api.postPurchaseV2Outcome.mockResolvedValue(committed());
  await click(postButton());
  await vi.waitFor(() => expect(api.postPurchaseV2Outcome).toHaveBeenCalledTimes(1));
  const sent = api.postPurchaseV2Outcome.mock.calls[0]![0];
  expect(sent.discountPaise).toBe(0);
  expect(sent.charges ?? []).toEqual([]);
});

test('review: a quick bill never clears an unfinished item line: it is not posted while one is there', async () => {
  await mountEditor();
  await setField('select[name="partyId"]', 'p1', 'change');
  await setField(label('Item 1 name'), 'Item A');
  await click(button('Item A', host.querySelector(label('Matches for item 1'))!));
  await setField('.quick-total input', '500');
  await click(postButton());
  expect(api.postQuickPurchaseOutcome).not.toHaveBeenCalled();
  expect(host.querySelector<HTMLInputElement>(label('Item 1 name'))!.value).toBe('Item A');
});

test('review: a posted quick bill leaves no draft that could be sent again', async () => {
  await mountEditor();
  await setField('select[name="partyId"]', 'p1', 'change');
  await setField('input[name="billNo"]', 'INV-9');
  await setField('.quick-total input', '10');
  expect(Object.values(localStorage).filter((v) => v.includes('INV-9'))).toHaveLength(1);
  api.postQuickPurchaseOutcome.mockResolvedValue({
    kind: 'committed',
    value: { billId: 'q1', paymentId: null },
  });
  await click(postButton());
  await vi.waitFor(() => expect(host.textContent).toContain('Quick bill posted'));
  expect(Object.values(localStorage).filter((v) => v.includes('INV-9'))).toEqual([]);
});

test('review: items for a quick bill that this very entry saved (its answer was lost) go in under a new id', async () => {
  await mountEditor();
  await setField('select[name="partyId"]', 'p1', 'change');
  await setField('input[name="billNo"]', 'INV-9');
  await setField('.quick-total input', '10');
  api.postQuickPurchaseOutcome.mockResolvedValue({ kind: 'unknown', message: 'timeout' });
  await click(postButton());
  await vi.waitFor(() => expect(host.textContent).toContain('No clear answer'));
  const quickId = api.postQuickPurchaseOutcome.mock.calls[0]![0].clientId as string;
  await item(1, '1', '10');
  savedBill([], { extras: quickExtras, bill: { total_paise: '1000', client_id: quickId } });
  await click(postButton());
  await intoSavedBill();
  await click(postButton());
  await vi.waitFor(() => expect(api.editPurchaseBillOutcome).toHaveBeenCalledTimes(1));
  const sent = api.editPurchaseBillOutcome.mock.calls[0]![0];
  expect(sent.originalId).toBe('ancient-1');
  expect(sent.clientId).not.toBe(quickId);
  // Kept until the correction was saved, gone after it.
  await vi.waitFor(() => expect(statusText()).toContain('Bill corrected'));
  expect(Object.values(localStorage).filter((v) => v.includes('INV-9'))).toEqual([]);
});

test('review: leaving the form closes the question, so it can never act on another bill', async () => {
  savedBill([], { extras: quickExtras, bill: { total_paise: '1000' } });
  await postWithBillNo('INV-9');
  await vi.waitFor(() => expect(sheet()).not.toBeNull());
  await act(async () => {
    render(<InventoryScreen purchaseOnly purchaseContextActive={false} />, host);
  });
  await vi.waitFor(() => expect(sheet()).toBeNull());
  expect(api.postPurchaseV2Outcome).not.toHaveBeenCalled();
  expect(host.querySelector<HTMLInputElement>('input[name="billNo"]')!.value).toBe('INV-9');
});

test('review: after Cancel, "+ New Bill" asks and starts empty: the next bill never replaces the quick bill', async () => {
  savedBill([], { extras: quickExtras, bill: { total_paise: '1000' } });
  await postWithBillNo('INV-9');
  await intoSavedBill();
  vi.mocked(window.confirm).mockClear();
  const show = (active: boolean) =>
    act(async () => {
      render(<InventoryScreen purchaseOnly purchaseContextActive={active} />, host);
    });
  await show(false);
  await show(true);
  await vi.waitFor(() => expect(window.confirm).toHaveBeenCalledTimes(1));
  expect(vi.mocked(window.confirm).mock.calls[0]![0]).toContain('Replace this unfinished purchase');
  await vi.waitFor(() => expect(host.querySelector('[data-testid="editing-bill"]')).toBeNull());
  expect(host.querySelector<HTMLInputElement>('input[name="billNo"]')!.value).toBe('');
  // The entry itself is still in Saved drafts.
  expect(Object.values(localStorage).filter((v) => v.includes('INV-9'))).toHaveLength(1);
});

test("review: the phone's Back closes the question and keeps the entry", async () => {
  savedBill([savedLine()]);
  await postWithBillNo('INV-9');
  await vi.waitFor(() => expect(sheet()).not.toBeNull());
  await act(async () => {
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await vi.waitFor(() => expect(sheet()).toBeNull());
  expect(postButton().disabled).toBe(false);
  expect(api.postPurchaseV2Outcome).not.toHaveBeenCalled();
});

test('review: removing an entry never waits for the server', async () => {
  savedBill([savedLine()]);
  await postWithBillNo('INV-9');
  api.listAiDrafts.mockReturnValue(new Promise(() => {}));
  await answer('Same bill: remove this entry');
  await vi.waitFor(() => expect(sheet()).toBeNull());
  expect(host.textContent).toContain('This entry was removed and nothing was posted');
  api.listAiDrafts.mockResolvedValue([]);
});

test("review: the corrected bill's date is not the next bill's", async () => {
  savedBill([], { extras: quickExtras, bill: { total_paise: '1000' } });
  await mountEditor();
  const date = () => host.querySelector<HTMLInputElement>('input[name="date"]')!.value;
  const today = date();
  await setField('select[name="partyId"]', 'p1', 'change');
  await item(1, '1', '10');
  await setField('input[name="billNo"]', 'INV-9');
  await click(postButton());
  await intoSavedBill();
  expect(date()).toBe('2025-01-10');
  await click(postButton());
  await vi.waitFor(() => expect(statusText()).toContain('Bill corrected'));
  expect(date()).toBe(today);
});

/** Opens a saved draft that already holds an uploaded photo. */
async function resumeWithPhoto(total?: string) {
  const id = 'c0000000-0000-4000-8000-000000000009';
  const photo = {
    id: 'd0000000-0000-0000-0000-000000000001',
    path: `${TENANT}/${SHOP}/${id}/d0000000-0000-0000-0000-000000000001.webp`,
    name: 'bill.webp',
    mime: 'image/webp',
    size: 10,
    sha256: 'a'.repeat(64),
    uploaded: true,
  };
  URL.createObjectURL ??= () => 'blob:x';
  URL.revokeObjectURL ??= () => {};
  await removeLocalDocument(`dsb-purchase-draft:user:${SHOP}:`, photo.id);
  await saveLocalDocument(
    `dsb-purchase-draft:user:${SHOP}:`,
    photo.id,
    new Blob(['xxxxxxxxxx'], { type: 'image/webp' }),
  );
  await mountEditor();
  await setField('select[name="partyId"]', 'p1', 'change');
  if (total) await setField('.quick-total input', total);
  else await item(1, '1', '10');
  await setField('input[name="billNo"]', 'INV-9');
  const key = Object.keys(localStorage).find((k) => localStorage[k].includes('INV-9'))!;
  const draft = JSON.parse(localStorage[key]);
  await act(async () => render(null, host));
  localStorage.removeItem(key);
  localStorage.setItem(
    key.replace(draft.clientId, id),
    JSON.stringify({ ...draft, clientId: id, document: photo, documents: [photo] }),
  );
  await mountEditor();
  await act(async () => {
    render(<InventoryScreen purchaseOnly purchaseDraftsView="saved" />, host);
  });
  await vi.waitFor(() => expect(button('Resume draft')).toBeTruthy());
  await click(button('Resume draft'));
  await act(async () => {
    render(<InventoryScreen purchaseOnly />, host);
  });
  if (total) await setField('.quick-total input', total);
  await vi.waitFor(() => expect(postButton().disabled).toBe(false));
  return photo;
}

test('review: a correction saved offline takes its photo along; the next bill starts without it', async () => {
  const photo = await resumeWithPhoto();
  savedBill([], { extras: quickExtras, bill: { total_paise: '1000' } });
  api.getPurchaseBillVersion.mockResolvedValue('1');
  await click(postButton());
  await answer('Same bill: put 1 item into it');
  await vi.waitFor(() => expect(host.textContent).toContain('Nothing is saved yet'));
  onLine = false;
  await act(async () => {
    window.dispatchEvent(new Event('offline'));
  });
  await vi.waitFor(() => expect(postButton().disabled).toBe(false));
  await click(postButton());
  await vi.waitFor(() => expect(offline.queueBillChangeOffline).toHaveBeenCalledTimes(1));
  expect(offline.queueBillChangeOffline.mock.calls[0]![0].request.images).toEqual([photo.path]);
  await vi.waitFor(() => expect(statusText()).toContain('Edit saved on this device'));
  expect(host.textContent).not.toContain('bill.webp');
  expect(Object.values(localStorage).filter((v) => v.includes(photo.id))).toEqual([]);
});

test('review: a photo sent again for a correction leaves no second draft of the entry', async () => {
  const photo = await resumeWithPhoto();
  savedBill([], {
    extras: quickExtras,
    bill: { total_paise: '1000', client_id: 'c0000000-0000-4000-8000-000000000009' },
  });
  await click(postButton());
  await intoSavedBill();
  // Added after the lost answer, so it is not on the saved bill: it goes up again under the new id.
  await vi.waitFor(() => expect(api.uploadBillDocument).toHaveBeenCalledTimes(1));
  expect(api.uploadBillDocument.mock.calls[0]![0].path).not.toBe(photo.path);
  await vi.waitFor(() => expect(postButton().disabled).toBe(false));
  const drafts = Object.values(localStorage).filter((v) => v.includes('INV-9'));
  expect([...new Set(drafts.map((v) => JSON.parse(v).clientId))]).toEqual([
    'c0000000-0000-4000-8000-000000000009',
  ]);
});

test('review: a quick entry with a photo is removed only after a yes', async () => {
  await resumeWithPhoto('500');
  savedBill([savedLine()], { bill: { total_paise: '50000' } });
  await click(postButton());
  vi.mocked(window.confirm).mockClear().mockReturnValueOnce(false);
  await answer('Same bill: remove this entry');
  await vi.waitFor(() => expect(sheet()).toBeNull());
  expect(vi.mocked(window.confirm).mock.calls[0]![0]).toContain('Remove this entry (1 photo)?');
  expect(host.textContent).toContain('bill.webp');
});

test('a saved bill that cannot be opened says so, can be tried again, and never blocks the answer', async () => {
  savedBill([savedLine()]);
  api.getPurchaseDetail.mockRejectedValueOnce(new Error('timeout'));
  await postWithBillNo('INV-9');
  await vi.waitFor(() => expect(sheet()?.textContent).toContain('could not be opened'));
  expect(button('Different bill: post it', sheet()!)).toBeTruthy();
  await answer('Try again');
  await vi.waitFor(() => expect(sheet()?.textContent).toContain('Every item is the same.'));
});

test('two saved bills could be the same one: both can be looked at', async () => {
  savedBill([savedLine()]);
  api.findSupplierBillDuplicates.mockResolvedValue([
    deepRow({ id: 'older', business_date: '2024-01-10' }),
    deepRow(),
  ]);
  await postWithBillNo('INV-9');
  await vi.waitFor(() => expect(sheet()?.textContent).toContain('Saved bill 1 of 2'));
  await click(sheet()!.querySelector<HTMLButtonElement>(label('Next saved bill'))!);
  await vi.waitFor(() => expect(api.getPurchaseDetail).toHaveBeenLastCalledWith(SHOP, 'older'));
  expect(sheet()!.textContent).toContain('10 Jan 2024');
});

test('× empties the item search of a line, but never drops a chosen item with its quantity and cost', async () => {
  await mountEditor();
  const clear = () => host.querySelector('[data-card] [aria-label="Clear search"]');
  await setField(label('Item 1 name'), 'Ite');
  await click(clear() as HTMLButtonElement);
  expect(host.querySelector<HTMLInputElement>(label('Item 1 name'))!.value).toBe('');
  await item(1, '1', '10');
  expect(host.querySelector<HTMLInputElement>(label('Item 1 name'))!.value).toBe('Item A');
  expect(clear()).toBeNull();
});

test('two bills without a number ("NOBILL") with other amounts are no question at all', async () => {
  savedBill([savedLine()], { bill: { bill_no: 'NOBILL', total_paise: '2608100' } });
  const nobill = deepRow({
    bill_no: 'NOBILL',
    total_paise: '2608100',
    business_date: '2026-10-09',
  });
  api.listSupplierBillsForDuplicateCheck.mockResolvedValue([nobill]);
  // Like the server: it finds the bill when it is asked for that number.
  api.findSupplierBillDuplicates.mockImplementation(async (...a: unknown[]) =>
    a[2] ? [nobill] : [],
  );
  await postWithBillNo('NOBILL');
  await vi.waitFor(() => expect(api.postPurchaseV2Outcome).toHaveBeenCalledTimes(1));
  expect(sheet()).toBeNull();
  // Asked for the total and the date only, so its 20 answers are not used up by bills without a number.
  expect(api.findSupplierBillDuplicates.mock.calls[0]!.slice(2, 4)).toEqual([null, 1000]);
  // The bill keeps what was typed.
  expect(api.postPurchaseV2Outcome.mock.calls[0]![0]).toMatchObject({ billNo: 'NOBILL' });
});

test('a quick bill is checked too (its total goes straight to the supplier); a retry is not asked again', async () => {
  savedBill([savedLine()], { bill: { total_paise: '50000', bill_no: null } });
  api.findSupplierBillDuplicates.mockResolvedValue([
    deepRow({ bill_no: null, total_paise: '50000', business_date: '2026-10-11' }),
  ]);
  await mountEditor();
  await setField('select[name="partyId"]', 'p1', 'change');
  await setField('.quick-total input', '500');
  await click(postButton());
  await vi.waitFor(() => expect(sheet()?.textContent).toContain('the same total'));
  expect(sheet()!.textContent).toContain('total only');
  expect(api.postQuickPurchaseOutcome).not.toHaveBeenCalled();
  api.postQuickPurchaseOutcome.mockResolvedValue({ kind: 'unknown', message: 'timeout' });
  await answer('Different bill: post it');
  await vi.waitFor(() => expect(api.postQuickPurchaseOutcome).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(postButton().disabled).toBe(false));
  // No clear answer: the bill found now may be this very one, so the same id is simply sent again.
  await click(postButton());
  await vi.waitFor(() => expect(api.postQuickPurchaseOutcome).toHaveBeenCalledTimes(2));
  expect(sheet()).toBeNull();
  const ids = api.postQuickPurchaseOutcome.mock.calls.map((c) => c[0].clientId);
  expect(ids[0]).toBe(ids[1]);
});

test('a failed server lookup is no warning and does not block the post', async () => {
  api.listSupplierBillsForDuplicateCheck.mockResolvedValue([]);
  api.findSupplierBillDuplicates.mockRejectedValue(new Error('network'));
  await postWithBillNo('INV-9');
  await vi.waitFor(() => expect(api.postPurchaseV2Outcome).toHaveBeenCalledTimes(1));
  expect(window.confirm).not.toHaveBeenCalled();
});

test('a VOID copy from the server lookup outranks a stale cached POSTED copy', async () => {
  api.listSupplierBillsForDuplicateCheck.mockResolvedValue([deepRow({ id: 'x-1' })]);
  api.findSupplierBillDuplicates.mockResolvedValue([deepRow({ id: 'x-1', status: 'VOID' })]);
  await postWithBillNo('INV-9');
  await vi.waitFor(() => expect(api.postPurchaseV2Outcome).toHaveBeenCalledTimes(1));
  expect(window.confirm).not.toHaveBeenCalled();
});
