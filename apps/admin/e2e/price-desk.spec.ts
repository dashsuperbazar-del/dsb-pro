import { test, expect } from '@playwright/test';
import { setupPosShop } from './pos-shop-setup';
// Price Desk (owner decisions 4 Dec 2026): cost/retail/wholesale/margin per unit, Save all, item page with
// margin, below-cost warning and price trend table.
const NAME = 'Basmati rice 1kg';

test('price desk: margin on last cost, save a wholesale price, item page shows below cost + history', async ({
  page,
}) => {
  test.setTimeout(180000);
  await setupPosShop(page, 'pricedesk');
  await page.goto('/prices');
  await expect(page.getByRole('heading', { name: 'Items Price Desk' })).toBeVisible();
  await page.getByRole('button', { name: /^All \(/ }).click();
  const row = page.locator('.pd-row').filter({ hasText: NAME });
  await expect(row).toContainText('cost ₹950.00');
  await expect(row).toContainText('margin 20.8%');

  await row.getByLabel(`Wholesale per piece for ${NAME}`).fill('abc');
  await expect(page.getByRole('button', { name: /Save all/ })).toBeDisabled();
  await row.getByLabel(`Wholesale per piece for ${NAME}`).fill('900');
  await page.getByRole('button', { name: 'Save all (1)' }).click();
  await expect(row).toContainText('Saved');
  await expect(row).toContainText('below cost (wholesale)');

  await row.getByRole('link', { name: NAME }).click();
  await expect(page.getByRole('heading', { name: NAME })).toBeVisible();
  const prices = page.getByLabel('Sale prices');
  await expect(prices).toContainText('Wholesale ₹900.00');
  await expect(prices).toContainText('BELOW COST');
  await expect(prices).toContainText('Retail ₹1,200.00 · 20.8% margin · 26.3% markup');
  await expect(page.getByLabel('Price trend').locator('table')).toContainText('₹900.00');
});
