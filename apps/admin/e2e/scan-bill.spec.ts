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

test('a bill scanned in the app is read and posted once, with both pages', async ({ page }) => {
  test.setTimeout(120000);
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

  const scans = ai('scans') as { id: string; pages: string[] }[];
  expect(scans).toHaveLength(1);
  expect(scans[0]!.pages).toHaveLength(2);
  const saved = ai('scan-photo', scans[0]!.pages[0]!, join(dir, 'p1')) as { saved: string };
  expect(readFileSync(saved.saved).subarray(8, 12).toString()).toBe('WEBP');
  const draft = {
    id: scans[0]!.id,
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
