// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, test, vi } from 'vitest';

const offline = vi.hoisted(() => ({
  listOfflinePurchases: vi.fn(async (): Promise<unknown[]> => []),
  listOfflineItems: vi.fn(async (): Promise<unknown[]> => []),
  listOfflineBillChanges: vi.fn(async (): Promise<unknown[]> => []),
  closeRejectedPurchase: vi.fn(),
  closeRejectedBillChange: vi.fn(),
  hideOfflineItem: vi.fn(),
  runSyncNow: vi.fn(async () => undefined),
}));
vi.mock('../lib/offlineSync', () => offline);
vi.mock('../lib/useUserId', () => ({ useUserId: () => 'u1' }));
vi.mock('./BillDocumentPreview', () => ({
  BillDocumentPreview: (p: { path?: string }) => <span data-photo={p.path} />,
}));
import { OfflinePurchasesPanel } from './OfflinePurchasesPanel';

const host = document.createElement('div');
afterEach(() => act(() => render(null, host)));

test('a refused correction still shows its photo: no bill has it, and this card is the only place left', async () => {
  const change = {
    clientId: 'c1',
    shopId: 's1',
    kind: 'edit',
    billId: 'b1',
    billLabel: 'INV-9',
    baseVersion: '1',
    request: { images: ['t/s/c1/page.webp'] },
    form: { supplierName: 'Acme', billNo: 'INV-9', businessDate: '2026-12-26', lines: [] },
    status: 'REJECTED',
    createdAt: Date.now(),
    syncedAt: null,
    resultBillId: null,
    rejectionCode: 'DSB_BILL_CHANGED',
    rejectionReason: 'This bill changed.',
    closedAt: null,
  };
  offline.listOfflineBillChanges.mockResolvedValue([
    change,
    { ...change, clientId: 'c2', kind: 'void', request: {} },
  ]);
  await act(async () => {
    render(<OfflinePurchasesPanel shopId="s1" draftPrefix="d:" onDraftSaved={() => {}} />, host);
  });
  await vi.waitFor(() => expect(host.textContent).toContain('This bill changed.'));
  const photos = [...host.querySelectorAll('[data-photo]')].map((x) =>
    x.getAttribute('data-photo'),
  );
  expect(photos).toEqual(['t/s/c1/page.webp']);
});
