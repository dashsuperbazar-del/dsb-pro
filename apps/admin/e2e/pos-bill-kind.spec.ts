import { test, expect } from '@playwright/test';
import { openItem } from './design-helpers';
import { setupPosShop } from './pos-shop-setup';
// Owner decision 4 Dec 2026: Retail / Wholesale applies to the whole bill. Lines re-price both ways; a typed
// price never changes.
const NAME = 'Basmati rice 1kg';

test('switching the bill to Wholesale re-prices the cart, and back to Retail', async ({ page }) => {
  test.setTimeout(150000);
  await setupPosShop(page, 'billkind');
  await page.goto('/inventory');
  await openItem(page, NAME);
  const price = page.getByRole('button', { name: 'Set price' }).locator('xpath=..');
  await price.locator('select[name="kind"]').selectOption('wholesale');
  await price.locator('input[name="price"]').fill('1100');
  await page.getByRole('button', { name: 'Set price' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Price history updated' }).first(),
  ).toBeVisible();

  await page.goto('/pos');
  await expect(page.locator('.pick-list')).toBeVisible();
  const kind = page.getByRole('group', { name: 'Price type' });
  await page.getByRole('button', { name: `Add ${NAME}`, exact: true }).click();
  await expect(page.locator('#pos-cart tbody tr')).toContainText('₹1,200.00');

  await kind.getByRole('button', { name: 'Wholesale' }).click();
  await expect(page.locator('#pos-cart tbody tr')).toContainText('₹1,100.00');
  await expect(page.locator('#pos-cart tbody tr')).toContainText('wholesale');
  await expect(page.getByText(/Wholesale prices applied to the bill/)).toBeVisible();

  await kind.getByRole('button', { name: 'Retail' }).click();
  await expect(page.locator('#pos-cart tbody tr')).toContainText('₹1,200.00');
  await expect(page.locator('#pos-cart tbody tr')).toContainText('retail');

  // A quick double switch: the last click wins, never a stale price.
  await kind.getByRole('button', { name: 'Wholesale' }).click();
  await kind.getByRole('button', { name: 'Retail' }).click();
  await page.waitForTimeout(1500);
  await expect(page.locator('#pos-cart tbody tr')).toContainText('₹1,200.00');
  await expect(kind.getByRole('button', { name: 'Retail' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
