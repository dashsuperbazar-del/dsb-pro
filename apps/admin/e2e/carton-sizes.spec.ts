import {
  acceptNoSupplier,
  addItemForm,
  closeBillSheet,
  fillBillItem,
  openItem,
  stockTask,
} from './design-helpers';
import { swReady } from './sw-ready';
import { expect, test } from './test';

// Owner, 25 Dec 2026: Parle G came 120 to a carton and now comes 144. One item, both sizes, no stock lost (0108).
const PASSWORD = 'TestOnly-2026!pw';

test('one item in cartons of 120 and 144: billed, shown, corrected, repeated, and billed offline', async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  acceptNoSupplier(page);
  await page.goto('/signup');
  await page
    .getByLabel('Email')
    .fill(`cartons-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await page.goto('/');
  await page.getByLabel('Shop name').fill('Carton Shop');
  await page.getByRole('button', { name: 'Create your shop' }).click();
  await expect(page.getByText(/Overview/)).toBeVisible();
  await page.goto('/inventory');
  await addItemForm(page);
  await page.getByPlaceholder('Item name').fill('Parle G');
  await page.getByPlaceholder('Big unit (e.g. case)').fill('CTN');
  await page.getByPlaceholder('Small unit (e.g. pack)').fill('PC');
  await page.getByPlaceholder('Small units per big').fill('120');
  await page.getByRole('button', { name: 'Create item' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Created Parle G' }).first(),
  ).toBeVisible();

  await stockTask(page, 'Purchases');
  const purchase = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Post purchase' }) })
    .last();
  const size = purchase.getByRole('group', { name: 'Item 1 CTN size', exact: true });
  const chip = (pack: number) => size.getByRole('button', { name: `${pack} PC`, exact: true });
  const post = async () => {
    await purchase.getByRole('button', { name: 'Post purchase' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'and stock updated' }).first(),
    ).toBeVisible();
    await expect(purchase.getByLabel('Item 1 name', { exact: true })).toHaveValue('');
  };

  // Two old cartons, then a new one: one tap and a number.
  await fillBillItem(purchase, 1, 'Parle G', '2', '480');
  await expect(chip(120)).toHaveAttribute('aria-pressed', 'true');
  await post();
  await fillBillItem(purchase, 1, 'Parle G', '1', '604.80');
  await size.getByRole('button', { name: 'Item 1 other CTN size' }).click();
  await size.getByLabel('Item 1 PC in one CTN').fill('144');
  await size.getByLabel('Item 1 PC in one CTN').press('Enter');
  await expect(chip(144)).toHaveAttribute('aria-pressed', 'true');
  await purchase.getByLabel('Item 1 quantity', { exact: true }).fill('2');
  await expect(purchase.getByTestId('item-1-pieces')).toHaveText('= 288 PC');
  await purchase.getByLabel('Item 1 quantity', { exact: true }).fill('1');
  await post();

  // The next bill starts in the size bought last.
  await purchase.getByLabel('Item 1 name', { exact: true }).fill('Parle G');
  await purchase
    .getByRole('group', { name: 'Matches for item 1', exact: true })
    .getByRole('button', { name: 'Parle G', exact: true })
    .click();
  await expect(chip(144)).toHaveAttribute('aria-pressed', 'true');
  await expect(chip(120)).toHaveAttribute('aria-pressed', 'false');

  // The item page: one stock, both sizes, and a cost that is right for each.
  await stockTask(page, 'Items');
  await openItem(page, 'Parle G');
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByTestId('item-stock')).toHaveText(/^384\sPC$/);
  await expect(sheet.getByTestId('cartons-120')).toHaveText('2 CTN of 120 · use first');
  await expect(sheet.getByTestId('cartons-144')).toHaveText('1 CTN of 144');
  await expect(sheet).toContainText('per CTN of 144 PC');
  await expect(sheet).toContainText('₹504.00 per CTN of 120 PC');
  // One old carton was opened onto the shelf: the split changes, the stock does not.
  await sheet.getByRole('button', { name: 'Correct cartons' }).click();
  await sheet.getByLabel('Full CTN of 120').fill('3');
  await expect(sheet.getByRole('alert')).toContainText('but the stock is 384');
  await sheet.getByLabel('Full CTN of 120').fill('0');
  await sheet.getByLabel('Full CTN of 144').fill('2');
  await expect(sheet.getByTestId('carton-loose')).toHaveText('Loose: 96 PC');
  await sheet.getByRole('button', { name: 'Save cartons' }).click();
  await expect(sheet.getByTestId('cartons-144')).toHaveText('2 CTN of 144');
  await expect(sheet.getByTestId('cartons-120')).toHaveText('96 PC from a CTN of 120 · use first');
  await expect(sheet.getByTestId('item-stock')).toHaveText(/^384\sPC$/);
  await sheet.getByRole('button', { name: 'Close' }).first().click();

  // The posted bill says which carton it was.
  await page.goto('/purchases');
  await page.getByText('₹605.00').first().click();
  await expect(page.locator('.purchase-line')).toContainText('1 CTN of 144 PC × ₹604.80');
  await closeBillSheet(page);

  // Without a connection the sizes are still known, and the bill keeps its own.
  await page.goto('/purchases?new=1');
  await expect(purchase).toHaveAttribute('data-purchase-ready', 'true');
  await swReady(page);
  await context.setOffline(true);
  await page.reload();
  await expect(purchase).toHaveAttribute('data-purchase-ready', 'true');
  await fillBillItem(purchase, 1, 'Parle G', '1', '600');
  await expect(chip(144)).toHaveAttribute('aria-pressed', 'true');
  await purchase
    .getByRole('button', { name: 'Save on this device (syncs later)', exact: true })
    .click();
  await expect(page.getByLabel('Purchases saved on this device')).toContainText(
    '1 CTN of 144 PC Parle G',
  );
  await context.setOffline(false);
  await expect(page.getByLabel('Purchases saved on this device')).toContainText('1 synced', {
    timeout: 30000,
  });
  await page.goto('/inventory');
  await openItem(page, 'Parle G');
  await expect(sheet.getByTestId('item-stock')).toHaveText(/^528\sPC$/);
});
