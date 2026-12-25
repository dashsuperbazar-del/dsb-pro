import pg from 'pg';
import {
  acceptNoSupplier,
  addItemForm,
  fillBillItem,
  openItem,
  reviewPayment,
  stockTask,
} from './design-helpers';
import { swReady } from './sw-ready';
import { expect, test } from './test';

// Owner, 25 Dec 2026: old cartons (120) first in POS, the new size (144) one tap away, each at its own price (0109).
const PASSWORD = 'TestOnly-2026!pw';
// Reads what was stored; the app itself never uses it.
const DB_URL = process.env.E2E_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
async function soldLines(shop: string) {
  const client = new pg.Client({ connectionString: DB_URL });
  await client.connect();
  try {
    const { rows } = await client.query<{ line: string }>(
      `select l.qty::float8||' '||l.unit_name_snapshot||' = '||l.base_qty::float8||' @ '||l.unit_price_paise as line
         from sale_invoice_items l join sale_invoices s on s.id=l.sale_invoice_id join shops h on h.id=s.shop_id
        where h.name=$1 order by s.created_at,l.line_no`,
      [shop],
    );
    return rows.map((r) => r.line);
  } finally {
    await client.end();
  }
}

test('each carton size has its own price: set on the bill, asked in POS, billed offline', async ({
  page,
  context,
}) => {
  test.setTimeout(150000);
  acceptNoSupplier(page);
  const shop = `Carton Prices ${Date.now()}`;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/signup');
  await page
    .getByLabel('Email')
    .fill(`prices-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await page.goto('/');
  await page.getByLabel('Shop name').fill(shop);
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

  // The bill: two old cartons at ₹600, then two of 144. Only the new size's wholesale price is typed.
  await stockTask(page, 'Purchases');
  const purchase = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Post purchase' }) })
    .last();
  const posted = async (prices: number) => {
    await purchase.getByRole('button', { name: 'Post purchase' }).click();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: `updated: ${prices}.` })
        .first(),
    ).toBeVisible();
    await expect(purchase.getByLabel('Item 1 name', { exact: true })).toHaveValue('');
  };
  const sale = purchase.getByRole('group', { name: 'Item 1 sale prices', exact: true });
  await fillBillItem(purchase, 1, 'Parle G', '2', '480');
  await sale.getByRole('button', { name: 'CTN', exact: true }).click();
  await sale.getByLabel('Item 1 retail ₹', { exact: true }).fill('600');
  await sale.getByLabel('Item 1 wholesale price ₹', { exact: true }).fill('540');
  await sale.getByLabel('Item 1 retail ₹ per PC', { exact: true }).fill('5.50');
  await posted(3);
  await fillBillItem(purchase, 1, 'Parle G', '2', '604.80');
  const size = purchase.getByRole('group', { name: 'Item 1 CTN size', exact: true });
  await size.getByRole('button', { name: 'Item 1 other CTN size' }).click();
  await size.getByLabel('Item 1 PC in one CTN').fill('144');
  await size.getByLabel('Item 1 PC in one CTN').press('Enter');
  // The price of a carton of 120 is never shown as this one's: only the same rate is suggested.
  const big = sale.getByLabel('Item 1 retail ₹ per CTN of 144 PC', { exact: true });
  await expect(big).toHaveValue('');
  await expect(big).toHaveAttribute('placeholder', 'Same rate: 720.00');
  await sale.getByLabel('Item 1 wholesale ₹ per CTN of 144 PC', { exact: true }).fill('640');
  await posted(1);

  // POS starts on the old carton; 144 is one tap, and its price is asked once.
  await page.goto('/pos');
  const search = page.getByLabel('Find product');
  const units = page.getByRole('group', { name: 'Unit for Parle G' });
  const row = page.locator('#pos-cart tr').filter({ hasText: 'Parle G' });
  const add = async () => {
    await search.fill('Parle G');
    await page.getByRole('button', { name: 'Add Parle G', exact: true }).click();
  };
  await search.fill('Parle G');
  // The old size stands in front of the new one.
  await expect(units.getByRole('button')).toHaveText(['CTN 120', 'CTN 144', 'PC']);
  await units.getByRole('button', { name: 'CTN 120' }).click();
  await add();
  await expect(row).toContainText('₹600.00');
  await row
    .getByRole('group', { name: 'Bill unit for Parle G' })
    .getByRole('button', { name: 'CTN 144' })
    .click();
  const prompt = page.getByRole('form', { name: 'Enter a price' });
  await expect(prompt).toContainText('no retail price for CTN of 144');
  await expect(prompt.getByLabel(/^Price/)).toHaveValue('720.00');
  await prompt.getByRole('button', { name: 'Use this price' }).click();
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('CTN of 144');
  await expect(row).toContainText('₹720.00');
  await reviewPayment(page);
  await page.getByLabel('Amount ₹').first().fill('720');
  await page.getByRole('button', { name: 'Finalize sale' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Sale finalized' }).first(),
  ).toContainText('Saved as sale price: Parle G');
  expect(await soldLines(shop)).toEqual(['1 CTN of 144 = 144 @ 72000']);

  // The item page: the stock went down by 144 pieces, and each size has its prices.
  await page.goto('/inventory');
  await openItem(page, 'Parle G');
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByTestId('item-stock')).toHaveText(/^384\sPC$/);
  const priced = (name: string) =>
    sheet.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
  await expect(priced('CTN of 120')).toContainText('₹600.00');
  await expect(priced('CTN of 144')).toContainText('₹720.00');
  await expect(priced('CTN of 144')).toContainText('₹640.00');
  await sheet.getByLabel('New retail price per CTN of 144').fill('715');
  await sheet.getByRole('button', { name: 'Save price' }).click();
  await expect(priced('CTN of 144')).toContainText('₹715.00');
  await sheet.getByRole('button', { name: 'Close' }).first().click();

  // Quick Bill: pieces as before, and the new size with its own price in one tap.
  await page.goto('/quick');
  // The new price has reached this device.
  await expect(page.getByRole('button', { name: 'Add Parle G' })).toContainText('5.50/PC');
  await page.getByLabel('Quick add').fill('parle g 2');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const lines = page.getByRole('list', { name: 'Bill lines' });
  await expect(lines).toContainText('₹11.00');
  await lines.getByRole('button', { name: 'CTN 144' }).click();
  await expect(lines).toContainText('₹1,430.00');
  await lines.getByRole('button', { name: 'CTN 120' }).click();
  await expect(lines).toContainText('₹1,200.00');

  // Without a connection the new size still has its own price, and the server takes the bill as it was made.
  await page.goto('/pos');
  await swReady(page);
  await search.fill('Parle G');
  await expect(units.getByRole('button', { name: 'CTN 144' })).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await search.fill('Parle G');
  await units.getByRole('button', { name: 'CTN 144' }).click();
  await add();
  await expect(row).toContainText('CTN of 144');
  await expect(row).toContainText('₹715.00');
  await reviewPayment(page);
  await page.getByLabel('Amount ₹').first().fill('715');
  await page.getByRole('button', { name: 'Finalize sale' }).click();
  await expect(page.getByText(/on this device/i).first()).toBeVisible();
  await context.setOffline(false);
  await expect
    .poll(() => soldLines(shop), { timeout: 30000 })
    .toEqual(['1 CTN of 144 = 144 @ 72000', '1 CTN of 144 = 144 @ 71500']);

  // The last carton of 144 is sold: only the old size is left, and POS is back on it.
  await page.goto('/pos');
  await search.fill('Parle G');
  await expect(
    page.getByText('2 CTN 0 PC in stock').or(page.getByText('2 CTN in stock')),
  ).toBeVisible();
  await expect(units.getByRole('button', { name: 'CTN 144' })).toHaveCount(0);
});
