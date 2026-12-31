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
async function mount() {
  await act(async () => {
    render(
      <BillScanBox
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
  const now = '2026-12-26T08:30:00Z';
  const next = '2026-12-26T08:36:00Z';
  beforeEach(() => {
    own.can = true;
    own.read.mockResolvedValue(poor);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(now) });
  });
  afterEach(() => vi.useRealTimers());
  const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  /** Sends one bill more, that waits beside the others. */
  const send = async (id: string, others: string[] = [], more = {}) => {
    await pick(photo(id));
    api.listBillScans.mockResolvedValue([...others, id].map((x) => waits(x, more)));
    api.sendBillScan.mockResolvedValue({ id, status: 'scan', match: 'none' });
    await press('Send this bill (1 page)');
    await vi.waitFor(
      () =>
      expect([...host.querySelectorAll('.bill-scan-waiting')].at(-1)!.textContent).toContain('Too unclear for the app'), // prettier-ignore
    );
  };

  test('one start for all the bills of a minute', async () => {
    api.startBillReading.mockResolvedValue({ state: 'started', waiting: 2, since: now, next });
    await mount();
    await send('c1');
    await wait(20_000);
    await send('c2', ['c1']);
    await wait(30_000);
    expect(api.startBillReading).not.toHaveBeenCalled();
    await wait(30_000);
    expect(api.startBillReading.mock.calls).toEqual([['shop']]);
    const rows = [...host.querySelectorAll('.bill-scan-waiting')].map((r) => r.textContent);
    expect(rows).toHaveLength(2);
    for (const t of rows) expect(t).toMatch(/Too unclear for the app\. Claude started at/);
    // Never a second time for the same bills.
    await wait(3_600_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
  });

  test('Claude was at work before it came: once more when that is over', async () => {
    api.startBillReading
      .mockResolvedValueOnce({ state: 'running', waiting: 2, since: '2026-12-26T08:29:00Z', next })
      .mockResolvedValue({ state: 'started', waiting: 1, since: next, next: '2026-12-26T08:41:00Z' }); // prettier-ignore
    await mount();
    await send('c3', [], { created_at: '2026-12-26T08:29:30Z' });
    await wait(60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
    await wait(4 * 60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
    await wait(2 * 60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(2);
  });

  test('a run that never ends is asked for four times, not for ever', async () => {
    api.startBillReading.mockImplementation(async () => ({ state: 'running', waiting: 1, since: '2026-12-26T08:00:00Z', next: new Date(Date.now() + 60_000).toISOString() })); // prettier-ignore
    await mount();
    await send('f1');
    await wait(3 * 3_600_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(4);
    // The next bill has its own four.
    await send('f2', ['f1']);
    await wait(3 * 3_600_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(8);
  });

  test('one given back by hand is asked for once, though the server got it long ago', async () => {
    api.startBillReading.mockResolvedValue({ state: 'started', waiting: 1, since: now, next });
    await mount();
    const { giveToClaude } = await import('../lib/ownReader');
    giveToClaude('shop', 'g1');
    await wait(3_600_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
  });

  test('while a bill is being read here Claude is not started, and its words stay', async () => {
    api.startBillReading.mockResolvedValue({ state: 'started', waiting: 2, since: now, next });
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
    await act(async () => answer({ state: 'started', waiting: 2, since: now, next }));
    expect(row()!.textContent).toContain('Reading here');
    expect(host.textContent).toContain('Claude started at');
    api.fillBillScan.mockResolvedValue('filled');
    await act(async () => done(poor));
  });

  test('one that Claude gave back, tapped and not read here either: no new start', async () => {
    own.read.mockRejectedValue(new Error('stopped'));
    api.getAiDraftPhotos.mockResolvedValue([{ id: 'p', mime: 'image/webp', data: 'abc' }]);
    api.listBillScans.mockResolvedValue([waits('k1', { scan_problem: 'Names not clear' })]);
    await mount();
    await act(async () => button('Read here')!.click());
    await vi.waitFor(() => expect(row()!.textContent).toContain('short of memory'));
    await wait(3_600_000);
    expect(api.startBillReading).not.toHaveBeenCalled();
    // Any other goes to Claude then.
    api.startBillReading.mockResolvedValue({ state: 'started', waiting: 1, since: now, next });
    api.listBillScans.mockResolvedValue([waits('k2')]);
    act(() => render(null, host));
    await mount();
    await act(async () => button('Read here')!.click());
    await vi.waitFor(() => expect(row()!.textContent).toContain('short of memory'));
    await wait(60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
  });

  test('that run has it already: nothing more is started', async () => {
    api.startBillReading.mockResolvedValue({ state: 'running', waiting: 1, since: now, next });
    await mount();
    await send('c4');
    await wait(3_600_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
  });

  test('the app was closed before Claude was asked: asked when it opens again, once', async () => {
    localStorage.setItem('dsb-own-reader', JSON.stringify({ e1: 2, e2: 3, e3: 2 }));
    // Asked for already, given back by Claude, and of another phone: none of these is asked for.
    api.listBillScans.mockResolvedValue([waits('e1'), waits('e2'), waits('e3', { scan_problem: 'Names' }), waits('other phone')]); // prettier-ignore
    api.startBillReading.mockResolvedValue({ state: 'started', waiting: 3, since: now, next });
    await mount();
    await vi.waitFor(() => expect(host.textContent!.match(/It goes to Claude/g)).toHaveLength(1));
    expect(row()!.textContent).toContain('It goes to Claude');
    await wait(60_000);
    expect(api.startBillReading).toHaveBeenCalledTimes(1);
    expect(own.read).not.toHaveBeenCalled();
    expect(JSON.parse(localStorage.getItem('dsb-own-reader')!)).toMatchObject({
      e1: 3,
      e2: 3,
      e3: 2,
    });
  });

  test('refused, or not set up: it says so and waits; a draft made on a tap is not sent', async () => {
    api.startBillReading.mockResolvedValueOnce({ state: 'failed', waiting: 1, problem: 'limit' });
    await mount();
    await send('c5');
    await wait(60_000);
    expect(row()!.textContent).toContain('Not started. Claude’s limit is used up');
    expect(button('⚡ Ask Claude')).toBeDefined();
    api.startBillReading.mockRejectedValueOnce(new Error('Read now is not set up yet'));
    await send('c6', ['c5']);
    await wait(60_000);
    expect(host.textContent).toContain('so it goes to Claude');
    api.startBillReading.mockClear();
    api.fillBillScan.mockResolvedValue('filled');
    await send('c7', ['c5', 'c6']);
    const here = [...host.querySelectorAll('button')].filter((b) => b.textContent === 'Read here');
    await act(async () => here.at(-1)!.click());
    await vi.waitFor(() => expect(api.fillBillScan).toHaveBeenCalledTimes(1));
    await wait(3_600_000);
    expect(api.startBillReading).not.toHaveBeenCalled();
  });
});

test('a phone that dies while reading tries twice, never for ever', async () => {
  own.can = true;
  // As left behind by an app that was closed in the middle of its first and its second try.
  localStorage.setItem('dsb-own-reader', JSON.stringify({ d1: 1, d2: 2 }));
  own.read.mockReturnValue(new Promise(() => undefined));
  api.getAiDraftPhotos.mockResolvedValue([{ id: 'p', mime: 'image/webp', data: 'abc' }]);
  api.listBillScans.mockResolvedValue([waits('d1'), waits('d2'), waits('other phone')]);
  await mount();
  await vi.waitFor(() => expect(own.read).toHaveBeenCalledTimes(1));
  expect(api.getAiDraftPhotos.mock.calls).toEqual([['d1']]);
  expect(JSON.parse(localStorage.getItem('dsb-own-reader')!)).toMatchObject({ d1: 2, d2: 2 });
});

test('a bill of another phone, or one Claude gave back, is read on a tap', async () => {
  own.can = true;
  own.read.mockRejectedValue(new Error('stopped'));
  api.getAiDraftPhotos.mockResolvedValue([{ id: 'p', mime: 'image/webp', data: 'abc' }]);
  api.listBillScans.mockResolvedValue([waits('o1', { scan_problem: 'Names not clear' })]);
  await mount();
  await vi.waitFor(() =>
    expect(row()?.textContent).toContain('Could not be read: Names not clear'),
  );
  expect(own.read).not.toHaveBeenCalled();
  await act(async () => button('Read here')!.click());
  await vi.waitFor(() => expect(row()?.textContent).toContain('short of memory'));
  expect(own.read.mock.calls[0]![0]).toHaveLength(1);
  // The answer to Claude's question is still possible.
  expect(button('Answer, read again')).toBeDefined();
});

test('no signal: the bill is read here and opened; what went wrong keeps the photos', async () => {
  own.can = true;
  await mount();
  await pick(photo('one'));
  await type('scanNote', 'tea');
  expect(button('No signal?')).toBeUndefined();
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  await press('Send this bill (1 page)');
  // Nothing was sent, so it cannot be there twice.
  expect(api.sendBillScan).not.toHaveBeenCalled();
  expect(host.querySelector('[role="alert"]')!.textContent).toContain('Your photos are still here');
  onUnsent.mockRejectedValueOnce(new Error('No item lines were found on it'));
  await act(async () => button('No signal?')!.click());
  await vi.waitFor(() => expect(host.textContent).toContain('No item lines were found'));
  expect(host.querySelectorAll('.bill-scan-pages img')).toHaveLength(1);
  const show = vi.fn(() => expect(hasDirty()).toBe(false));
  onUnsent.mockResolvedValue(show);
  await act(async () => button('No signal?')!.click());
  await vi.waitFor(() => expect(show).toHaveBeenCalledTimes(1));
  expect(onUnsent.mock.calls[1]![0]).toHaveLength(1);
  expect(onUnsent.mock.calls[1]![1]).toEqual({ supplierId: null, supplierName: null, note: 'tea' });
  expect(host.querySelectorAll('.bill-scan-pages img')).toHaveLength(0);
  online.mockRestore();
});

test('a send without an answer may have arrived: that bill is not read here too', async () => {
  own.can = true;
  await mount();
  await pick(photo('one'));
  api.sendBillScan.mockRejectedValueOnce(new Error('No answer from the server'));
  await press('Send this bill (1 page)');
  expect(host.querySelector('[role="alert"]')!.textContent).toMatch(
    /may have arrived.*never stored twice/,
  );
  expect(button('No signal?')).toBeUndefined();
  // Not either once the signal is gone altogether.
  const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
  api.sendBillScan.mockRejectedValueOnce(new Error('You are offline'));
  await press('Send this bill (1 page)');
  expect(button('No signal?')).toBeUndefined();
  // The next bill starts afresh.
  await press('Cancel');
  await pick(photo('two'));
  await press('Send this bill (1 page)');
  expect(button('No signal?')).toBeDefined();
  online.mockRestore();
});

test('the names of a bill change while it is read after a tap: the tap still counts', async () => {
  own.can = true;
  own.read.mockResolvedValue({ lines: [line], ai_note: 'Total not read', poor: true });
  api.fillBillScan.mockResolvedValueOnce('changed').mockResolvedValue('filled');
  await mount();
  await pick(photo('one'));
  api.listBillScans.mockImplementation(async () => [waits('r9')]);
  api.sendBillScan.mockResolvedValue({ id: 'r9', status: 'scan', match: 'none' });
  await press('Send this bill (1 page)');
  await vi.waitFor(() => expect(row()?.textContent).toContain('Too unclear for the app'));
  await act(async () => button('Read here')!.click());
  await vi.waitFor(() => expect(api.fillBillScan).toHaveBeenCalledTimes(2), { timeout: 5000 });
});

test('typing here is not a bill begun in the New Bill form around it', async () => {
  const begun = vi.fn();
  host.addEventListener('input', begun);
  host.addEventListener('change', begun);
  await mount();
  await pick(photo('one'));
  await type('scanSupplier', 'Ajay');
  await type('scanNote', 'tea');
  expect(field('scanNote').value).toBe('tea');
  expect(begun).not.toHaveBeenCalled();
});
