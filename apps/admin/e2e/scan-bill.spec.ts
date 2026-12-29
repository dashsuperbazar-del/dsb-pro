import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 0104 (owner, 22 Dec: "scan bill at ₹0"): two pages photographed in the app → read with scripts/ai-entry.mjs, the same
// commands a Claude session uses → opened with both photos → posted once.
const PASSWORD = 'TestOnly-2026!pw';
const URL_ = process.env.VITE_SUPABASE_URL!;
const ANON = process.env.VITE_SUPABASE_ANON_KEY!;

const paper = (page: Page, text: string) =>
  page.evaluate((t) => {
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = 800;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 600, 800);
    ctx.fillStyle = '#111';
    ctx.font = '30px sans-serif';
    ctx.fillText(t, 40, 80);
    return c.toDataURL('image/png').split(',')[1]!;
  }, text);

/** A phone whose browser cannot run the app's own reader (0113): its bills wait for Claude, as all did before. */
const onlyClaude = (page: Page) =>
  page.addInitScript(() => Reflect.deleteProperty(window, 'OffscreenCanvas'));

async function newShop(page: Page) {
  await page.goto('/signup');
  await page
    .getByLabel('Email')
    .fill(`scan-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  const login = page.waitForResponse((r) => /\/auth\/v1\/(signup|token)/.test(r.url()) && r.ok());
  await page.getByRole('button', { name: 'Sign up' }).click();
  const token = ((await (await login).json()) as { access_token: string }).access_token;
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await page.goto('/');
  await page.getByLabel('Shop name').fill('Scan Shop');
  await page.getByRole('button', { name: 'Create your shop' }).click();
  await expect(page.getByText(/Overview/)).toBeVisible();

  const staff = async (path: string, body?: unknown) => {
    const r = await fetch(`${URL_}/rest/v1/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        apikey: ANON,
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    expect(r.ok, await r.clone().text()).toBe(true);
    return r.json();
  };
  const [shop] = (await staff('shops?select=id')) as { id: string }[];
  const { key } = (await staff('rpc/create_ai_key', { p_shop_id: shop!.id })) as { key: string };
  const dir = mkdtempSync(join(tmpdir(), 'scan-'));
  const ai = (...args: string[]) =>
    JSON.parse(
      execFileSync('node', ['../../scripts/ai-entry.mjs', ...args], {
        encoding: 'utf8',
        env: {
          ...process.env,
          DSB_SUPABASE_URL: URL_,
          DSB_SUPABASE_ANON_KEY: ANON,
          DSB_AI_KEY: key,
        },
      }),
    );
  return { staff, ai, dir };
}

test('a bill scanned in the app is read and posted once, with both pages', async ({ page }) => {
  test.setTimeout(120000);
  await onlyClaude(page);
  const { staff, ai, dir } = await newShop(page);
  expect(ai('scans')).toEqual([]);

  await page.goto('/purchases');
  await page.getByRole('link', { name: /Scan · AI bills/ }).click();
  const box = page.getByRole('region', { name: 'Scan bill' });
  const file = async (n: number) => ({
    name: `page${n}.png`,
    mimeType: 'image/png',
    buffer: Buffer.from(await paper(page, `SCAN PAGE ${n}`), 'base64'),
  });
  const input = box.getByLabel('Bill photos');
  await expect(box.getByRole('button', { name: '📷 Scan bill' })).toBeEnabled();
  await input.setInputFiles(await file(1));
  await expect(box.getByRole('img')).toHaveCount(1);
  await input.setInputFiles(await file(2));
  await expect(box.getByRole('img')).toHaveCount(2);
  await box.getByRole('button', { name: 'Send this bill (2 pages)' }).click();
  await expect(box.getByText('Waiting to be read')).toBeVisible();
  // The same photo again never becomes a second bill.
  await input.setInputFiles(await file(1));
  await box.getByRole('button', { name: 'Send this bill (1 page)' }).click();
  await expect(box.getByRole('alert')).toContainText('belongs to a bill sent earlier');
  await box.getByRole('button', { name: 'Cancel' }).click();
  await expect(box.getByRole('img')).toHaveCount(0);

  const scans = ai('scans') as { id: string; note: string | null; pages: string[] }[];
  expect(scans).toHaveLength(1);
  expect(scans[0]!.pages).toHaveLength(2);
  const saved = ai('scan-photo', scans[0]!.pages[0]!, join(dir, 'p1')) as { saved: string };
  expect(readFileSync(saved.saved).subarray(8, 12).toString()).toBe('WEBP');
  const draft = {
    id: scans[0]!.id,
    scan_note: scans[0]!.note,
    proposed_supplier_name: 'Scan Traders',
    bill_no: 'SC-1',
    printed_total_paise: 50000,
    lines: [
      {
        proposed_item_name: 'Scan Salt 1kg',
        qty: 10,
        unit_price_paise: 5000,
        printed_line_total_paise: 50000,
        proposed_item: { unit1: 'Pkt' },
      },
    ],
  };
  writeFileSync(join(dir, 'bill.json'), JSON.stringify(draft));
  expect(ai('draft', join(dir, 'bill.json'))).toEqual({ id: scans[0]!.id, version: 2 });
  expect(ai('scans')).toEqual([]);

  await page.reload();
  await expect(page.getByText('Waiting to be read')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open in New Bill' }).click();
  await expect(page.locator('input[name="billNo"]')).toHaveValue('SC-1');
  await expect(page.getByLabel('Item 1 name', { exact: true })).toHaveValue('Scan Salt 1kg');
  // Both pages came along.
  await expect(page.getByText('2 attached')).toBeVisible();
  await page.getByRole('button', { name: '+ Add Scan Traders' }).click();
  const post = page.getByRole('button', { name: 'Post purchase', exact: true });
  await page.getByRole('button', { name: 'Save item', exact: true }).click();
  await post.click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Purchase posted (1 item)' }),
  ).toBeVisible();
  const bills = (await staff('purchase_bills?select=client_id,total_paise')) as unknown[];
  expect(bills).toEqual([{ client_id: scans[0]!.id, total_paise: 50000 }]);
  // The posted bill itself holds both pages, not only the form before it.
  expect(await staff('purchase_bill_images?select=sort_order')).toHaveLength(2);
});

// 0105 (owner, 24 Dec: "it stops me on every second bill, most are handwritten"): no supplier and no readable name. The
// owner answers once, without a new photo; the bill is filled, picked and posted, and the same writing is known next time.
test('a handwritten bill with unclear names never stops', async ({ page }) => {
  test.setTimeout(120000);
  await onlyClaude(page);
  const { staff, ai, dir } = await newShop(page);
  const item = (name: string, unit1: string, unit2: string | null, conv1: number | null) => {
    const id = crypto.randomUUID();
    return staff('rpc/create_item_v2', {
      p_item_id: id,
      p_client_id: id,
      p_item: { name, unit1, unit2, conv1, tax_rate_bp: 0 },
    });
  };
  await item('Toy Car', 'Pcs', null, null);
  await item('Teddy Bear', 'Ctn', 'Pcs', 20);
  await page.goto('/purchases');
  await page.getByRole('link', { name: /Scan · AI bills/ }).click();
  const box = page.getByRole('region', { name: 'Scan bill' });
  await expect(box.getByRole('button', { name: '📷 Scan bill' })).toBeEnabled();
  await box.getByLabel('Bill photos').setInputFiles({
    name: 'hand.png',
    mimeType: 'image/png',
    buffer: Buffer.from(await paper(page, 'taaraa 20 x 140 = 2800'), 'base64'),
  });
  await box.getByRole('button', { name: 'Send this bill (1 page)' }).click();
  await expect(box.getByText('Waiting to be read')).toBeVisible();
  const [scan] = ai('scans') as { id: string; note: string | null }[];
  expect(scan!.note).toBeNull();
  ai('unreadable', scan!.id, 'Supplier not clear');

  await page.reload();
  await expect(box.getByText('Could not be read: Supplier not clear')).toBeVisible();
  await box.getByRole('button', { name: 'Answer, read again' }).click();
  await box.getByLabel('Who is this bill from?').fill('Toy House');
  await box.getByLabel('Hard to read? Say the item names (optional)').fill('car, teddy');
  await box.getByRole('button', { name: 'Save, read again' }).click();
  await expect(box.getByText('Waiting to be read')).toBeVisible();
  expect(ai('scans')).toMatchObject([
    { id: scan!.id, supplier: 'Toy House', note: 'car, teddy', supplier_id: null },
  ]);

  const line = (text: string, top: number) => ({
    flags: ['name_unclear'],
    source_text: text,
    qty: 20,
    unit_price_paise: 14000,
    printed_line_total_paise: 280000,
    strip: { page: 1, top, bottom: top + 5 },
  });
  const read = (scan_note: string | null) => {
    writeFileSync(
      join(dir, 'hand.json'),
      JSON.stringify({
        id: scan!.id,
        scan_note,
        printed_total_paise: 560000,
        lines: [line('taaraa', 7), line('taay', 13)],
      }),
    );
    return ai('draft', join(dir, 'hand.json'));
  };
  // Read before the names were given: refused, with the new names, instead of losing them.
  expect(() => read(null)).toThrow(/now: car, teddy/);
  read('car, teddy');
  await page.reload();
  await page.getByRole('button', { name: 'Open in New Bill' }).click();
  const first = page.getByRole('region', { name: 'Item 1', exact: true });
  const second = page.getByRole('region', { name: 'Item 2', exact: true });
  await expect(first.getByAltText('This line on the bill')).toBeVisible();
  await expect(page.getByTestId('not-ready')).toContainText('2 items not ready');
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/unclear.png`, fullPage: true });
  await page.getByRole('button', { name: '+ Add Toy House' }).click();
  await first.getByLabel('Item 1 name', { exact: true }).fill('car');
  await first.getByRole('button', { name: 'Toy Car', exact: true }).click();
  await expect(first.getByLabel('Item 1 quantity')).toHaveValue('20');
  await second.getByLabel('Item 2 name', { exact: true }).fill('teddy');
  await second.getByRole('button', { name: 'Teddy Bear', exact: true }).click();
  await expect(second.getByText('20 of what?')).toBeVisible();
  await expect(page.getByTestId('not-ready')).toContainText('1 item not ready');
  if (process.env.SHOTS)
    await page.screenshot({ path: `${process.env.SHOTS}/unit.png`, fullPage: true });
  await second
    .getByRole('group', { name: 'Item 2 purchased in' })
    .getByRole('button', { name: 'Pcs' })
    .click();
  await expect(page.getByTestId('printed-total')).toHaveText('Written on the bill₹5,600.00');
  await page.getByRole('button', { name: 'Post purchase', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Purchase posted (2 items)' }),
  ).toBeVisible();
  expect(
    await staff(
      'purchase_bills?select=client_id,total_paise,parties!purchase_bills_party_id_fkey(name)',
    ),
  ).toEqual([{ client_id: scan!.id, total_paise: 560000, parties: { name: 'Toy House' } }]);
  // The list links the posted bill to its draft; the same writing is then known for this supplier.
  await page.goto('/purchases');
  await page.getByRole('link', { name: /Scan · AI bills/ }).click();
  await expect(box.getByRole('button', { name: '📷 Scan bill' })).toBeEnabled();
  await expect
    .poll(() => ai('learned', 'Toy House').posted[0]?.lines, { timeout: 15000 })
    .toMatchObject([
      { written: 'taaraa', item: 'Toy Car' },
      { written: 'taay', item: 'Teddy Bear', unitName: 'Pcs' },
    ]);
});

// 0112 (owner, 26 Dec): Ask Claude starts the owner's reading task. Claude itself is never called from a test: the answer of the
// one call that would reach it is given here; everything before it, the locked store included, is real.
test('Ask Claude is set up once in Settings and then starts the reading', async ({ page }) => {
  test.setTimeout(120000);
  await onlyClaude(page);
  const { staff } = await newShop(page);
  await page.goto('/purchases');
  await page.getByRole('link', { name: /Scan · AI bills/ }).click();
  const box = page.getByRole('region', { name: 'Scan bill' });
  const start = box.getByRole('button', { name: 'Ask Claude' });
  await expect(box.getByRole('button', { name: '📷 Scan bill' })).toBeEnabled();
  await expect(start).toHaveCount(0);
  await box.getByLabel('Bill photos').setInputFiles({
    name: 'p.png',
    mimeType: 'image/png',
    buffer: Buffer.from(await paper(page, 'READ NOW'), 'base64'),
  });
  await box.getByRole('button', { name: /Send this bill/ }).click();
  await expect(box.getByText(/Waiting to be read/)).toBeVisible();
  await start.click();
  await box.getByRole('alert').getByRole('link', { name: 'open Settings' }).click();

  const panel = page.getByRole('region', { name: 'Ask Claude' });
  await expect(panel.getByRole('heading', { name: 'Ask Claude button' })).toBeInViewport();
  const token = `sk-ant-oat01-${'Test_only-'.repeat(5)}`;
  await panel
    .getByLabel('Link from Claude')
    .fill('https://api.anthropic.com/v1/claude_code/routines/trig_01TestTestTestTest/fire');
  await panel.getByLabel('Token').fill(token);
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(panel.getByText('Set up. Not used yet.')).toBeVisible();
  await expect(panel.getByLabel('Token')).toHaveCount(0);
  expect(
    JSON.stringify(await staff('bill_readers?select=id,created_at,last_problem')),
  ).not.toContain('sk-ant');

  const asked: unknown[] = [];
  await page.route('**/rest/v1/rpc/start_bill_reading', (route) => {
    asked.push(route.request().postDataJSON());
    return route.fulfill({
      json: {
        state: 'started',
        waiting: 1,
        since: new Date().toISOString(),
        next: new Date(Date.now() + 300_000).toISOString(),
      },
    });
  });
  await page.goto('/purchases');
  await page.getByRole('link', { name: /Scan · AI bills/ }).click();
  await start.click();
  await expect(box.getByRole('status')).toContainText('Claude started at');
  expect(asked).toHaveLength(1);
  await expect(box.getByText(/Waiting to be read/)).toBeVisible();
});

// 0113 (owner, 26 Dec: "build our own reader … read the same way you read, with a small cut out of what it couldn't read, enter
// everything it recalls"): the real models read a made-up bill in the browser, no AI key and no outside service.
const bill = (page: Page, lines: [name: string, amount: string][], total: string) =>
  page.evaluate(
    ([rows, sum]) => {
      const c = document.createElement('canvas');
      c.width = 900;
      c.height = 1100;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#fbfaf5';
      ctx.fillRect(0, 0, 900, 1100);
      ctx.fillStyle = '#1a2a6b';
      ctx.font = '46px sans-serif';
      rows.forEach(([name, amount], i) => {
        ctx.fillText(name, 70, 220 + i * 110);
        ctx.fillText(amount, 640, 220 + i * 110);
      });
      ctx.fillRect(600, 160 + rows.length * 110, 240, 4);
      ctx.fillText(sum, 640, 230 + rows.length * 110);
      return c.toDataURL('image/png').split(',')[1]!;
    },
    [lines, total] as const,
  );

test('the app reads a bill itself: asked once, remembered the next time, also without a signal', async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  const { staff, ai } = await newShop(page);
  const item = (name: string) => {
    const id = crypto.randomUUID();
    return staff('rpc/create_item_v2', {
      p_item_id: id,
      p_client_id: id,
      p_item: { name, unit1: 'Pcs', unit2: null, conv1: null, tax_rate_bp: 0 },
    });
  };
  await item('Toy Car');
  await item('Teddy Bear');
  const box = page.getByRole('region', { name: 'Scan bill' });
  const drafts = page.getByRole('group', { name: 'AI drafts' });
  const toScan = async () => {
    await page.goto('/purchases');
    await page.getByRole('link', { name: /Scan · AI bills/ }).click();
    await expect(box.getByRole('button', { name: '📷 Scan bill' })).toBeEnabled();
  };
  const take = async (lines: [string, string][], total: string) =>
    box.getByLabel('Bill photos').setInputFiles({
      name: 'bill.png',
      mimeType: 'image/png',
      buffer: Buffer.from(await bill(page, lines, total), 'base64'),
    });
  const send = box.getByRole('button', { name: 'Send this bill (1 page)' });

  await toScan();
  await take(
    [
      ['Gaadi x 4', '560'],
      ['Bhalu x 2', '900'],
    ],
    '1460',
  );
  await box.getByLabel('Who is this bill from?').fill('Toy House');
  await send.click();
  await expect(drafts.getByText('· read by the app')).toBeVisible({ timeout: 90000 });
  await expect(drafts).toContainText('₹1,460.00');
  expect(ai('scans')).toEqual([]);
  await drafts.getByRole('button', { name: 'Open in New Bill' }).click();
  const line = (n: number) => page.getByRole('region', { name: `Item ${n}`, exact: true });
  // Nothing is known yet: both names are asked, each beside its own piece of the photo.
  await expect(page.getByTestId('not-ready')).toContainText('2 items not ready');
  await expect(line(1).getByAltText('This line on the bill')).toBeVisible();
  const size = await line(2)
    .getByAltText('This line on the bill')
    .evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight]);
  expect(size[1]!).toBeLessThan(160);
  if (process.env.SHOTS) await line(1).screenshot({ path: `${process.env.SHOTS}/own-asked.png` });
  await page.getByRole('button', { name: '+ Add Toy House' }).click();
  await line(1).getByLabel('Item 1 name', { exact: true }).fill('car');
  await line(1).getByRole('button', { name: 'Toy Car', exact: true }).click();
  await line(2).getByLabel('Item 2 name', { exact: true }).fill('teddy');
  await line(2).getByRole('button', { name: 'Teddy Bear', exact: true }).click();
  await expect(line(1).getByLabel('Item 1 quantity')).toHaveValue('4');
  await page.getByRole('button', { name: 'Post purchase', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Purchase posted (2 items)' }),
  ).toBeVisible();

  // The next bill in the same writing: other quantities, the lines the other way round. Nothing is asked.
  await toScan();
  await expect(drafts).toHaveCount(0);
  const next: [string, string][] = [
    ['Bhalu x 3', '1350'],
    ['Gaadi x 6', '840'],
  ];
  await take(next, '2190');
  await box.getByLabel('Who is this bill from?').fill('Toy House');
  await send.click();
  await drafts.getByRole('button', { name: 'Open in New Bill' }).click({ timeout: 90000 });
  await expect(page.getByLabel('Item 1 name', { exact: true })).toHaveValue('Teddy Bear');
  await expect(page.getByLabel('Item 2 name', { exact: true })).toHaveValue('Toy Car');
  await expect(page.getByTestId('not-ready')).toHaveCount(0);
  if (process.env.SHOTS) await line(1).screenshot({ path: `${process.env.SHOTS}/own-known.png` });
  await page.getByRole('button', { name: 'Post purchase', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Purchase posted (2 items)' }),
  ).toBeVisible();
  expect(
    await staff(
      'purchase_bill_items?select=qty,line_total_paise&order=created_at.desc,line_no&limit=2',
    ),
  ).toEqual([
    { qty: 3, line_total_paise: 135000 },
    { qty: 6, line_total_paise: 84000 },
  ]);

  // No signal: the reader and what it knows are on the phone.
  await toScan();
  await context.setOffline(true);
  await take([['Gaadi x 5', '700']], '700');
  await box.getByLabel('Who is this bill from?').fill('Toy House');
  await send.click();
  await box.getByRole('button', { name: 'No signal? Read it here now' }).click();
  await expect(page.getByLabel('Item 1 name', { exact: true })).toHaveValue('Toy Car', {
    timeout: 90000,
  });
  await expect(page.getByText(/bill-photo-1\.webp/)).toBeVisible();
  await page
    .getByRole('button', { name: 'Save on this device (syncs later)', exact: true })
    .click();
  await expect(page.getByLabel('Item 1 name', { exact: true })).toHaveValue('');
  await context.setOffline(false);
  const third = () =>
    staff(
      'purchase_bills?select=total_paise,parties!purchase_bills_party_id_fkey(name),purchase_bill_images(sort_order)&total_paise=eq.70000',
    );
  await expect
    .poll(async () => JSON.stringify(await third()), { timeout: 60000 })
    .toBe(
      JSON.stringify([
        {
          total_paise: 70000,
          parties: { name: 'Toy House' },
          purchase_bill_images: [{ sort_order: 0 }],
        },
      ]),
    );
});

/** One voucher as an accounting program shows it in a ledger: no headings, "20- 0 pkt" at a rate for a kg. */
const ledger = (page: Page) =>
  page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1100;
    c.height = 420;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 1100, 420);
    ctx.fillStyle = '#111';
    ctx.font = '24px sans-serif';
    const put = (y: number, ...cells: [string, number][]) =>
      cells.forEach(([t, x]) => ctx.fillText(t, x, y));
    put(50, ['27-Dec-26', 20], ['To Sales A/c', 170], ['Sales', 640], ['3610', 760], ['47,840.00', 880]); // prettier-ignore
    put(110, ['CHINI STAR 50KG', 170], ['10- 0 pkt', 450], ['55.50/Kg', 590], ['27,750.00', 730]);
    put(160, ['Chana Desi', 170], ['5- 0 pkt', 450], ['83.00/Kg', 590], ['12,450.00', 730]);
    put(210, ['Badi Mini', 170], ['4- 0 pkt', 450], ['1910.00/pkt', 580], ['7,640.00', 730]);
    put(270, ['New Ref 3610', 170], ['47,840.00 Dr', 450]);
    return c.toDataURL('image/png').split(',')[1]!;
  });

test('goods counted in packs and priced by the kg go in as packs, whoever read the bill', async ({
  page,
}) => {
  test.setTimeout(120000);
  const { staff } = await newShop(page);
  const id = crypto.randomUUID();
  await staff('rpc/create_item_v2', {
    p_item_id: id,
    p_client_id: id,
    p_item: { name: 'Chana Desi', unit1: 'Bag', unit2: 'Kg', conv1: 50, tax_rate_bp: 0 },
  });
  const box = page.getByRole('region', { name: 'Scan bill' });
  const drafts = page.getByRole('group', { name: 'AI drafts' });
  await page.goto('/purchases');
  await page.getByRole('link', { name: /Scan · AI bills/ }).click();
  await expect(box.getByRole('button', { name: '📷 Scan bill' })).toBeEnabled();
  await box.getByLabel('Bill photos').setInputFiles({
    name: 'bill.png',
    mimeType: 'image/png',
    buffer: Buffer.from(await ledger(page), 'base64'),
  });
  await box.getByLabel('Who is this bill from?').fill('Grain House');
  await box.getByRole('button', { name: 'Send this bill (1 page)' }).click();
  await drafts.getByRole('button', { name: 'Open in New Bill' }).click({ timeout: 90000 });

  const line = (n: number) => page.getByRole('region', { name: `Item ${n}`, exact: true });
  // Three lines: the head of the voucher and its number are no goods.
  await expect(line(3)).toBeVisible();
  await expect(line(4)).toHaveCount(0);
  await expect(page.getByLabel('Item 1 name', { exact: true })).toHaveValue('CHINI STAR 50KG');
  await expect(line(1).getByLabel('Item 1 quantity')).toHaveValue('10');
  const shot = async (name: string) => {
    if (!process.env.SHOTS) return;
    await page.setViewportSize({ width: 390, height: 844 });
    for (const n of [1, 2, 3])
      await line(n).screenshot({ path: `${process.env.SHOTS}/${name}-${n}.png` });
  };
  await shot('packs');
  // This item is kept in bags of 50 kg; these hold 30.
  await expect(line(2).getByLabel('Item 2 quantity')).toHaveValue('5');
  await expect(line(2)).toContainText('30 Kg');
  await page.getByRole('button', { name: '+ Add Grain House' }).click();
  for (const n of [1, 3])
    await line(n)
      .getByRole('button', { name: /Save item/ })
      .click();
  await shot('packs-saved');
  await page.getByRole('button', { name: 'Post purchase', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Purchase posted (3 items)' }),
  ).toBeVisible();
  // Ten packs of 50 kg, five of 30, four that are only counted; the money is the bill's.
  expect(
    await staff(
      'purchase_bill_items?select=qty,unit_level,unit_name_snapshot,conv1_snapshot,line_total_paise&order=line_no',
    ),
  ).toEqual([
    { qty: 10, unit_level: 1, unit_name_snapshot: 'Pkt', conv1_snapshot: 50, line_total_paise: 2775000 }, // prettier-ignore
    { qty: 5, unit_level: 1, unit_name_snapshot: 'Bag', conv1_snapshot: 30, line_total_paise: 1245000 }, // prettier-ignore
    { qty: 4, unit_level: 1, unit_name_snapshot: 'Pkt', conv1_snapshot: null, line_total_paise: 764000 }, // prettier-ignore
  ]);
});
