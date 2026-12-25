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

// Owner, 25 Dec 2026: biscuits of one price billed as one, the shelf counted on the supplier's bill or in Stock Manager,
// and what is missing taken off the profit (0110).
const PASSWORD = 'TestOnly-2026!pw';
const DB_URL = process.env.E2E_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
// Reads what was stored; the app itself never uses it.
async function read(shop: string) {
  const client = new pg.Client({ connectionString: DB_URL });
  await client.connect();
  try {
    const { rows: lines } = await client.query<{ line: string }>(
      `select i.name||' '||l.base_qty::float8||' @ '||l.unit_price_paise as line
         from sale_invoice_items l join sale_invoices s on s.id=l.sale_invoice_id join shops h on h.id=s.shop_id
         join items i on i.id=l.item_id
        where h.name=$1 order by s.created_at,l.line_no`,
      [shop],
    );
    const { rows: stock } = await client.query<{ name: string; qty: number }>(
      `select i.name,c.qty_base::float8 as qty from stock_current c join shops h on h.id=c.shop_id
         join items i on i.id=c.item_id where h.name=$1 order by i.name`,
      [shop],
    );
    return { lines: lines.map((r) => r.line), stock };
  } finally {
    await client.end();
  }
}

test('biscuits billed as one: made on the bill, sold in POS and offline, counted, loss in profit', async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  acceptNoSupplier(page);
  const shop = `Groups ${Date.now()}`;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/signup');
  await page
    .getByLabel('Email')
    .fill(`groups-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`);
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
  for (const name of ['Butter', 'Cream']) {
    await page.getByPlaceholder('Item name').fill(name);
    await page.getByPlaceholder('Big unit (e.g. case)').fill('PKT');
    await page.getByPlaceholder('Small unit (e.g. pack)').fill('PC');
    await page.getByPlaceholder('Small units per big').fill('12');
    await page.getByRole('button', { name: 'Create item' }).click();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: `Created ${name}` })
        .first(),
    ).toBeVisible();
  }

  // The bill: the group is made from its first item, and the second one joins it.
  await stockTask(page, 'Purchases');
  const purchase = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Post purchase' }) })
    .last();
  const post = async () => {
    await purchase.getByRole('button', { name: 'Post purchase' }).click();
    await expect(purchase.getByLabel('Item 1 name', { exact: true })).toHaveValue('');
  };
  await fillBillItem(purchase, 1, 'Butter', '5', '48', { unit: 'PKT' });
  await purchase.getByRole('button', { name: 'Edit the item on item 1' }).click();
  await purchase.getByLabel('Item 1 part of').selectOption('new');
  const form = purchase.getByRole('group', { name: 'Item 1 new group' });
  await form.getByLabel('Item 1 group name').fill('Biscuits 5');
  await form.getByLabel('Item 1 group Retail ₹ per PC').fill('5');
  await form.getByLabel('Item 1 group Wholesale ₹ per PKT').fill('54');
  await form.getByRole('button', { name: 'Make the group' }).click();
  await expect(purchase.getByText('Part of Biscuits 5')).toBeVisible();
  await fillBillItem(purchase, 2, 'Cream', '5', '48', { unit: 'PKT' });
  await purchase.getByRole('button', { name: 'Edit the item on item 2' }).click();
  await purchase.getByLabel('Item 2 part of').selectOption({ label: 'Biscuits 5' });
  await purchase.getByRole('button', { name: 'Add to this group' }).click();
  await expect(purchase.getByText('Part of Biscuits 5').last()).toBeVisible();
  await post();
  // The group is only a way to bill: it is never offered to buy.
  await purchase.getByLabel('Item 1 name', { exact: true }).fill('Biscuits');
  await expect(purchase.getByRole('button', { name: 'Biscuits 5', exact: true })).toHaveCount(0);
  await purchase.getByLabel('Item 1 name', { exact: true }).fill('');

  // POS: "Biscuits 5", 2 packets, at the group's price.
  await page.goto('/pos');
  const search = page.getByLabel('Find product');
  const row = page.locator('#pos-cart tr').filter({ hasText: 'Biscuits 5' });
  const sell = async (amount: string) => {
    await search.fill('Biscuits 5');
    await page
      .getByRole('group', { name: 'Unit for Biscuits 5' })
      .getByRole('button', { name: 'PKT', exact: true })
      .click();
    await page.getByRole('button', { name: 'Add Biscuits 5', exact: true }).click();
    await expect(row).toContainText(`₹${amount}`);
    await reviewPayment(page);
    await page.getByLabel('Amount ₹').first().fill(amount);
    await page.getByRole('button', { name: 'Finalize sale' }).click();
  };
  await search.fill('Biscuits 5');
  await expect(page.getByText(/10 PKT( 0 PC)? in stock/)).toBeVisible();
  await sell('60.00');
  await expect(
    page.getByRole('status').filter({ hasText: 'Sale finalized' }).first(),
  ).toBeVisible();

  // Without a connection the group is still billed, against the stock of its items together.
  await page.goto('/pos');
  await swReady(page);
  await search.fill('Biscuits 5');
  await expect(page.getByRole('button', { name: 'Add Biscuits 5', exact: true })).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await sell('60.00');
  await expect(page.getByText(/on this device/i).first()).toBeVisible();
  await context.setOffline(false);
  await expect
    .poll(async () => (await read(shop)).lines, { timeout: 30000 })
    .toEqual(['Biscuits 5 12 @ 6000', 'Biscuits 5 12 @ 6000']);
  const total = (await read(shop)).stock.reduce((sum, s) => sum + s.qty, 0);
  expect(total).toBe(96);
  expect((await read(shop)).stock.find((s) => s.name === 'Biscuits 5')?.qty ?? 0).toBe(0);

  // The next bill of Butter says what was left of it: 40 pieces. The stock changes only by the delivery.
  await page.goto('/purchases?new=1');
  await fillBillItem(purchase, 1, 'Butter', '5', '48', { unit: 'PKT' });
  await purchase.getByLabel('Item 1 left: PC').fill('40');
  await post();
  expect((await read(shop)).stock.reduce((sum, s) => sum + s.qty, 0)).toBe(156);

  // Stock Manager: only Cream is left to count. 40 + 60 and 50 on the shelf, 156 in the app: 6 are missing.
  await page.goto('/stock-manager');
  await expect(page.getByTestId('kept-count')).toContainText('40 PC on the bill');
  await page.getByLabel('Cream: PC on the shelf').fill('50');
  await expect(page.getByTestId('count-result')).toContainText('6 PC missing');
  const save = page.getByRole('button', { name: /^Save this count/ });
  await expect(save).toBeDisabled();
  await page.getByText('Damaged, stolen or lost').click();
  page.once('dialog', (d) => void d.accept());
  await save.click();
  await expect(page.getByRole('status').filter({ hasText: 'count saved' })).toContainText('6 lost');
  expect((await read(shop)).stock).toEqual(
    expect.arrayContaining([
      { name: 'Butter', qty: 100 },
      { name: 'Cream', qty: 50 },
    ]),
  );

  // Two packets sold for ₹120 that cost ₹96, and six pieces lost at ₹4: ₹24 profit, ₹24 loss.
  await page.goto('/reports?tab=profit');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByTestId('stock-loss')).toContainText('Stock loss ₹24.00');
  await expect(page.getByTestId('stock-loss')).toContainText('Profit after loss ₹0.00');

  // The item page says it is billed in the group.
  await page.goto('/inventory');
  await openItem(page, 'Butter');
  await expect(page.getByRole('dialog')).toContainText('Billed as Biscuits 5');

  // Butter leaves after another bill: which of the two that took is not known, so it is counted once more.
  await page.goto('/pos');
  await sell('60.00');
  await expect(
    page.getByRole('status').filter({ hasText: 'Sale finalized' }).first(),
  ).toBeVisible();
  await page.goto('/stock-manager');
  await page.getByText('Items in this group').click();
  await page.getByRole('button', { name: 'Take Butter out of Biscuits 5' }).click();
  await expect(page.getByText('Left the group. Count it here once more')).toBeVisible();
  // Two torn ones are taken off: how many go, not how many are left.
  await page.goto('/stock-adjust');
  await page.getByLabel('Item').selectOption({ label: 'Butter' });
  await page.getByLabel('How many to take off (smallest unit)').fill('2');
  await page.getByRole('button', { name: 'Post stock count' }).click();
  await expect(page.getByRole('status')).toContainText('Stock adjusted');
  // 150 less 12 billed less 2 torn.
  await page.goto('/stock-manager');
  await page.getByLabel('Butter: PC on the shelf').fill('90');
  await page.getByLabel('Cream: PC on the shelf').fill('46');
  await expect(page.getByTestId('count-result')).toContainText('nothing missing');
  page.once('dialog', (d) => void d.accept());
  await save.click();
  await expect(page.getByRole('status').filter({ hasText: 'count saved' })).toBeVisible();
  await expect(page.getByLabel('Butter: PC on the shelf')).toHaveCount(0);
  expect((await read(shop)).stock).toEqual(
    expect.arrayContaining([
      { name: 'Butter', qty: 90 },
      { name: 'Cream', qty: 46 },
    ]),
  );
});
