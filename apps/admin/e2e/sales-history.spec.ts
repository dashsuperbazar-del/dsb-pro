import {
  stockTask,
  addItemForm,
  reviewPayment,
  fillBillItem,
  acceptNoSupplier,
  openItem,
} from './design-helpers';
import { test, expect } from '@playwright/test';
import { addByTap } from './pos-shop-setup';

const PASSWORD = 'TestOnly-2026!pw';
function uniqueEmail() {
  return `history-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}
async function createOwnerShop(page: import('@playwright/test').Page) {
  await page.goto('/signup');
  await page.getByLabel('Email').fill(uniqueEmail());
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await page.goto('/');
  await page.getByLabel('Shop name').fill('Sales History Shop');
  await page.getByRole('button', { name: 'Create your shop' }).click();
  await expect(page.getByText(/Overview/)).toBeVisible();
}

test('a voided sale is hidden by default, shown with Show voided, and never deleted', async ({
  page,
}) => {
  acceptNoSupplier(page);
  test.setTimeout(90000);
  await createOwnerShop(page);
  await page.goto('/inventory');
  await addItemForm(page);
  await page.getByPlaceholder('Item name').fill('Hide Void Item');
  await page.getByPlaceholder('SKU', { exact: true }).fill(`HV-${Date.now()}`);
  await page.getByPlaceholder('Big unit (e.g. case)').fill('piece');
  await page.getByRole('button', { name: 'Create item' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Created Hide Void Item' }).first(),
  ).toBeVisible();
  await stockTask(page, 'Items');
  await openItem(page, 'Hide Void Item');
  const priceForm = page.getByRole('button', { name: 'Set price' }).locator('xpath=..');
  await priceForm.locator('input[name="price"]').fill('10');
  await page.getByRole('button', { name: 'Set price' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Price history updated' }).first(),
  ).toBeVisible();
  await stockTask(page, 'Purchases');
  const purchase = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Post purchase' }) });
  await fillBillItem(purchase, 1, 'Hide Void Item', '5', '5');
  await purchase.getByRole('button', { name: 'Post purchase' }).click();
  await expect(page.getByRole('status')).toContainText(
    'Purchase posted (1 item) and stock updated',
  );

  await page.goto('/pos');
  await addByTap(page, 'Hide Void Item', '1');
  await reviewPayment(page);
  await page.getByLabel('Amount ₹').first().fill('10');
  await reviewPayment(page);
  await page.getByRole('button', { name: 'Finalize sale' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Sale finalized' }).first(),
  ).toBeVisible();

  await page.goto('/sales-history');
  const list = page.getByTestId('sales-list');
  const cards = list.getByRole('button', { name: /INV-/ });
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('Paid');
  page.once('dialog', (d) => void d.accept());
  await cards.click();
  await page.getByLabel('Invoice detail').getByRole('button', { name: 'Void sale' }).click();
  await expect(page.getByText(/voided\./).first()).toBeVisible();
  await expect(cards).toHaveCount(0);
  await expect(page.getByTestId('sales-list-count')).toContainText(
    'Showing 0 of 1 loaded items. 1 voided item hidden.',
  );
  await page.getByLabel('Show voided').check();
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText('Void');
  await expect(page.getByTestId('sales-list-count')).toHaveText('Showing 1 of 1 loaded items.');
  await page.reload();
  await expect(page.getByLabel('Show voided')).toBeChecked();
  await expect(cards).toBeVisible();
});

test('Sales history follows the language chosen on the More page', async ({ page }) => {
  await createOwnerShop(page);
  await page.goto('/more');
  await page.getByLabel('Language').selectOption('hi');
  await page.goto('/sales-history');
  await expect(page.getByRole('heading', { name: 'बिक्री इतिहास' })).toBeVisible();
});
