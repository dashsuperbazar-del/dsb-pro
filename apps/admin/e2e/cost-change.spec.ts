import { test, expect } from '@playwright/test';
import { setupPosShop } from './pos-shop-setup';
import { fillBillItem } from './design-helpers';
// U5: a purchase at a new cost prompts a sale price that keeps the old margin; nothing changes until tapped.
test('U5: cost rise on a purchase suggests a margin-keeping sale price', async ({ page }) => {
  test.setTimeout(180000);
  await setupPosShop(page, 'u5-cost'); // bought 40 @ ₹950, retail ₹1,200
  await page.goto('/purchases?new=1');
  const purchase = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Post purchase', exact: true }) })
    .last();
  await expect(purchase).toHaveAttribute('data-purchase-ready', 'true');
  await fillBillItem(purchase, 1, 'Basmati rice 1kg', '10', '1000');
  const note = purchase.locator('.bill-card-costchange');
  await expect(note).toContainText('₹950.00 → ₹1,000.00');
  await expect(note).toContainText('+₹50.00');
  const retail = purchase.getByLabel('Item 1 retail ₹', { exact: true });
  await expect(retail).toHaveValue('1200.00');
  await note.getByRole('button', { name: 'Use ₹1,263.00' }).click();
  await expect(retail).toHaveValue('1263.00');
});

test('U5: item page flags a sale price older than the latest cost change', async ({ page }) => {
  test.setTimeout(180000);
  await setupPosShop(page, 'u5-item');
  await page.goto('/purchases?new=1');
  const purchase = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Post purchase', exact: true }) })
    .last();
  await expect(purchase).toHaveAttribute('data-purchase-ready', 'true');
  await purchase.locator('input[name="billNo"]').fill('U5-2');
  await purchase.locator('select[name="partyId"]').selectOption({ label: 'Sharma Traders' });
  await fillBillItem(purchase, 1, 'Basmati rice 1kg', '10', '1000');
  await purchase.getByLabel('Item 1 retail ₹', { exact: true }).fill('');
  await purchase.getByRole('button', { name: 'Post purchase' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Purchase posted' }).first(),
  ).toBeVisible();
  await page.goto('/prices');
  await page.getByRole('button', { name: /^All/ }).click();
  await page.getByRole('link', { name: 'Basmati rice 1kg', exact: true }).click();
  const flag = page.locator('.bill-card-costchange').first();
  await expect(flag).toContainText('₹950.00 → ₹1,000.00');
  await flag.getByRole('button', { name: 'Use ₹1,263.00' }).click();
  await expect(page.getByLabel('New retail price per piece')).toHaveValue('1263.00');
});
