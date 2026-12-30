// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest';
import type { Item } from '@dsb-pro/adapters';

const api = vi.hoisted(() => ({
  billReaderMemory: vi.fn(),
  getShopSettings: vi.fn(async () => ({ name: 'My Shop' })),
  listItemAliases: vi.fn(async () => [{ item_id: 'salt', alias: 'namak' }]),
}));
const kept = vi.hoisted(() => ({ now: null as unknown }));
const read = vi.hoisted(() => vi.fn());
vi.mock('@dsb-pro/adapters', () => api);
vi.mock('../reader', () => ({ canRead: () => true, readOnPhone: read }));
vi.mock('./offlineSync', () => ({
  keepReaderMemory: async (_: string, m: unknown) => void (kept.now = m),
  keptReaderMemory: async () => kept.now,
}));
const { knownFrom, localDraft, readUnsent } = await import('./ownReader');
const { aiDraftToPurchaseDraft } = await import('./aiDraftImport');
const { fakePage } = await import('../reader/fakePage');
const { readBill } = await import('../reader/readBill');

const item = (id: string, name: string, unit2: string | null = null) =>
  ({ id, name, unit1: 'bag', unit2, unit3: null }) as Item;
const items = [
  item('salt', 'Tata Salt 1kg', 'pkt'),
  item('prime', 'Prime Salt 1kg'),
  item('p2', 'Twin'),
  item('p3', 'twin'),
];
const memory = {
  written: [['ram', 'Tee x3', 'salt', 2]],
  bought: [['salt', 'ram', 1, 52000]],
  hints: [
    ['ram', '1KG PRIME', 'prime salt 1kg'],
    // Two items of that name, a name that is no item, and one short form with two meanings: no use as a name.
    ['ram', 'TW', 'Twin'],
    ['ram', 'XX', 'Gone item'],
    ['ram', 'TS', 'Tata Salt 1kg'],
    ['lal', 'ts', 'Prime Salt 1kg'],
  ],
};
const said = { supplierId: null, supplierName: null, note: null };
const shop = { shopId: 's', tenantId: 't', today: '2026-12-27', items, parties: [] };
beforeEach(() => {
  kept.now = null;
  vi.clearAllMocks();
  api.billReaderMemory.mockResolvedValue(memory);
});

test('what the shop knows: units, other names, and only short forms with one meaning', () => {
  const known = knownFrom(
    { ...memory, shopName: '', aliases: [['salt', 'namak']] } as never,
    items,
  );
  expect(known.items.map((i) => i.also)).toEqual([['namak'], ['1kg prime'], [], []]);
  expect(known.items[0]!.units).toEqual([
    { level: 1, name: 'bag' },
    { level: 2, name: 'pkt' },
  ]);
  expect(known.bought).toEqual([{ itemId: 'salt', partyId: 'ram', level: 1, paise: 52000 }]);
  expect(known.written).toEqual([{ partyId: 'ram', text: 'Tee x3', itemId: 'salt', level: 2 }]);
});

test('without a signal it reads with what it knew last, and never without any memory', async () => {
  read.mockResolvedValue(null);
  api.billReaderMemory.mockRejectedValueOnce(new Error('You are offline'));
  await expect(readUnsent(shop, said, [], () => undefined)).rejects.toThrow('You are offline');
  await readUnsent(shop, said, [], () => undefined);
  api.billReaderMemory.mockRejectedValue(new Error('You are offline'));
  await readUnsent(shop, said, [], () => undefined);
  expect(read).toHaveBeenCalledTimes(2);
  expect(read.mock.calls[1]).toEqual(
    read.mock.calls[0]!.map((a) => (typeof a === 'function' ? expect.any(Function) : a)),
  );
  expect(read.mock.calls[1]![1].shopName).toBe('My Shop');
});

test('a draft made here has the rows the server would make', () => {
  const line = {
    unit_level: 1 as const,
    qty: 2,
    unit_price_paise: 0,
    printed_line_total_paise: 9000,
    source_text: 'zorro',
    confidence: 50,
    strip: { page: 1, top: 1, bottom: 2, left: 3, right: 4, turn: 0 },
  };
  const { draft, lines } = localDraft(
    {
      supplier_id: 'ram',
      lines: [
        { ...line, item_id: 'salt', flags: ['check'] },
        { ...line, item_id: 'salt', flags: ['name_unclear'] },
        { ...line, flags: ['name_unclear'] },
      ],
    },
    shop,
    { ...said, note: 'tea' },
  );
  expect(draft).toMatchObject({
    tenant_id: 't',
    shop_id: 's',
    supplier_id: 'ram',
    scan_note: 'tea',
    read_by: 'phone',
  });
  expect(lines.map((l) => [l.line_no, l.item_id, l.proposed_item])).toEqual([
    [1, 'salt', null],
    // An unclear name is only offered, never an item on the bill.
    [2, null, { guess_item_id: 'salt' }],
    [3, null, null],
  ]);
});

// From the writing to the boxes of New Bill: what comes into stock, and what is owed for it.
test('a bill by hand with one piece short: the stock and the money of New Bill are those of the paper', () => {
  const goods = [
    { ...item('bowl', 'Badi bowl'), unit1: 'Pc' },
    { ...item('oil', 'Hing bottle', 'Pc'), unit1: 'Dozen', conv1: 12 },
    { ...item('soap', 'Papad soap', 'Pc'), unit1: 'Dozen', conv1: 12 },
  ] as Item[];
  const paid = [
    ['bowl', 'ram', 1, 85000],
    ['oil', 'ram', 1, 162000],
    ['soap', 'ram', 2, 3400],
  ];
  const known = knownFrom({ ...memory, written: [], hints: [], bought: paid, shopName: '', aliases: [] } as never, goods); // prettier-ignore
  const by = { sure: 0.95 };
  const page = fakePage([
    ['Badi bowl 4 x 850', 80, 300, by],
    ['3400', 800, 300, by],
    ['Hing bottle - 24 pcs', 80, 380, by],
    ['3240', 800, 380, by],
    ['Papad soap-3Dn.', 80, 460, by],
    ['1224', 800, 460, by],
    ['7864', 800, 540, by],
    ['135', 815, 610, by],
    ['7729', 800, 680, by],
  ]);
  const about = { today: '2026-12-27', shopName: '', parties: [], supplierId: 'ram', supplierName: 'Ram', note: null }; // prettier-ignore
  const { draft, lines } = localDraft(readBill([page], about, known)!, shop, said);
  const made = aiDraftToPurchaseDraft(draft, lines, goods, [], '2026-12-27', 1);
  const pieces = made.cards!.map((c) => [c.item?.id, Number(c.qty) * (c.unitLevel === 1 ? (c.item!.conv1 ?? 1) : 1)]); // prettier-ignore
  expect(pieces).toEqual([
    ['bowl', 4],
    ['oil', 23],
    ['soap', 36],
  ]);
  const owed = made.cards!.map((c) => (c.costMode === 'total' ? Number(c.price) : Number(c.qty) * Number(c.price))); // prettier-ignore
  expect(owed).toEqual([3400, 23 * 135, 1224]);
  expect(owed.reduce((n, v) => n + v, 0)).toBe(7729);
  expect(draft.printed_total_paise).toBe(772900);
  expect(made.aiNote).toMatch(/billed 24.*received 23/);
});

test('0115: what stops the reading is reported, and so is an app that was closed while it read', async () => {
  const { crashesHere } = await import('./crash');
  localStorage.clear();
  read.mockImplementationOnce(async () => {
    expect(localStorage.getItem('dsb-reading')).toBe('1');
    throw Object.assign(new Error('stopped'), { stack: 'at x' });
  });
  await expect(readUnsent(shop, said, [], () => undefined)).rejects.toThrow('short of memory');
  expect(crashesHere()).toMatchObject([{ kind: 'reader', text: 'Error: stopped', stack: 'at x' }]);
  expect(localStorage.getItem('dsb-reading')).toBeNull();
  // Read to the end: nothing to tell at the next start.
  localStorage.clear();
  read.mockResolvedValueOnce(null);
  await readUnsent(shop, said, [], () => undefined);
  vi.resetModules();
  await import('./ownReader');
  expect(crashesHere()).toEqual([]);
  // The phone closed the app in the middle.
  localStorage.setItem('dsb-reading', '1');
  vi.resetModules();
  await import('./ownReader');
  expect(crashesHere()).toMatchObject([{ kind: 'closed', times: 1 }]);
  expect(localStorage.getItem('dsb-reading')).toBeNull();
});
