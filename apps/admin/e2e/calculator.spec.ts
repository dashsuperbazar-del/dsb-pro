import { test, expect, type Page } from '@playwright/test';
import { setupPosShop } from './pos-shop-setup';
// Calculator (owner decisions 4 Dec 2026): exact keypad maths, GST, tape, Items list + CSV export (owner),
// and "To bill" hands the result to Quick Bill as a typed line.
const keys = async (page: Page, seq: string[]) => {
  for (const k of seq) await page.getByRole('button', { name: k, exact: true }).click();
};

test('calculator: %, GST, tape, items + CSV, To bill', async ({ page }) => {
  test.setTimeout(180000);
  await setupPosShop(page, 'calc');
  await page.goto('/calc');
  await expect(page.getByRole('heading', { name: 'Calculator' })).toBeVisible();
  const display = page.getByLabel('Display');

  await keys(page, ['2', '00', 'Plus', '1', '0', 'Percent', 'Equals']);
  await expect(display).toHaveText('220');
  await keys(page, ['Clear', '1', '00']);
  await page.getByRole('button', { name: '+GST' }).click();
  await expect(display).toHaveText('118');

  await page.getByRole('button', { name: '+ Add' }).click();
  await page.getByRole('button', { name: 'Tape' }).click();
  await expect(page.getByText('Tape total 118')).toBeVisible();

  await page.getByRole('button', { name: 'Items' }).click();
  await expect(page.getByLabel('Items')).toContainText('Basmati rice 1kg');
  await expect(page.getByLabel('Items')).toContainText('₹1,200.00');
  await page.getByLabel('Include cost').check();
  const dl = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export items (CSV)' }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/^dsb-items-.*\.csv$/);
  const text = await (await file.createReadStream()).toArray();
  expect(Buffer.concat(text).toString()).toMatch(
    /^v,name,unit,price,wprice,cost,gst,sku\r\n1,Basmati rice 1kg,piece,1200\.00,[0-9.]*,950\.00,/,
  );

  await page.getByRole('button', { name: 'To bill' }).click();
  await expect(page.getByRole('heading', { name: 'Quick Bill' })).toBeVisible();
  await page.getByRole('button', { name: 'Add typed line' }).click();
  await expect(page.getByTestId('qb-total')).toHaveText('₹118.00');
});
