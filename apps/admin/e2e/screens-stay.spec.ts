import { expect, test, type Page } from '@playwright/test';
import { setupPosShop } from './pos-shop-setup';

// App renders again on every order poll (30 s, and whenever the app comes to the front). A screen being filled in
// must not be rebuilt by it (audit, 22 Dec: Stock close lost its counts; Stock adjust would have changed its item).
async function orderPoll(page: Page) {
  const polled = page.waitForResponse((r) => /online_orders|order/.test(r.url()) && r.ok());
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await polled;
  await page.waitForTimeout(300);
}

test('Stock close and Stock adjust keep what was typed when the app refreshes', async ({
  page,
}) => {
  test.setTimeout(90000);
  await setupPosShop(page, 'screens-stay');
  await page.goto('/stock-close');
  const counted = page.getByLabel('Counted Basmati rice 1kg');
  await counted.fill('38');
  await expect(page.getByTestId('close-result')).toContainText('Sold 2');
  const mark = await counted.evaluateHandle((el) => el);
  await orderPoll(page);
  await expect(counted).toHaveValue('38');
  expect(await mark.evaluate((el) => el.isConnected)).toBe(true); // the same box, not a rebuilt screen
  await page.reload(); // the phone closed the app
  await expect(counted).toHaveValue('38');

  await page.goto('/inventory');
  await page.getByRole('button', { name: /Basmati rice 1kg/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('link', { name: /Adjust stock/ })
    .click();
  await expect(page).toHaveURL(/\/stock-adjust$/); // the item was taken out of the address
  const item = page.locator('main select').first();
  await expect(item.locator('option:checked')).toContainText('Basmati rice 1kg');
  const box = page.getByLabel(/^Counted quantity/);
  await box.fill('39');
  await orderPoll(page);
  await expect(box).toHaveValue('39');
});
