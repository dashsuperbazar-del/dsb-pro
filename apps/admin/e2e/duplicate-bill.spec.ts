import { test, expect } from '@playwright/test';
import { addItemForm, fillBillItem, itemRow } from './design-helpers';

// The answer to a quick bill is lost although it was saved. The items typed into the same entry then go into that bill
// (owner, 26 Dec: the duplicate question opens the saved bill), so the delivery is owed once and its photos stay.
test('items go into the quick bill this entry had already saved: owed once, both photos kept', async ({
  page,
}) => {
  test.setTimeout(120000);
  page.setDefaultTimeout(10000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/signup');
  await page.getByLabel('Email').fill(`dupbill-${Date.now()}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill('TestOnly-2026!pw');
  await page.getByLabel('Confirm password').fill('TestOnly-2026!pw');
  await page.getByRole('button', { name: 'Sign up', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await page.goto('/');
  await page.getByLabel('Shop name').fill('Duplicate bill shop');
  await page.getByRole('button', { name: 'Create your shop' }).click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await page.goto('/inventory');
  await addItemForm(page);
  await page.getByPlaceholder('Item name').fill('Quick Oil');
  await page.getByPlaceholder('Big unit (e.g. case)').fill('tin');
  await page.getByRole('button', { name: 'Create item' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Created Quick Oil' }).first(),
  ).toBeVisible();

  await page.goto('/purchases?new=1');
  const post = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Post purchase', exact: true }) })
    .last();
  await expect(post.locator('input[name="date"]')).not.toHaveValue('');
  await page.getByText('Add a supplier', { exact: true }).click();
  const supplier = page
    .getByRole('button', { name: 'Create & select supplier' })
    .locator('xpath=..');
  await supplier.getByPlaceholder('New supplier name').fill('Sunil Jain');
  await supplier.getByRole('button', { name: 'Create & select supplier' }).click();
  await expect(post.locator('select[name="partyId"]')).toHaveValue(/.+/);
  await post.locator('input[name="billNo"]').fill('QB-1');

  const paper = async (text: string) => {
    const image = await page.evaluate((line) => {
      const c = document.createElement('canvas');
      c.width = 600;
      c.height = 800;
      const ctx = c.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 600, 800);
      ctx.fillStyle = '#111';
      ctx.font = '30px sans-serif';
      ctx.fillText(line, 40, 80);
      return c.toDataURL('image/png').split(',')[1];
    }, text);
    return { name: `${text}.png`, mimeType: 'image/png', buffer: Buffer.from(image!, 'base64') };
  };
  const attach = post.getByLabel('Choose bill image', { exact: true });
  await attach.setInputFiles(await paper('SYNTHETIC PAGE 1'));
  await expect(post.getByTestId('bill-photo-1')).toContainText('Upload confirmed');
  await post.getByLabel('Quick bill total ₹').fill('50');

  // The server saves it; the phone never hears back.
  await page.route('**/rpc/post_quick_purchase', async (route) => {
    await route.fetch();
    await route.abort();
  });
  await page.route('**/rpc/get_purchase_request*', (route) => route.abort());
  await post.getByRole('button', { name: 'Post purchase', exact: true }).click();
  await expect(page.getByText('No clear answer from the server')).toBeVisible();

  // One more photo, the items, and Cash (the saved quick bill is Credit).
  await attach.setInputFiles(await paper('SYNTHETIC PAGE 2'));
  await expect(post.getByTestId('bill-photo-2')).toContainText('Upload confirmed');
  await fillBillItem(post, 1, 'Quick Oil', '5', '10');
  await post.getByRole('button', { name: 'Cash', exact: true }).click();
  await post.getByRole('button', { name: /^Post and pay|^Post purchase/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Is this the same bill?' });
  await expect(sheet).toContainText('The saved bill is a quick bill');
  await expect(sheet).toContainText('the Cash payment you chose is NOT recorded');

  // The phone's Back closes the question and keeps the entry.
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(post.getByLabel('Item 1 quantity', { exact: true })).toHaveValue('5');
  await post.getByRole('button', { name: /^Post and pay|^Post purchase/ }).click();
  await sheet.getByRole('button', { name: 'Same bill: put 1 item into it' }).click();
  await expect(page.getByText('Nothing is saved yet.')).toBeVisible();
  // Page 1 is on the saved bill already; page 2 goes up again for the correction.
  await expect(page.getByTestId('bill-photo-1')).toContainText('Upload confirmed');
  await expect(page.getByTestId('bill-photo-2')).toHaveCount(0);
  await page.getByLabel('Open the bill after posting').check();
  await page.getByRole('button', { name: 'Save corrected bill', exact: true }).click();

  // The corrected bill opens with both photos.
  await expect(page).toHaveURL(/\/purchases\?bill=/);
  const detail = page.getByLabel('Purchase detail');
  await expect(detail).toContainText('Quick Oil');
  await expect(detail.locator('.bill-photo-inline')).toHaveCount(2);

  // The next bill starts empty: no quick total, no photo, today's date.
  await page.goBack();
  await expect(page.getByLabel('Quick bill total ₹')).toHaveValue('');
  await expect(page.getByTestId('bill-photo-1')).toHaveCount(0);

  await page.goto('/suppliers');
  await expect(page.getByTestId('owed-row').filter({ hasText: 'Sunil Jain' })).toContainText(
    '₹50.00',
  );
  await page.goto('/inventory');
  await expect(itemRow(page, 'Quick Oil')).toContainText(/\b5 tin/i);
});
