// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { SuppliersScreen } from './SuppliersScreen';

const api = vi.hoisted(() => ({
  getCurrentMembership: vi.fn().mockResolvedValue({ role: 'owner', shopIds: ['shop'] }),
  getSupplierOutstanding: vi.fn().mockResolvedValue([]),
  getShopBusinessDate: vi.fn().mockResolvedValue('2026-10-14'),
  listParties: vi.fn().mockResolvedValue([{ id: 'supplier', name: 'Acme' }]),
  listSupplierBills: vi.fn().mockResolvedValue([
    {
      purchase_bill_id: 'bill',
      bill_no: 'ACME-1',
      business_date: '2026-10-14',
      total_paise: '800000',
      returned_paise: '0',
      allocated_paise: '0',
      outstanding_paise: '800000',
    },
  ]),
  listSupplierPayments: vi.fn().mockResolvedValue([]),
  getDayBookText: vi.fn().mockResolvedValue([]),
  listCustomerBalances: vi.fn().mockResolvedValue([]),
  listLedgerPayments: vi.fn().mockResolvedValue({ rows: [], more: false }),
  listLastSupplierPayments: vi.fn().mockResolvedValue({ last: new Map(), since: null }),
  listSupplierBillLines: vi.fn().mockResolvedValue(new Map([['bill', []]])),
  getSession: vi.fn().mockResolvedValue({ user: { id: 'u' } }),
  onAuthStateChange: vi.fn(),
}));
const phone = vi.hoisted(() => ({ payments: vi.fn().mockResolvedValue([]) }));
vi.mock('@dsb-pro/adapters', async (original) => ({ ...(await original<object>()), ...api }));
vi.mock('../components/PaySupplierPanel', () => ({
  PaySupplierPanel: (p: { fixedPartyId?: string; presetBillId?: string }) => (
    <div
      data-testid="pay-panel-mock"
      data-party={p.fixedPartyId ?? ''}
      data-bill={p.presetBillId ?? ''}
    />
  ),
}));
vi.mock('../lib/useUserId', () => ({ useUserId: () => undefined }));
vi.mock('../lib/offlineSync', () => ({
  waitForOfflineRuntime: vi.fn().mockResolvedValue(undefined),
  getOfflineRuntimeIdentity: vi.fn(() => null),
  listOpenFinancialAttempts: vi.fn().mockResolvedValue([]),
  listFinancialDrafts: vi.fn().mockResolvedValue([]),
  listOfflineSupplierPayments: () => phone.payments(),
}));
const host = document.createElement('div');
async function mount(linked = false) {
  await act(async () =>
    render(
      <SuppliersScreen
        url={`/suppliers?supplier=supplier&view=payment${linked ? '&bill=bill' : ''}`}
      />,
      host,
    ),
  );
  await vi.waitFor(() =>
    expect(host.querySelector('[data-testid="pay-panel-mock"]')).not.toBeNull(),
  );
}
afterEach(() => act(() => render(null, host)));

test('the payment view shows the simple Record payment form for this supplier only', async () => {
  await mount();
  const panel = host.querySelector('[data-testid="pay-panel-mock"]')!;
  expect(panel.getAttribute('data-party')).toBe('supplier');
  expect(panel.getAttribute('data-bill')).toBe('');
  // No per-bill allocate boxes on the page any more: the form ticks bills itself.
  expect(host.querySelector('[aria-label="Allocate to ACME-1"]')).toBeNull();
  expect(host.textContent).not.toContain('Allocate ₹');
});
test('a linked bill is passed to the form to start ticked', async () => {
  await mount(true);
  expect(host.querySelector('[data-testid="pay-panel-mock"]')!.getAttribute('data-bill')).toBe(
    'bill',
  );
});

const row = (name: string, net: string) => ({
  partyId: name,
  partyName: name,
  grossOpenBills: net,
  unallocatedCashAdvances: '0',
  returnCredits: '0',
  netLedgerBalance: net,
  strandedAllocationsOnVoidBills: 0,
});
async function openList() {
  await act(async () => render(<SuppliersScreen url="/suppliers" />, host));
}

test('SP2: a revisit shows the saved supplier summary at once, then the fresh one', async () => {
  const { clearSnapshots } = await import('../lib/routeSnapshot');
  clearSnapshots();
  api.getSupplierOutstanding.mockResolvedValue([row('Saved Co', '1000')]);
  await openList();
  await vi.waitFor(() => expect(host.textContent).toContain('Saved Co'));
  await act(async () => render(null, host));
  let finish!: (v: unknown) => void;
  api.getSupplierOutstanding.mockReturnValue(new Promise((r) => (finish = r)));
  await openList();
  await vi.waitFor(() => expect(host.textContent).toContain('Saved Co'));
  expect(host.querySelector('[data-testid="snapshot-note"]')?.textContent).toContain('refreshing');
  await act(async () => finish([row('Fresh Co', '2000')]));
  await vi.waitFor(() => expect(host.textContent).toContain('Fresh Co'));
  expect(host.textContent).not.toContain('Saved Co');
  expect(host.querySelector('[data-testid="snapshot-note"]')).toBeNull();
  api.getSupplierOutstanding.mockResolvedValue([]);
});

test('SP2: a failed refresh says the saved figures may be out of date', async () => {
  const { clearSnapshots, putSnapshot } = await import('../lib/routeSnapshot');
  clearSnapshots();
  putSnapshot('suppliers', 'u', 'shop', { summary: [row('Saved Co', '1000')], parties: [] });
  api.getSupplierOutstanding.mockRejectedValueOnce(new Error('offline'));
  await openList();
  await vi.waitFor(() =>
    expect(host.querySelector('[data-testid="snapshot-note"]')?.textContent).toContain(
      'Could not refresh',
    ),
  );
});

test('SP2: lost membership or a cashier role clears the saved summary', async () => {
  const { clearSnapshots, putSnapshot, peekSnapshot } = await import('../lib/routeSnapshot');
  clearSnapshots();
  putSnapshot('suppliers', 'u', 'shop', { summary: [row('Saved Co', '1000')], parties: [] });
  api.getCurrentMembership.mockResolvedValueOnce(null);
  await openList();
  await vi.waitFor(() => expect(host.textContent).toContain('No tenant membership'));
  expect(host.textContent).not.toContain('Saved Co');
  expect(peekSnapshot('suppliers', 'u')).toBeNull();
  await act(async () => render(null, host));
  putSnapshot('suppliers', 'u', 'shop', { summary: [row('Saved Co', '1000')], parties: [] });
  api.getCurrentMembership.mockResolvedValueOnce({ role: 'cashier', shopIds: ['shop'] });
  await openList();
  await vi.waitFor(() => expect(host.textContent).toContain('not available to cashiers'));
  expect(host.textContent).not.toContain('Saved Co');
});

test('SP4: a saved summary of another shop than the active one is not shown', async () => {
  const rs = await import('../lib/routeSnapshot');
  rs.clearSnapshots();
  rs.putSnapshot('suppliers', 'u', 'old-shop', {
    summary: [row('Other Shop Co', '1')],
    parties: [],
  });
  rs.noteSnapshotShops('u', ['shop'], 'shop');
  api.getSupplierOutstanding.mockReturnValueOnce(new Promise(() => {}));
  await openList();
  await new Promise((r) => setTimeout(r, 30));
  expect(host.textContent).not.toContain('Other Shop Co');
  expect(host.querySelector('[data-testid="snapshot-note"]')).toBeNull();
});

test('SP4: a refresh refused with 403 (membership revoked) drops the saved summary', async () => {
  const rs = await import('../lib/routeSnapshot');
  rs.clearSnapshots();
  rs.putSnapshot('suppliers', 'u', 'shop', { summary: [row('Saved Co', '1000')], parties: [] });
  api.getSupplierOutstanding.mockRejectedValueOnce(
    Object.assign(new Error('permission denied'), { status: 403 }),
  );
  await openList();
  await vi.waitFor(() => expect(rs.peekSnapshot('suppliers', 'u')).toBeNull());
});

test('an unresolved payment blocks the Record payment form', async () => {
  const off = await import('../lib/offlineSync');
  vi.mocked(off.listOpenFinancialAttempts).mockResolvedValueOnce([
    {
      id: 'a1',
      state: 'UNKNOWN',
      kind: 'supplier_payment',
      payload: { partyId: 'supplier', amountPaise: '3000' },
    },
  ] as never);
  await act(async () =>
    render(<SuppliersScreen url="/suppliers?supplier=supplier&view=payment" />, host),
  );
  await vi.waitFor(() => expect(host.querySelector('[data-testid="pay-blocked"]')).not.toBeNull());
  expect(host.querySelector('[data-testid="pay-panel-mock"]')).toBeNull();
});

test('left open overnight: Bulk Pay is dated the new day', async () => {
  api.getSupplierOutstanding.mockResolvedValue([
    {
      partyId: 'supplier',
      partyName: 'Acme',
      grossOpenBills: '800000',
      unallocatedCashAdvances: '0',
      returnCredits: '0',
      netLedgerBalance: '800000',
      strandedAllocationsOnVoidBills: 0,
    },
  ]);
  await mount();
  const bulk = [...host.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === 'Bulk Pay',
  )!;
  await act(async () => bulk.click());
  await vi.waitFor(() => expect(host.textContent).toContain('Date: 2026-10-14.'));
  api.getShopBusinessDate.mockResolvedValue('2026-10-15');
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
  await vi.waitFor(() => expect(host.textContent).toContain('Date: 2026-10-15.'));
  api.getShopBusinessDate.mockResolvedValue('2026-10-14');
  api.getSupplierOutstanding.mockResolvedValue([]);
});

const openRow = (name: string) =>
  act(async () =>
    [...host.querySelectorAll<HTMLElement>('.owed-main')]
      .find((b) => b.textContent!.includes(name))!
      .click(),
  );
async function fresh() {
  const { clearSnapshots } = await import('../lib/routeSnapshot');
  clearSnapshots();
  api.getSupplierOutstanding.mockResolvedValue([
    { ...row('supplier', '800000'), partyName: 'Acme' },
  ]);
  await openList();
  await vi.waitFor(() => expect(host.querySelector('.owed-main')).not.toBeNull());
}

test('payments still on this phone are announced: no figure includes them, so they are not entered twice', async () => {
  phone.payments.mockResolvedValue([
    { status: 'QUEUED', amountPaise: '50000' },
    { status: 'QUEUED', amountPaise: '25000' },
    { status: 'SYNCED', amountPaise: '900000' },
  ]);
  await fresh();
  await vi.waitFor(() =>
    expect(host.querySelector('[data-testid="unsent-payments"]')?.textContent).toContain(
      '2 payments (₹750.00)',
    ),
  );
  phone.payments.mockResolvedValue([]);
  await act(
    async () => void window.dispatchEvent(new CustomEvent('dsb-offline-supplier-payments')),
  );
  await vi.waitFor(() => expect(host.querySelector('[data-testid="unsent-payments"]')).toBeNull());
});

test('a supplier opens on its bills, Pay Now on the payment form, and Back closes the popup only', async () => {
  await fresh();
  await openRow('Acme');
  await vi.waitFor(() =>
    expect(host.querySelector('[data-testid="supplier-bill"]')?.textContent).toContain('ACME-1'),
  );
  const sheet = () => host.querySelector('[role="dialog"][aria-label="Supplier detail"]');
  expect(sheet()!.textContent).toContain('Total purchased₹8,000.00');
  await act(async () => void window.dispatchEvent(new PopStateEvent('popstate')));
  await vi.waitFor(() => expect(sheet()).toBeNull());
  expect(host.querySelector('.owed-main')).not.toBeNull();
  await act(async () =>
    [...host.querySelectorAll('button')].find((b) => b.textContent === 'Pay Now')!.click(),
  );
  await vi.waitFor(() =>
    expect(host.querySelector('[data-testid="pay-panel-mock"]')?.getAttribute('data-party')).toBe(
      'supplier',
    ),
  );
});

test('with a supplier open, a problem is said inside the popup, not behind it', async () => {
  await fresh();
  api.listSupplierBills.mockRejectedValueOnce(new Error('offline'));
  await openRow('Acme');
  await vi.waitFor(() =>
    expect(
      host.querySelector('[aria-label="Supplier detail"] > [role="alert"]')?.textContent,
    ).toContain('Trying again…'),
  );
});
