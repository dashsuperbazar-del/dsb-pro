// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, test, vi } from 'vitest';

const api = vi.hoisted(() => ({
  listAiDrafts: vi.fn(),
  listBillScans: vi.fn(),
  findBillForDraft: vi.fn(),
}));
vi.mock('@dsb-pro/adapters', () => api);
vi.mock('../lib/prepareBillDocument', () => ({ prepareBillDocument: async (f: File) => f }));
import { AiDraftsPanel } from './AiDraftsPanel';

const host = document.createElement('div');
afterEach(() => act(() => render(null, host)));

test('audit, 22 Dec: photos not sent yet stay when a draft arrives below them', async () => {
  URL.createObjectURL = vi.fn(() => 'blob:page');
  URL.revokeObjectURL = vi.fn();
  api.listBillScans.mockResolvedValueOnce([
    { id: 'waiting', created_at: '2026-12-22T10:00:00Z', scan_problem: null },
  ]);
  api.listAiDrafts.mockResolvedValue([]);
  const props = {
    shopId: 's',
    items: [],
    parties: [],
    suppliers: [],
    today: '2026-12-22',
    draftPrefix: 'p',
    isOwner: true,
    existing: [],
    disabled: false,
    onReload: async () => ({ items: [], parties: [] }),
    onOpen: vi.fn(),
  } as never as Parameters<typeof AiDraftsPanel>[0];
  await act(async () => render(<AiDraftsPanel {...props} />, host));
  const input = host.querySelector<HTMLInputElement>('input[aria-label="Bill photos"]')!;
  Object.defineProperty(input, 'files', {
    value: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })],
  });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await vi.waitFor(() => expect(host.querySelectorAll('.bill-scan-pages img')).toHaveLength(1));
  // The bill sent earlier has been read: it leaves the waiting list and its draft appears.
  api.listBillScans.mockResolvedValue([]);
  api.listAiDrafts.mockResolvedValue([
    { id: 'd1', status: 'ai_draft', bill_no: '2814', proposed_supplier_name: 'Banti' },
  ]);
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await vi.waitFor(() => expect(host.textContent).toContain('AI drafts (1)'));
  expect(host.querySelectorAll('.bill-scan-pages img')).toHaveLength(1);
});
