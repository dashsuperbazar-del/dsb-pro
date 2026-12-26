import { stockTask, addItemForm, fillBillItem, acceptNoSupplier, openItem } from './design-helpers';
import { test, expect } from './test';

// A confirmed bill frees the form at once; the lists that are read again after it may be slow and finish later.
const PASSWORD = 'TestOnly-2026!pw';
function uniqueEmail() {
  return `fastpost-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

test('Post is free, the bill announced and opened while the stock reload is still held back; prices go in one request', async ({
  page,
}) => {
  acceptNoSupplier(page);
  await page.goto('/signup');
  await page.getByLabel('Email').fill(uniqueEmail());
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await page.goto('/');
  await page.getByLabel('Shop name').fill('Fast Post Shop');
  await page.getByRole('button', { name: 'Create your shop' }).click();
  await expect(page.getByText(/Overview/)).toBeVisible();
  await page.goto('/inventory');
  await addItemForm(page);
  await page.getByPlaceholder('Item name').fill('Fast Item');
  await page.getByPlaceholder('Big unit (e.g. case)').fill('piece');
  await page.getByRole('button', { name: 'Create item' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Created Fast Item' }).first(),
  ).toBeVisible();

  await stockTask(page, 'Purchases');
  const purchase = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Post purchase' }) });
  await fillBillItem(purchase, 1, 'Fast Item', '4', '10');

  // Hold back the stock reload that follows the post (the bill post itself is not delayed).
  let holding = false;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  let heldReads = 0;
  await page.route(/\/rest\/v1\/stock_current/, async (route) => {
    if (holding && route.request().method() === 'GET') {
      heldReads++;
      await gate;
    }
    await route.continue();
  });
  holding = true;
  await purchase.getByLabel('Open the bill after posting').uncheck();
  await purchase.getByRole('button', { name: 'Post purchase' }).click();

  const status = page.getByRole('status').filter({ hasText: 'Purchase posted' });
  await expect(status).toContainText('Purchase posted (1 item) and stock updated.');
  await expect.poll(() => heldReads).toBeGreaterThan(0);
  // The form is free: it is cleared, not stuck on "Posting…", and the next bill can be started and posted.
  await expect(purchase.getByRole('button', { name: 'Posting…' })).toHaveCount(0);
  await expect(purchase.getByLabel('Item 1 name', { exact: true })).toHaveValue('');
  await fillBillItem(purchase, 1, 'Fast Item', '1', '10');

  // Owner, 26 Dec: the sale prices of a bill go in one request, and the saved bill opens after it, while the lists
  // are still being read.
  const saved: number[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/rpc/set_sale_prices')) saved.push(r.postDataJSON().p_prices.length);
    if (r.url().includes('/rpc/set_item_price')) saved.push(-1);
  });
  await purchase.getByLabel('Item 1 retail ₹', { exact: true }).fill('15');
  await purchase.getByLabel('Item 1 wholesale price ₹', { exact: true }).fill('14');
  await purchase.getByLabel('Open the bill after posting').check();
  await purchase.getByRole('button', { name: 'Post purchase' }).click();
  await expect(page).toHaveURL(/\/purchases\?bill=/);
  expect(saved).toEqual([2]);

  release();
  await page.goto('/inventory');
  await stockTask(page, 'Items');
  await openItem(page, 'Fast Item');
  await expect(page.getByLabel('item peek')).toContainText('Stock 5 piece');
  await expect(page.getByLabel('item peek')).toContainText('₹15.00');
});
