import { test, expect } from '@playwright/test';
import { addToCart, setupPosShop, toPayment } from './pos-shop-setup';
// 0087 price check (owner decisions 4 Dec 2026): an owner typing a price below the last cost is asked
// "sell anyway?", the sale is flagged, and the flag shows under "To verify (n)" until it is checked.
const NAME = 'Basmati rice 1kg';

test('owner below-cost price: confirm, sale flagged, To verify then OK', async ({ page }) => {
  test.setTimeout(180000);
  await setupPosShop(page, 'pricecheck');
  await page.goto('/pos');
  await expect(page.getByLabel('Find product')).toBeEnabled();
  await addToCart(page, '1');

  // Cancel at the prompt: the price stays as it was.
  let answer: 'no' | 'yes' = 'no';
  const asked: string[] = [];
  page.on('dialog', (d) => {
    asked.push(d.message());
    void (answer === 'yes' ? d.accept() : d.dismiss());
  });
  await page.getByRole('button', { name: 'Change price' }).click();
  await page.getByLabel(`Price for ${NAME}`).fill('900');
  await page.getByLabel(`Price for ${NAME}`).press('Enter');
  await expect(page.locator('#pos-cart tbody tr')).toContainText('₹1,200.00');

  expect(asked.join()).toContain('below cost');
  // Accept: the line takes the typed price.
  answer = 'yes';
  await page.getByRole('button', { name: 'Change price' }).click();
  await page.getByLabel(`Price for ${NAME}`).fill('900');
  await page.getByLabel(`Price for ${NAME}`).press('Enter');
  await expect(page.locator('#pos-cart tbody tr')).toContainText('₹900.00');

  await toPayment(page);
  await page.locator('#pos-payment input[type="number"]').first().fill('900');
  await page.getByRole('button', { name: 'Finalize sale' }).click();
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: /Sale finalized|Saved locally/ })
      .first(),
  ).toBeVisible();

  await expect(async () => {
    await page.goto('/');
    await expect(page.getByText('To verify (1)')).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 60000 });
  await page.getByText('To verify (1)').click();
  await expect(page.locator('.price-flags')).toContainText('below cost');
  await page.locator('.price-flags').getByRole('button', { name: 'OK', exact: true }).click();
  await expect(page.locator('.price-flags')).toHaveCount(0);
});
