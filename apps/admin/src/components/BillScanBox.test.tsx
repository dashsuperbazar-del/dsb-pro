// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import type { Party } from '@dsb-pro/adapters';

const api = vi.hoisted(() => ({
  listBillScans: vi.fn(),
  removeBillScan: vi.fn(),
  sendBillScan: vi.fn(),
  setBillScanAbout: vi.fn(),
  startBillReading: vi.fn(),
  billReaderMemory: vi.fn(),
  getShopSettings: vi.fn(),
  listItemAliases: vi.fn(),
  getAiDraftPhotos: vi.fn(),
  fillBillScan: vi.fn(),
}));
vi.mock('@dsb-pro/adapters', () => api);
vi.mock('../lib/prepareBillDocument', () => ({
  prepareBillDocument: vi.fn(async (f: File) => new Blob([f.name], { type: 'image/webp' })),
}));
vi.mock('../lib/aiDraftPhoto', () => ({
  blobBase64: async (b: Blob) => `b64:${b.size}`,
  base64Bytes: (t: string) => new TextEncoder().encode(t),
}));
const own = vi.hoisted(() => ({ can: false, read: vi.fn() }));
vi.mock('../reader', () => ({ canRead: () => own.can, readOnPhone: own.read }));
vi.mock('../lib/offlineSync', () => ({
  keepReaderMemory: vi.fn(async () => undefined),
  keptReaderMemory: vi.fn(async () => null),
}));
const { hasDirty } = await import('../lib/dirtyGuard');
const { BillScanBox } = await import('./BillScanBox');

const host = document.createElement('div');
const onRead = vi.fn();
const onUnsent = vi.fn();
const suppliers = ['Ajay', 'Banti', 'Suresh Jain'].map((name, i) => ({
  id: `p${i}`,
  name,
})) as unknown as Party[];
const field = (name: string) =>
  host.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`)!;
const type = async (name: string, value: string) =>
  act(async () => {
    field(name).value = value;
    field(name).dispatchEvent(new Event('input', { bubbles: true }));
  });
const said = () => api.sendBillScan.mock.calls.at(-1)![3];
const photo = (name: string) => new File([name], name, { type: 'image/jpeg' });
const button = (start: string) =>
  [...host.querySelectorAll('button')].find((b) => b.textContent!.trim().startsWith(start));
const press = async (start: string) => {
  await act(async () => button(start)!.click());
  await vi.waitFor(() => expect(button('Sending…')).toBeUndefined());
};
async function pick(...files: File[]) {
  const input = host.querySelector<HTMLInputElement>('input[aria-label="Bill photos"]')!;
  Object.defineProperty(input, 'files', { configurable: true, value: files });
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await vi.waitFor(() => expect(button('Preparing…')).toBeUndefined());
}
async function mount(Box = BillScanBox) {
  await act(async () => {
    render(
      <Box
        shopId="shop"
        disabled={false}
        suppliers={suppliers}
        onRead={onRead}
        again={0}
        onUnsent={onUnsent}
        reader={{ shopId: 'shop', today: '2026-12-27', items: [], parties: suppliers }}
      />,
      host,
    );
  });
}
const waits = (id: string, more = {}) => ({
  id,
  created_at: '2026-12-26T08:24:00Z',
  scan_problem: null,
  scan_supplier_id: null,
  scan_supplier_name: null,
  scan_note: null,
  ...more,
});
beforeEach(() => {
  document.body.append(host);
  vi.clearAllMocks();
  URL.createObjectURL = vi.fn(() => `blob:${Math.random()}`);
  URL.revokeObjectURL = vi.fn();
  api.listBillScans.mockResolvedValue([]);
  api.sendBillScan.mockResolvedValue({ id: 's1', status: 'scan', match: 'none' });
  own.can = false;
  localStorage.clear();
  api.billReaderMemory.mockResolvedValue({ written: [], bought: [], hints: [] });
  api.getShopSettings.mockResolvedValue({ name: 'My Shop' });
  api.listItemAliases.mockResolvedValue([]);
});
afterEach(() => {
  render(null, host);
  host.remove();
});

test('all pages of a bill go in one send, in order', async () => {
  await mount();
  await pick(photo('one'));
  await pick(photo('second'));
  api.listBillScans.mockResolvedValue([waits('s1')]);
  await press('Send this bill (2 pages)');
  expect(api.sendBillScan).toHaveBeenCalledTimes(1);
  expect(api.sendBillScan.mock.calls[0]![2]).toEqual([
    { mime: 'image/webp', data: 'b64:3' },
    { mime: 'image/webp', data: 'b64:6' },
  ]);
  expect(host.querySelector('[role="status"]')!.textContent).toContain('Sent.');
  expect(button('📷 Scan bill')).toBeDefined();
});

test('a failed send keeps the photos; trying again is the same bill, a changed set is a new one', async () => {
  await mount();
  await pick(photo('one'));
  api.sendBillScan.mockRejectedValueOnce(new Error('offline'));
  await press('Send this bill (1 page)');
  expect(host.querySelector('[role="alert"]')!.textContent).toContain('Your photos are still here');
  api.sendBillScan.mockRejectedValueOnce(new Error('offline'));
  await press('Send this bill (1 page)');
  await pick(photo('two'));
  await press('Send this bill (2 pages)');
  const ids = api.sendBillScan.mock.calls.map((c) => c[1]);
  expect(ids[0]).toBeTruthy();
  expect(ids[1]).toBe(ids[0]);
  // The server answers a known id with the first bill: a page added later must not be dropped that way.
  expect(ids[2]).not.toBe(ids[0]);
});

test('a photo of an earlier bill: nothing was stored, so the photos stay until Cancel', async () => {
  await mount();
  await pick(photo('one'), photo('new page'));
  api.sendBillScan.mockResolvedValueOnce({ id: 's1', status: 'scan', match: 'photo' });
  await press('Send this bill');
  expect(host.querySelector('[role="alert"]')!.textContent).toContain('a bill sent earlier');
  expect(host.querySelectorAll('img')).toHaveLength(2);
  api.sendBillScan.mockResolvedValueOnce({ id: 's1', status: 'posted', match: 'photo' });
  await press('Send this bill');
  expect(host.querySelector('[role="alert"]')!.textContent).toContain('already posted');
  await act(async () => button('Cancel')!.click());
  expect(host.querySelectorAll('img')).toHaveLength(0);
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

test('a lost answer: the retry counts as sent, or is sent anew when that bill was removed meanwhile', async () => {
  await mount();
  await pick(photo('one'));
  api.sendBillScan.mockResolvedValueOnce({ id: 's1', status: 'scan', match: 'send' });
  api.listBillScans.mockResolvedValue([waits('s1')]);
  await press('Send this bill');
  expect(host.querySelector('[role="status"]')!.textContent).toContain('Sent.');
  expect(api.sendBillScan).toHaveBeenCalledTimes(1);
  await pick(photo('two'));
  api.sendBillScan.mockResolvedValueOnce({ id: 's2', status: 'rejected', match: 'send' });
  await press('Send this bill');
  const ids = api.sendBillScan.mock.calls.map((c) => c[1]);
  expect(ids).toHaveLength(3);
  expect(ids[2]).not.toBe(ids[1]);
  expect(host.querySelector('[role="status"]')!.textContent).toContain('Sent.');
});

test('waiting bills are listed, a problem is shown, and a bill that was read refreshes the drafts', async () => {
  api.listBillScans.mockResolvedValue([
    { id: 's1', created_at: '2026-12-22T05:00:00Z', scan_problem: null },
    { id: 's2', created_at: '2026-12-22T04:00:00Z', scan_problem: 'Too dark' },
  ]);
  await mount();
  await vi.waitFor(() => expect(host.textContent).toContain('Waiting to be read'));
  expect(host.textContent).toContain('Could not be read: Too dark');
  expect(onRead).not.toHaveBeenCalled();
  api.listBillScans.mockResolvedValue([
    { id: 's2', created_at: '2026-12-22T04:00:00Z', scan_problem: 'Too dark' },
  ]);
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await vi.waitFor(() => expect(onRead).toHaveBeenCalledTimes(1));
  expect(host.textContent).not.toContain('Waiting to be read');
});

test('more than six photos, or a file that is not a photo, is refused before anything is sent', async () => {
  await mount();
  await pick(...['1', '2', '3', '4', '5', '6', '7'].map(photo));
  expect(host.querySelector('[role="alert"]')!.textContent).toContain('up to 6 photos');
  await pick(new File(['x'], 'bill.pdf', { type: 'application/pdf' }));
  expect(host.querySelector('[role="alert"]')!.textContent).toContain('Choose photos');
  expect(button('Send this bill')).toBeUndefined();
});

test('who the bill is from and the names go along; leaving both empty never holds a bill back', async () => {
  await mount();
  expect(field('scanSupplier')).toBeNull();
  await pick(photo('one'));
  await press('Send this bill');
  expect(said()).toEqual({ supplierId: '', supplierName: '', note: '' });
  await pick(photo('two'));
  await act(async () => button('Banti')!.click());
  await type('scanNote', 'toy 20, teddy 80');
  await press('Send this bill');
  expect(said()).toEqual({ supplierId: 'p1', supplierName: 'Banti', note: 'toy 20, teddy 80' });
  // The next bill starts empty: it is somebody else's.
  await pick(photo('three'));
  expect(field('scanSupplier').value + field('scanNote').value).toBe('');
});

test('typing narrows the suppliers; a full name is that supplier, any other a new name', async () => {
  await mount();
  await pick(photo('one'));
  await type('scanSupplier', 'sur');
  expect(button('Ajay')).toBeUndefined();
  expect(button('Suresh Jain')).toBeDefined();
  expect(host.textContent).toContain('goes along as a new name');
  await type('scanSupplier', 'suresh jain');
  expect(button('Suresh Jain')!.getAttribute('aria-pressed')).toBe('true');
  await type('scanSupplier', 'Titly');
  await press('Send this bill');
  expect(said()).toMatchObject({ supplierId: '', supplierName: 'Titly' });
});

test('a failed send keeps the supplier and the names', async () => {
  await mount();
  await pick(photo('one'));
  await act(async () => button('Ajay')!.click());
  api.sendBillScan.mockRejectedValueOnce(new Error('offline'));
  await press('Send this bill');
  await press('Send this bill');
  expect(said()).toMatchObject({ supplierId: 'p0' });
});

test('spoken names join what was typed meanwhile, and nothing is sent while listening', async () => {
  type Fake = { onresult?: (e: unknown) => void; onend?: () => void };
  const made: Fake[] = [];
  vi.stubGlobal(
    'webkitSpeechRecognition',
    class {
      constructor() {
        made.push(this as Fake);
      }
      start() {}
      stop() {}
    },
  );
  await mount();
  await pick(photo('one'));
  await type('scanNote', 'toy 20');
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[aria-label="Say the item names"]')!.click(),
  );
  await act(async () => button('Banti')!.click());
  expect(button('Send this bill')!.disabled).toBe(true);
  await act(async () => {
    made[0]!.onresult!({
      results: [Object.assign([{ transcript: 'teddy 80' }], { isFinal: true })],
    });
    made[0]!.onend!();
  });
  expect(field('scanNote').value).toBe('toy 20, teddy 80');
  expect(field('scanSupplier').value).toBe('Banti');
  expect(button('Send this bill')!.disabled).toBe(false);
  vi.unstubAllGlobals();
});

test('a bill that could not be read is answered without a new photo, and keeps what was said', async () => {
  const s = {
    id: 's2',
    created_at: '2026-12-22T04:00:00Z',
    scan_problem: 'Names not clear',
    scan_supplier_id: 'p2',
    scan_supplier_name: null,
    scan_note: 'toy',
  };
  api.listBillScans.mockResolvedValue([s]);
  await mount();
  await vi.waitFor(() => expect(host.textContent).toContain('Could not be read: Names not clear'));
  expect(host.textContent).toContain('Suresh Jain');
  await act(async () => button('Answer, read again')!.click());
  expect(field('scanSupplier').value).toBe('Suresh Jain');
  await type('scanNote', 'toy 20, teddy 80');
  api.setBillScanAbout.mockRejectedValueOnce(new Error('this bill has just been read'));
  await press('Save, read again');
  expect(host.querySelector('[role="alert"]')!.textContent).toContain('has just been read');
  expect(field('scanNote').value).toBe('toy 20, teddy 80');
  api.listBillScans.mockResolvedValue([{ ...s, scan_problem: null }]);
  await press('Save, read again');
  // Only what was changed goes: a supplier picked meanwhile on another phone is not wiped.
  expect(api.setBillScanAbout).toHaveBeenLastCalledWith('s2', { note: 'toy 20, teddy 80' });
  await vi.waitFor(() => expect(host.textContent).toContain('Saved. Tap Ask Claude'));
  expect(field('scanNote')).toBeNull();
});

const waitingBill = (o: object) => ({
  id: 's2',
  created_at: '2026-12-22T04:00:00Z',
  scan_problem: null,
  scan_supplier_id: null,
  scan_supplier_name: null,
  scan_note: null,
  ...o,
});
test('a supplier added on another phone stays chosen when the names are saved here', async () => {
  api.listBillScans.mockResolvedValue([waitingBill({ scan_supplier_id: 'elsewhere' })]);
  await mount();
  await vi.waitFor(() => expect(host.textContent).toContain('Supplier chosen earlier'));
  await press('Add names');
  // The words are a label, not text in the box that one keystroke would turn into a new name.
  expect(field('scanSupplier').value).toBe('');
  await type('scanSupplier', 'x');
  await type('scanSupplier', '');
  await type('scanNote', 'toy 20');
  await press('Save');
  expect(api.setBillScanAbout.mock.calls[0]![1]).toEqual({ note: 'toy 20' });
});

test('names typed for one bill are still there after opening another', async () => {
  api.listBillScans.mockResolvedValue([waitingBill({}), waitingBill({ id: 's3' })]);
  await mount();
  await vi.waitFor(() => expect(button('Add names')).toBeDefined());
  await press('Add names');
  await type('scanNote', 'toy 20');
  await press('Add names');
  expect(field('scanNote').value).toBe('');
  await press('Add names');
  expect(field('scanNote').value).toBe('toy 20');
});

test('a bill read while its names are being said: they are shown after it, and Send works again', async () => {
  type Mic = { onresult?: (e: unknown) => void; onend?: () => void };
  let mic: Mic = {};
  vi.stubGlobal(
    'webkitSpeechRecognition',
    class {
      constructor() {
        mic = this as Mic;
      }
      start() {}
      stop() {}
      abort() {}
    },
  );
  api.listBillScans.mockResolvedValue([waitingBill({})]);
  await mount();
  await vi.waitFor(() => expect(button('Add names')).toBeDefined());
  await pick(photo('one'));
  await press('Add names');
  await act(async () =>
    [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Say the item names"]')]
      .at(-1)!
      .click(),
  );
  expect(button('Send this bill')!.disabled).toBe(true);
  api.listBillScans.mockResolvedValue([]);
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
  expect(button('Save')).toBeDefined();
  await act(async () => {
    mic.onresult!({
      results: [Object.assign([{ transcript: 'toy 20, teddy 80' }], { isFinal: true })],
    });
    mic.onend!();
  });
  await vi.waitFor(() => expect(button('Save')).toBeUndefined());
  expect(button('Send this bill')!.disabled).toBe(false);
  expect(host.querySelector('[role="status"]')!.textContent).toContain('toy 20, teddy 80');
  vi.unstubAllGlobals();
});

test('a changed or removed supplier is sent; the names left alone are not', async () => {
  api.listBillScans.mockResolvedValue([waitingBill({ scan_supplier_id: 'p1', scan_note: 'toy' })]);
  await mount();
  await vi.waitFor(() => expect(button('Add names')).toBeDefined());
  await press('Add names');
  await press('Ajay');
  await press('Save');
  expect(api.setBillScanAbout.mock.calls[0]![1]).toEqual({
    supplierId: 'p0',
    supplierName: 'Ajay',
  });
  await vi.waitFor(() => expect(button('Add names')).toBeDefined());
  await press('Add names');
  await press('Banti');
  await press('Save');
  expect(api.setBillScanAbout.mock.calls[1]![1]).toEqual({ supplierId: '', supplierName: '' });
});

test('names typed for a bill that is read meanwhile are shown, not lost in silence', async () => {
  api.listBillScans.mockResolvedValue([waitingBill({})]);
  await mount();
  await vi.waitFor(() => expect(button('Add names')).toBeDefined());
  await press('Add names');
  await type('scanNote', 'toy 20, teddy 80');
  api.listBillScans.mockResolvedValue([]);
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
  await vi.waitFor(() => expect(button('Save')).toBeUndefined());
  const status = host.querySelector('[role="status"]')!.textContent;
  expect(status).toContain('has just been read');
  expect(status).toContain('toy 20, teddy 80');
});

test('a bill whose typed names are not saved yet says so when another one is opened', async () => {
  api.listBillScans.mockResolvedValue([waitingBill({}), waitingBill({ id: 's3' })]);
  await mount();
  await vi.waitFor(() => expect(button('Add names')).toBeDefined());
  await press('Add names');
  await type('scanNote', 'toy 20');
  expect(host.textContent).not.toContain('Not saved yet');
  await press('Add names');
  expect(host.textContent).toContain('Not saved yet: toy 20');
});

test('while listening for one bill, the forms of the others stay as they are', async () => {
  vi.stubGlobal(
    'webkitSpeechRecognition',
    class {
      start() {}
      stop() {}
      abort() {}
    },
  );
  api.listBillScans.mockResolvedValue([waitingBill({}), waitingBill({ id: 's3' })]);
  await mount();
  await vi.waitFor(() => expect(button('Add names')).toBeDefined());
  await pick(photo('one'));
  await press('Add names');
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[aria-label="Say the item names"]')!.click(),
  );
  expect(button('Send this bill')!.disabled).toBe(true);
  expect(button('Add names')!.disabled).toBe(true);
  const cancels = [...host.querySelectorAll('button')].filter((b) => b.textContent === 'Cancel');
  expect(cancels.at(-1)!.disabled).toBe(true);
  vi.unstubAllGlobals();
});

test('leaving asks while photos or names are not sent yet, and never after they are sent, cancelled, saved or removed', async () => {
  vi.stubGlobal('confirm', () => true);
  api.removeBillScan.mockResolvedValue(undefined);
  api.setBillScanAbout.mockResolvedValue(undefined);
  api.listBillScans.mockResolvedValue([waitingBill({})]);
  await mount();
  await vi.waitFor(() => expect(button('Add names')).toBeDefined());
  expect(hasDirty()).toBe(false);
  for (const done of ['Send this bill', 'Cancel']) {
    await pick(photo('one'));
    expect(hasDirty()).toBe(true);
    await press(done);
    expect(hasDirty()).toBe(false);
  }
  for (const done of ['Save', 'Remove']) {
    await press('Add names');
    await type('scanNote', 'toy 20');
    expect(hasDirty()).toBe(true);
    await press(done);
    expect(hasDirty()).toBe(false);
  }
  vi.unstubAllGlobals();
});

const readNow = async () => {
  await act(async () => button('⚡ Ask Claude')!.click());
  await vi.waitFor(() => expect(button('Starting…')).toBeUndefined());
};

test('Ask Claude stands beside Gallery while a bill waits, and only then', async () => {
  await mount();
  expect(button('⚡ Ask Claude')).toBeUndefined();
  api.listBillScans.mockResolvedValue([waits('a', { scan_problem: 'Too dark' })]);
  render(null, host);
  await mount();
  await vi.waitFor(() => expect(host.textContent).toContain('Too dark'));
  // It waits for the owner's answer: reading it again would fail again.
  expect(button('⚡ Ask Claude')).toBeUndefined();
  api.listBillScans.mockResolvedValue([waits('a'), waits('b')]);
  render(null, host);
  await mount();
  await vi.waitFor(() => expect(button('⚡ Ask Claude')).toBeDefined());
  expect(button('Gallery')!.nextElementSibling).toBe(button('⚡ Ask Claude'));
  // With photos chosen and not sent, starting now would leave this bill out.
  await pick(photo('one.jpg'));
  expect(button('⚡ Ask Claude')).toBeUndefined();
});

const SINCE = '2026-12-26T08:30:00Z';
const NEXT = '2026-12-26T08:36:00Z';
const started = { state: 'started', waiting: 1, since: SINCE, next: NEXT };
const says = (role: string) => host.querySelector(`[role=${role}]`)?.textContent ?? '';
const look = () =>
  act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });

test('Ask Claude starts the reading once and says what happens next', async () => {
  api.listBillScans.mockResolvedValue([waits('a'), waits('b')]);
  await mount();
  await vi.waitFor(() => expect(button('⚡ Ask Claude')).toBeDefined());
  let answer!: (v: unknown) => void;
  api.startBillReading.mockReturnValue(new Promise((ok) => (answer = ok)));
  await act(async () => button('⚡ Ask Claude')!.click());
  expect(button('Starting…')!.disabled).toBe(true);
  await act(async () => answer({ ...started, waiting: 2 }));
  expect(api.startBillReading).toHaveBeenCalledTimes(1);
  expect(api.startBillReading).toHaveBeenCalledWith('shop');
  expect(says('status')).toMatch(/^Claude started at .* tap Ask Claude again\.$/);
});

test('a start that did not work is never shown as reading', async () => {
  api.listBillScans.mockResolvedValue([waits('a')]);
  await mount();
  await vi.waitFor(() => expect(button('⚡ Ask Claude')).toBeDefined());
  api.startBillReading.mockResolvedValue({ state: 'failed', waiting: 1, problem: 'token' });
  await readNow();
  expect(says('alert')).toMatch(/^Not started\..*token/);
  expect(says('status')).toBe('');
  api.startBillReading.mockRejectedValue(new Error('You are offline'));
  await readNow();
  expect(says('alert')).toBe('Not started: You are offline');
  api.startBillReading.mockRejectedValue(new Error('Read now is not set up yet'));
  await readNow();
  expect(host.querySelector('[role=alert] a')!.getAttribute('href')).toMatch(/settings#read-now$/);
  expect(button('⚡ Ask Claude')!.disabled).toBe(false);
  // Read by the 4-hour check meanwhile: "the bills stay here" would be untrue now.
  api.listBillScans.mockResolvedValue([]);
  await look();
  await vi.waitFor(() => expect(says('alert')).toBe(''));
});

test('"Claude started" goes when those bills are read, also when another phone has sent a new one', async () => {
  api.listBillScans.mockResolvedValue([waits('a')]);
  await mount();
  await vi.waitFor(() => expect(button('⚡ Ask Claude')).toBeDefined());
  api.startBillReading.mockResolvedValue(started);
  await readNow();
  expect(says('status')).toContain('Claude started');
  api.listBillScans.mockResolvedValue([waits('b')]);
  await look();
  await vi.waitFor(() => expect(says('status')).toBe(''));
  expect(onRead).toHaveBeenCalled();
});

test('a bill Claude could not read, answered again, is not said to be being read', async () => {
  api.listBillScans.mockResolvedValue([waits('a')]);
  await mount();
  await vi.waitFor(() => expect(button('⚡ Ask Claude')).toBeDefined());
  api.startBillReading.mockResolvedValue(started);
  await readNow();
  api.listBillScans.mockResolvedValue([waits('a', { scan_problem: 'Too dark' })]);
  await look();
  await vi.waitFor(() => expect(host.textContent).toContain('Too dark'));
  expect(says('status')).toBe('');
  await act(async () => button('Answer, read again')!.click());
  await type('scanNote', 'tea');
  api.setBillScanAbout.mockResolvedValue(undefined);
  api.listBillScans.mockResolvedValue([waits('a', { scan_note: 'tea' })]);
  await act(async () => button('Save, read again')!.click());
  await vi.waitFor(() => expect(says('status')).toContain('Saved. Tap Ask Claude'));
  expect(host.textContent).not.toContain('Claude started');
});

test('"Sent" goes once the bill is read; a bill that had been read already is not said to be waiting', async () => {
  await mount();
  await pick(photo('one.jpg'));
  api.listBillScans.mockResolvedValue([waits('s1')]);
  await press('Send this bill');
  await vi.waitFor(() => expect(host.textContent).toContain('Waiting to be read'));
  expect(says('status')).toContain('Sent. Tap Ask Claude');
  api.listBillScans.mockResolvedValue([]);
  await look();
  await vi.waitFor(() => expect(says('status')).toBe(''));
  api.sendBillScan.mockResolvedValue({ id: 's1', status: 'ai_draft', match: 'send' });
  await pick(photo('one.jpg'));
  await press('Send this bill');
  expect(says('status')).toContain('has been read already');
});

// 0113 (owner, 26 Dec: "build our own reader"): the app reads the bill on this phone.
const line = { qty: 1, unit_level: 1, flags: [], source_text: 'x' };
const row = () => host.querySelector('.bill-scan-waiting');
const later = () => {
  let done!: (v: unknown) => void;
  const wait = new Promise((yes) => (done = yes));
  return { wait, done };
};

test('a sent bill is read here at once, with what was said, and becomes a draft', async () => {
  own.can = true;
  const reading = later();
  own.read.mockImplementation(async (_p, _a, _k, tell) => {
    tell({ got: 3e6, of: 14e6 });
    return reading.wait;
  });
  api.fillBillScan.mockResolvedValue('filled');
  await mount();
  await pick(photo('one'));
  api.listBillScans.mockResolvedValue([waits('r1', { scan_supplier_id: 'p1', scan_note: 'tea' })]);
  api.sendBillScan.mockResolvedValue({ id: 'r1', status: 'scan', match: 'none' });
  await press('Send this bill (1 page)');
  await vi.waitFor(() => expect(row()?.textContent).toContain('3 of 14 MB'));
  const [photos, about] = own.read.mock.calls[0]!;
  expect(photos).toHaveLength(1);
  expect(api.getAiDraftPhotos).not.toHaveBeenCalled();
  expect(about).toMatchObject({
    supplierId: 'p1',
    note: 'tea',
    shopName: 'My Shop',
    today: '2026-12-27',
  });
  // Neither Claude nor a second reading is started on it meanwhile, and nothing is typed for it.
  for (const b of ['⚡ Ask Claude', 'Read here', 'Add names']) expect(button(b)).toBeUndefined();
  api.listBillScans.mockResolvedValue([]);
  onRead.mockClear();
  await act(async () => reading.done({ lines: [line] }));
  await vi.waitFor(() => expect(onRead).toHaveBeenCalledTimes(1));
  // What it was read with goes along: the server refuses it when that was changed on another phone.
  expect(api.fillBillScan).toHaveBeenCalledWith('r1', {
    lines: [line],
    scan_note: 'tea',
    scan_supplier_id: 'p1',
    scan_supplier_name: null,
  });
  expect(row()).toBeNull();
  expect(own.read).toHaveBeenCalledTimes(1);
});

test('names changed on another phone while it was read: read again with them', async () => {
  own.can = true;
  own.read.mockResolvedValue({ lines: [line] });
  api.fillBillScan.mockResolvedValueOnce('changed').mockResolvedValue('filled');
  await mount();
  await pick(photo('one'));
  api.listBillScans
    .mockResolvedValueOnce([waits('r2')])
    .mockResolvedValue([waits('r2', { scan_note: 'soap' })]);
  api.sendBillScan.mockResolvedValue({ id: 'r2', status: 'scan', match: 'none' });
  await press('Send this bill (1 page)');
  await vi.waitFor(() => expect(api.fillBillScan).toHaveBeenCalledTimes(2));
  expect(own.read.mock.calls.at(-1)![1].note).toBe('soap');
});

test('no lines found: it says so, waits for Claude, and is not tried again and again', async () => {
  own.can = true;
  own.read.mockResolvedValue(null);
  await mount();
  await pick(photo('one'));
  api.listBillScans.mockResolvedValue([waits('r3')]);
  api.sendBillScan.mockResolvedValue({ id: 'r3', status: 'scan', match: 'none' });
  await press('Send this bill (1 page)');
  await vi.waitFor(() => expect(row()?.textContent).toContain('The app found no item lines'));
  expect(button('⚡ Ask Claude')).toBeDefined();
  await look();
  await look();
  expect(own.read).toHaveBeenCalledTimes(1);
  expect(api.fillBillScan).not.toHaveBeenCalled();
  // A tap tries again, with what the phone still has.
  await act(async () => button('Read here')!.click());
  await vi.waitFor(() => expect(own.read).toHaveBeenCalledTimes(2));
});

test('writing it can hardly read waits for Claude; a tap makes a draft of it all the same', async () => {
  own.can = true;
  own.read.mockResolvedValue({ lines: [], ai_note: 'Total not read', poor: true });
  api.fillBillScan.mockResolvedValue('filled');
  await mount();
  await pick(photo('one'));
  api.listBillScans.mockResolvedValue([waits('r4')]);
  api.sendBillScan.mockResolvedValue({ id: 'r4', status: 'scan', match: 'none' });
  await press('Send this bill (1 page)');
  await vi.waitFor(() => expect(row()?.textContent).toContain('Too unclear for the app'));
  expect(button('⚡ Ask Claude')).toBeDefined();
  await look();
  expect(own.read).toHaveBeenCalledTimes(1);
  expect(api.fillBillScan).not.toHaveBeenCalled();
  await act(async () => button('Read here')!.click());
  await vi.waitFor(() => expect(api.fillBillScan).toHaveBeenCalledTimes(1));
  expect(api.fillBillScan.mock.calls[0]![1]).toMatchObject({ ai_note: 'Total not read' });
  // The server knows nothing of it.
  expect(api.fillBillScan.mock.calls[0]![1]).not.toHaveProperty('poor');
});

describe('what the app cannot read goes to Claude by itself', () => {
  const poor = { lines: [], ai_note: 'Total not read', poor: true };
  // A day on for every test: when Claude may start again is kept as long as the app is open.
  let day = Date.parse('2026-12-26T08:30:00Z');
  /** So many minutes after the test began. */
  const at = (minutes: number) => new Date(day + minutes * 60_000).toISOString();
  const started = (waiting = 1) => ({ state: 'started', waiting, since: new Date().toISOString(), next: new Date(Date.now() + (4 + waiting) * 60_000).toISOString() }); // prettier-ignore
  const noted = () => JSON.parse(localStorage.getItem('dsb-own-reader') ?? '{}');
  beforeEach(() => {
    day += 86_400_000;
    own.can = true;
    own.read.mockResolvedValue(poor);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: day });
    api.startBillReading.mockImplementation(async () => started());
  });
  afterEach(() => vi.useRealTimers());
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const rows = () => [...host.querySelectorAll('.bill-scan-waiting')].map((r) => r.textContent!);
  /** Sends one bill more, that waits beside the others. */
  const send = async (id: string, others: string[] = [], more = {}, says = 'Too unclear') => {
    await pick(photo(id));
    const created_at = new Date().toISOString();
    api.listBillScans.mockResolvedValue([...others, id].map((x) => waits(x, { created_at, ...more }))); // prettier-ignore
    api.sendBillScan.mockResolvedValue({ id, status: 'scan', match: 'none' });
    await press('Send this bill (1 page)');
    await vi.waitFor(() => expect(rows().at(-1)).toContain(says));
  };
  /** The app is closed, and opened again: nothing but what the phone keeps is left of it. */
  const reopen = async () => {
    act(() => render(null, host));
    vi.clearAllTimers();
    vi.resetModules();
    const { BillScanBox: Again } = await import('./BillScanBox');
    await mount(Again);
  };

  test('one start for all the bills of a minute', async () => {
    await mount();
    await send('c1');
    expect(rows()[0]).toContain('It goes to Claude. Read here makes a draft of it anyway.');
    await wait(20_000);
    await send('c2', ['c1']);
    await wait(30_000);
    expect(api.startBillReading).not.toHaveBeenCalled();
    await wait(30_000);
    expect(api.startBillReading.mock.calls).toEqual([['shop']]);
    expect(rows()).toHaveLength(2);
    for (const t of rows()) expect(t).toMatch(/Too unclear for the app\. Claude started at/);
    // Never a second time for the same bills.
    await wait(3_600_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
  });

  test('bills that come one a minute: the next start waits until the first is over, and is for all', async () => {
    await mount();
    const ids = ['d1', 'd2', 'd3', 'd4', 'd5'];
    for (const [i, id] of ids.entries()) {
      await send(id, ids.slice(0, i));
      await wait(60_000);
    }
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
    await wait(3_600_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(2);
    for (const id of ids) expect(noted()[id]).toBe(99);
  });

  test('Claude was at work before it came: once more when that is over', async () => {
    api.startBillReading.mockResolvedValueOnce({ state: 'running', waiting: 2, since: at(-1), next: at(5) }); // prettier-ignore
    await mount();
    await send('c3', [], { created_at: at(-0.5) });
    await wait(60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
    await wait(4 * 60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
    await wait(3 * 60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(2);
    await wait(3_600_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(2);
  });

  test('the clock of the phone is hours wrong: asked when that run is over all the same', async () => {
    // The server is three hours ahead.
    api.startBillReading.mockResolvedValueOnce({ state: 'running', waiting: 2, since: at(179), next: at(185) }); // prettier-ignore
    await mount();
    await send('c8', [], { created_at: at(180) });
    await wait(8 * 60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(2);
  });

  test('a run that never ends is asked for four times, not for ever', async () => {
    api.startBillReading.mockImplementation(async () => ({ state: 'running', waiting: 1, since: at(-30), next: at(-24) })); // prettier-ignore
    await mount();
    await send('f1');
    await wait(3 * 3_600_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(4);
    // The next bill has its own four.
    await send('f2', ['f1']);
    await wait(3 * 3_600_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(8);
  });

  test('one given back by hand is asked for at once and once, though the server got it long ago', async () => {
    await mount();
    await send('g0');
    await wait(60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
    const { giveToClaude } = await import('../lib/ownReader');
    giveToClaude('shop', 'g1');
    await wait(5000);
    expect(api.startBillReading).toHaveBeenCalledTimes(2);
    await wait(3_600_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(2);
  });

  test('given back, and the app closed before the three seconds are over', async () => {
    await mount();
    const { giveToClaude } = await import('../lib/ownReader');
    giveToClaude('shop', 'g2');
    api.listBillScans.mockResolvedValue([waits('g2')]);
    await reopen();
    await wait(60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
  });

  test('while a bill is being read here Claude is not started, and its words stay', async () => {
    await mount();
    await send('h1');
    let done!: (b: typeof poor) => void;
    own.read.mockReturnValueOnce(new Promise((f) => (done = f)));
    await pick(photo('h2'));
    api.listBillScans.mockResolvedValue([waits('h1'), waits('h2')]);
    api.sendBillScan.mockResolvedValue({ id: 'h2', status: 'scan', match: 'none' });
    await press('Send this bill (1 page)');
    await vi.waitFor(() => expect(host.textContent).toContain('Reading here'));
    await wait(10 * 60_000);
    expect(api.startBillReading).not.toHaveBeenCalled();
    await act(async () => done(poor));
    // Tapped while Claude is being asked: it is read here, and the answer does not write over that.
    let answer!: (r: object) => void;
    api.startBillReading.mockReturnValueOnce(new Promise((f) => (answer = f)));
    await wait(60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
    own.read.mockReturnValueOnce(new Promise((f) => (done = f)));
    await act(async () => button('Read here')!.click());
    await vi.waitFor(() => expect(row()!.textContent).toContain('Reading here'));
    await act(async () => answer(started(2)));
    await vi.waitFor(() => expect(host.textContent).toContain('Claude started at'));
    expect(row()!.textContent).toContain('Reading here');
    api.fillBillScan.mockResolvedValue('filled');
    await act(async () => done(poor));
  });

  test('one that Claude gave back, tapped and not read here either: no new start', async () => {
    own.read.mockResolvedValue(null);
    api.getAiDraftPhotos.mockResolvedValue([{ id: 'p', mime: 'image/webp', data: 'abc' }]);
    api.listBillScans.mockResolvedValue([waits('k1', { scan_problem: 'Names not clear' })]);
    await mount();
    await act(async () => button('Read here')!.click());
    await vi.waitFor(() => expect(row()!.textContent).toContain('found no item lines'));
    await wait(3_600_000);
    expect(api.startBillReading).not.toHaveBeenCalled();
  });

  test('tapped again and again without a line: Claude is asked once, however often the app is opened', async () => {
    own.read.mockResolvedValue(null);
    await mount();
    await send('k2', [], {}, 'found no item lines');
    await wait(60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
    api.getAiDraftPhotos.mockResolvedValue([{ id: 'p', mime: 'image/webp', data: 'abc' }]);
    for (let i = 0; i < 3; i++) {
      const n = own.read.mock.calls.length;
      await act(async () => button('Read here')!.click());
      await vi.waitFor(() => expect(own.read).toHaveBeenCalledTimes(n + 1));
      await wait(600_000);
      await reopen();
      await wait(600_000);
    }
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
  });

  test('the phone failed, not the bill: it tries once more when opened again, and only then Claude', async () => {
    own.read.mockRejectedValue(new Error('stopped'));
    api.getAiDraftPhotos.mockResolvedValue([{ id: 'p', mime: 'image/webp', data: 'abc' }]);
    await mount();
    await send('k3', [], {}, 'short of memory');
    await wait(3_600_000);
    expect(api.startBillReading).not.toHaveBeenCalled();
    expect(rows()[0]).not.toContain('Claude started');
    await reopen();
    await vi.waitFor(() => expect(rows()[0]).toMatch(/short of memory.*It goes to Claude/));
    expect(own.read).toHaveBeenCalledTimes(2);
    await wait(60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
    expect(rows()[0]).toMatch(/short of memory.*Claude started at/);
  });

  test('that run has it already: nothing more is started', async () => {
    api.startBillReading.mockResolvedValue({ state: 'running', waiting: 1, since: at(1), next: at(7) }); // prettier-ignore
    await mount();
    await send('c4');
    await wait(3_600_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
  });

  test('the app was closed before Claude was asked: asked when it opens again, once', async () => {
    localStorage.setItem('dsb-own-reader', JSON.stringify({ e1: 2, e2: 99, e3: 2 }));
    // Asked for already, given back by Claude, and of another phone: none of these is asked for.
    api.listBillScans.mockResolvedValue([waits('e1'), waits('e2'), waits('e3', { scan_problem: 'Names' }), waits('other phone')]); // prettier-ignore
    await mount();
    await vi.waitFor(() => expect(host.textContent!.match(/It goes to Claude\./g)).toHaveLength(1));
    expect(row()!.textContent).toContain('It goes to Claude.');
    await wait(60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
    expect(own.read).not.toHaveBeenCalled();
    expect(noted()).toMatchObject({ e1: 99, e2: 99, e3: 2 });
  });

  test('no signal: asked when it is back; an answer that got lost: asked once more', async () => {
    api.startBillReading.mockRejectedValueOnce(new Error('You are offline'));
    api.startBillReading.mockResolvedValueOnce({ state: 'lost', waiting: 0 });
    await mount();
    await send('m1');
    await wait(60_000);
    expect(rows()[0]).toContain('No signal: Claude is asked when it is back.');
    await wait(2 * 60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(2);
    expect(noted().m1).toBe(2);
    await wait(4 * 60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(3);
    expect(noted().m1).toBe(99);
    await wait(3_600_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(3);
  });

  test('refused, or not set up: it says so and waits; asked again when the app is opened', async () => {
    api.startBillReading.mockResolvedValueOnce({ state: 'failed', waiting: 1, problem: 'limit' });
    await mount();
    await send('c5');
    await wait(60_000);
    expect(row()!.textContent).toContain('Not started. Claude’s limit is used up');
    expect(button('⚡ Ask Claude')).toBeDefined();
    api.startBillReading.mockRejectedValueOnce(new Error('Read now is not set up yet'));
    await send('c6', ['c5']);
    await wait(60_000);
    expect(rows()[1]).toContain('Claude was not asked: Read now is not set up yet');
    await wait(3_600_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(2);
    await reopen();
    await wait(60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(3);
    expect(noted()).toMatchObject({ c5: 99, c6: 99 });
  });

  test('nothing waits any more: its line says nothing, and it is not asked for again', async () => {
    api.startBillReading.mockResolvedValue({ state: 'none', waiting: 0 });
    await mount();
    await send('n1');
    await wait(60_000);
    expect(rows()[0]).not.toContain('Too unclear');
    expect(noted()).not.toHaveProperty('n1');
    await wait(3_600_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
  });

  test('a draft made on a tap is not sent to Claude', async () => {
    await mount();
    api.fillBillScan.mockResolvedValue('filled');
    await send('c7');
    await act(async () => button('Read here')!.click());
    await vi.waitFor(() => expect(api.fillBillScan).toHaveBeenCalledTimes(1));
    await wait(3_600_000);
    expect(api.startBillReading).not.toHaveBeenCalled();
  });
});
