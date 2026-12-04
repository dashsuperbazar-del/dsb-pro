import { test, expect } from '@playwright/test';
import { addToCart, setupPosShop, toPayment } from './pos-shop-setup';
// 0088 (owner, 4 Dec 2026): purchase cost is ignored for sale prices. An owner typing a low price is not asked
// "sell anyway?" and the line is not flagged (only staff typed prices go to "To verify").
const NAME = 'Basmati rice 1kg';

test('owner low price: no cost prompt, no flag', async ({ page }) => {
  test.setTimeout(180000);
  await setupPosShop(page, 'pricecheck');
  await page.goto('/pos');
  await expect(page.getByLabel('Find product')).toBeEnabled();
  await addToCart(page, '1');
  const asked: string[] = [];
  page.on('dialog', (d) => {
    asked.push(d.message());
    void d.dismiss();
  });
  await page.getByRole('button', { name: 'Change price' }).click();
  await page.getByLabel(`Price for ${NAME}`).fill('900');
  await page.getByLabel(`Price for ${NAME}`).press('Enter');
  await expect(page.locator('#pos-cart tbody tr')).toContainText('₹900.00');
  expect(asked).toEqual([]);

  await toPayment(page);
  await page.locator('#pos-payment input[type="number"]').first().fill('900');
  await page.getByRole('button', { name: 'Finalize sale' }).click();
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: /Sale finalized|Saved locally/ })
      .first(),
  ).toBeVisible();
  await page.goto('/');
  await expect(page.getByText(/To verify \(/)).toHaveCount(0);
});
