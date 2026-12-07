import { test, expect } from '@playwright/test';
import { setupPosShop } from './pos-shop-setup';
// Price Desk (owner decisions 4 Dec 2026): cost/retail/wholesale/margin per unit, price links to the item page with
// margin, below-cost warning and price trend table.
const NAME = 'Basmati rice 1kg';

test('price desk: margin on last cost, price link opens item page, set wholesale there, shows below cost + history', async ({
  page,
}) => {
  test.setTimeout(180000);
  await setupPosShop(page, 'pricedesk');
  await page.goto('/prices');
  await expect(page.getByRole('heading', { name: 'Items Price Desk' })).toBeVisible();
  await page.getByRole('button', { name: /^All \(/ }).click();
  const row = page.locator('.pd-row').filter({ hasText: NAME });
  await expect(row).toContainText('cost ₹950.00');
  await expect(row).toContainText('profit ₹250.00 · 20.8% margin');

  // #7: the price is a link straight to the item's price page; prices are set there.
  await row.getByRole('link', { name: `Prices per piece for ${NAME}` }).click();
  await expect(page.getByRole('heading', { name: NAME })).toBeVisible();
  const prices = page.getByLabel('Sale prices');
  await page.getByLabel('New wholesale price per piece').fill('900');
  await page.getByRole('button', { name: 'Save (1)' }).click();
  await expect(prices).toContainText('Wholesale ₹900.00');
  await expect(prices).toContainText('BELOW COST');
  await expect(prices).toContainText('Retail ₹1,200.00 · 20.8% margin · 26.3% markup');
  await expect(page.getByLabel('Price trend').locator('table')).toContainText('₹900.00');
});
