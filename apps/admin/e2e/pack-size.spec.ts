import { test, expect, type Page } from '@playwright/test';
import { setupPosShop } from './pos-shop-setup';
import { addItemForm, fillBillItem } from './design-helpers';
// U7: a pack size change (box 18 → 24) clears the box price, shows old stock by size, sells an old box as pieces.
const purchaseSection = (page: Page) =>
  page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Post purchase', exact: true }) })
    .last();
async function buyBoxes(page: Page, billNo: string, qty: string) {
  await page.goto('/purchases?new=1');
  const p = purchaseSection(page);
  await expect(p).toHaveAttribute('data-purchase-ready', 'true');
  await p.locator('input[name="billNo"]').fill(billNo);
  await p.locator('select[name="partyId"]').selectOption({ label: 'Sharma Traders' });
  await fillBillItem(p, 1, 'Zed soap', qty, '150', { unit: 'box' });
  await p.getByRole('button', { name: 'Post purchase' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Purchase posted' }).first(),
  ).toBeVisible();
}

test('U7: box 18 → 24 clears the box price, splits stock by size, sells an old box as pieces', async ({
  page,
}) => {
  test.setTimeout(240000);
  await setupPosShop(page, 'u7-pack');
  await page.goto('/inventory');
  await addItemForm(page);
  await page.getByPlaceholder('Item name').fill('Zed soap');
  await page.getByPlaceholder('Big unit (e.g. case)').fill('box');
  await page.getByPlaceholder('Small unit (e.g. pack)').fill('pcs');
  await page.getByPlaceholder('Small units per big').fill('18');
  await page.getByRole('button', { name: 'Create item' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Created' }).first()).toBeVisible();
  await page.goto('/prices');
  await page.getByRole('button', { name: /^All/ }).click();
  await page.getByLabel('Retail per pcs for Zed soap').fill('10');
  await page.getByLabel('Retail per box for Zed soap').fill('170');
  await page.getByRole('button', { name: /Save all/ }).click();
  await expect(page.getByText('Saved').first()).toBeVisible();
  await buyBoxes(page, 'U7-1', '2');

  await page.goto('/prices');
  await page.getByRole('button', { name: /^All/ }).click();
  await page.getByRole('link', { name: 'Zed soap' }).click();
  await page.getByText('Change pack size').click();
  await page.getByLabel('pcs per box').fill('24');
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Save pack size' }).click();
  await expect(page.getByText(/Pack size saved\. 1 old price/)).toBeVisible();
  await expect(page.getByText('Retail no price').first()).toBeVisible();

  await buyBoxes(page, 'U7-2', '1');
  await page.goto('/prices');
  await page.getByRole('button', { name: /^All/ }).click();
  await page.getByRole('link', { name: 'Zed soap' }).click();
  await expect(page.getByTestId('pack-sizes')).toContainText('1 box of 24 + 2 box of 18');

  await page.goto('/pos');
  await page.getByLabel('Find product').fill('Zed soap');
  await page.getByRole('button', { name: 'Add Zed soap', exact: true }).click();
  const line = page.locator('#pos-cart tbody tr').filter({ hasText: 'Zed soap' });
  await line.getByRole('button', { name: 'old box of 18' }).click();
  await expect(page.getByLabel('Cart qty for Zed soap')).toHaveValue('18');
  await expect(line).toContainText('₹180.00');
});
