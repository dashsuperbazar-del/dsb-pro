// @vitest-environment jsdom
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, expect, test, vi } from 'vitest';

const api = vi.hoisted(() => ({
  listAiDrafts: vi.fn(),
  listBillScans: vi.fn(),
  findBillForDraft: vi.fn(),
  leaveBillToClaude: vi.fn(),
  sendBillScan: vi.fn(),
  // jsdom has no Blob.arrayBuffer.
  billDocumentHash: async () => 'a'.repeat(64),
}));
const [T, S, N] = ['1', '2', '3'].map((n) => `${n}0000000-0000-4000-8000-000000000000`);
const own = vi.hoisted(() => ({ can: false, readUnsent: vi.fn(), giveToClaude: vi.fn() }));
vi.mock('../lib/ownReader', () => ({
  canRead: () => own.can,
  readItHere: vi.fn(),
  readsItself: () => false,
  leftForClaude: () => false,
  readScan: vi.fn(),
  readUnsent: own.readUnsent,
  giveToClaude: own.giveToClaude,
  useReading: () => ({}),
}));
vi.mock('../lib/offlineSync', () => ({
  getOfflineRuntimeIdentity: () => ({ tenantId: T }),
}));
const local = vi.hoisted(() => ({ saveLocalDocument: vi.fn(async () => undefined) }));
vi.mock('../lib/billDocumentStore', async (original) => ({
  ...(await original<object>()),
  ...local,
}));
vi.mock('@dsb-pro/adapters', async (original) => ({ ...(await original<object>()), ...api }));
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

const base = {
  shopId: 's',
  items: [{ id: 'tea', name: 'Tea', unit1: 'pkt', unit2: null, unit3: null }],
  parties: [{ id: 'ram', name: 'Ram' }],
  suppliers: [],
  today: '2026-12-27',
  draftPrefix: 'p:',
  isOwner: true,
  existing: [],
  disabled: false,
  onReload: async () => ({ items: [], parties: [] }),
};
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent!.includes(name));

test('0113: a bill the app read badly goes back to Claude, after a question; one Claude read does not', async () => {
  api.listBillScans.mockResolvedValue([]);
  api.listAiDrafts.mockResolvedValue([
    { id: 'd1', status: 'ai_draft', bill_no: '1', read_by: 'phone', printed_total_paise: 12045000 },
    { id: 'd2', status: 'ai_draft', bill_no: '2', read_by: 'claude' },
    { id: 'd3', status: 'in_review', bill_no: '3', read_by: 'phone' },
  ]);
  const props = { ...base, isOwner: false } as never as Parameters<typeof AiDraftsPanel>[0];
  await act(async () => render(<AiDraftsPanel {...props} />, host));
  await vi.waitFor(() => expect(host.textContent).toContain('AI drafts (3)'));
  expect(host.textContent!.match(/· read by the app/g)).toHaveLength(2);
  // The way the rest of the app writes money: a lakh too many is seen at once.
  expect(host.textContent).toContain('· ₹1,20,450.00');
  // Not Claude's own, and not one that is being entered already.
  expect(host.textContent!.match(/Let Claude read it/g)).toHaveLength(1);
  window.confirm = vi.fn(() => false);
  await act(async () => button('Let Claude read it')!.click());
  expect(api.leaveBillToClaude).not.toHaveBeenCalled();
  window.confirm = vi.fn(() => true);
  const looked = api.listBillScans.mock.calls.length;
  await act(async () => button('Let Claude read it')!.click());
  expect(api.leaveBillToClaude).toHaveBeenCalledWith('d1');
  // One tap: Claude is started too.
  expect(own.giveToClaude).toHaveBeenCalledWith('s', 'd1');
  // The scan box shows it waiting again.
  await vi.waitFor(() => expect(api.listBillScans.mock.calls.length).toBeGreaterThan(looked));
});

test('0113: without a signal the bill is read here and opens as a saved draft with its photo', async () => {
  own.can = true;
  URL.createObjectURL = vi.fn(() => 'blob:page');
  URL.revokeObjectURL = vi.fn();
  localStorage.clear();
  api.listBillScans.mockResolvedValue([]);
  api.listAiDrafts.mockResolvedValue([]);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  const row = {
    draft_id: N,
    draft_version: 1,
    unit_level: 1,
    qty: 2,
    unit_price_paise: 5000,
    received_qty: null,
    proposed_item: null,
    proposed_item_name: null,
    confidence: 50,
  };
  own.readUnsent.mockResolvedValue({
    draft: {
      id: N,
      supplier_id: 'ram',
      bill_no: '9',
      bill_date: null,
      version: 1,
      scan_note: null,
    },
    lines: [
      {
        ...row,
        id: '1',
        line_no: 1,
        item_id: 'tea',
        printed_line_total_paise: 10000,
        source_text: 'Tea',
        flags: [],
      },
      {
        ...row,
        id: '2',
        line_no: 2,
        item_id: null,
        printed_line_total_paise: 10000,
        source_text: 'zz',
        flags: ['name_unclear'],
        photo_strip: { page: 1, top: 1, bottom: 5, left: 2, right: 50 },
      },
    ],
  });
  const onOpen = vi.fn();
  const props = { ...base, shopId: S, onOpen } as never as Parameters<typeof AiDraftsPanel>[0];
  await act(async () => render(<AiDraftsPanel {...props} />, host));
  const input = host.querySelector<HTMLInputElement>('input[aria-label="Bill photos"]')!;
  Object.defineProperty(input, 'files', {
    configurable: true,
    value: [new File(['x'], 'a.jpg', { type: 'image/webp' })],
  });
  await act(async () => void input.dispatchEvent(new Event('change', { bubbles: true })));
  await vi.waitFor(() => expect(button('Send this bill')).toBeDefined());
  await act(async () => button('Send this bill')!.click());
  await vi.waitFor(() => expect(button('No signal?')).toBeDefined());
  await act(async () => button('No signal?')!.click());
  await vi.waitFor(() => expect(host.textContent + '|' + onOpen.mock.calls.length).toMatch(/\|1$/));
  const { draft, key } = onOpen.mock.calls[0]![0];
  expect(draft).toMatchObject({
    clientId: N,
    supplier: 'ram',
    billNo: '9',
    businessDate: '2026-12-27',
  });
  expect(draft.documents).toHaveLength(1);
  expect(local.saveLocalDocument).toHaveBeenCalledWith(
    'p:',
    draft.documents[0].id,
    expect.any(Blob),
  );
  // The unclear line shows its cut-out from that photo.
  expect(draft.cards[1].read.strip).toMatchObject({
    doc: draft.documents[0].id,
    left: 2,
    right: 50,
  });
  expect(localStorage.getItem(key)).toContain(N);
});
