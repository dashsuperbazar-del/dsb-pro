import { test, expect } from '@playwright/test';
import { addItemForm, fillBillItem } from './design-helpers';

// Quick bill (mig 0094, owner 6 Dec): the total goes to the supplier's ledger now with its photo; the bill shows as
// "⚡ Items pending"; adding items later is a bill edit; the itemized total becomes the bill total (0095).
test('quick bill posts its total to the ledger, then items are added keeping the total', async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/signup');
  await page.getByLabel('Email').fill(`quickbill-${Date.now()}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill('TestOnly-2026!pw');
  await page.getByLabel('Confirm password').fill('TestOnly-2026!pw');
  await page.getByRole('button', { name: 'Sign up', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await page.goto('/');
  await page.getByLabel('Shop name').fill('Quick bill shop');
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

  const image = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 600;
    c.height = 800;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 600, 800);
    ctx.fillStyle = '#111';
    ctx.font = '30px sans-serif';
    ctx.fillText('SYNTHETIC PAPER BILL', 40, 80);
    return c.toDataURL('image/png').split(',')[1];
  });
  await post.getByLabel('Choose bill image', { exact: true }).setInputFiles({
    name: 'paper.png',
    mimeType: 'image/png',
    buffer: Buffer.from(image, 'base64'),
  });
  // The buttons on the floating photo leave after 3 seconds, so the paper can be read; a tap on it brings them back.
  await page.getByRole('button', { name: 'Show bill photo' }).click();
  const float = page.getByRole('dialog', { name: 'Bill photo' });
  const buttons = float.locator('.bill-float-nav');
  const zoomIn = float.getByRole('button', { name: 'Zoom in' });
  await expect(buttons).toHaveCSS('opacity', '1');
  await zoomIn.click();
  const spot = (await zoomIn.boundingBox())!;
  await expect(buttons).toHaveCSS('opacity', '0', { timeout: 6000 });
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/float-hidden.png` });
  const wide = () => float.locator('img').evaluate((el) => el.getBoundingClientRect().width);
  const before = await wide();
  // Where + was: the first tap only shows the buttons, the second one zooms.
  await page.mouse.click(spot.x + spot.width / 2, spot.y + spot.height / 2);
  await expect(buttons).toHaveCSS('opacity', '1');
  expect(await wide()).toBe(before);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/float-shown.png` });
  await zoomIn.click();
  expect(await wide()).toBeGreaterThan(before);
  // With a keyboard they stay: Enter must never work a button that cannot be seen.
  await page.keyboard.press('Tab');
  await expect(float.getByRole('button', { name: 'Turn bill photo' })).toBeFocused();
  await expect(buttons).toHaveClass(/quiet/, { timeout: 6000 });
  await page.waitForTimeout(400);
  await expect(buttons).toHaveCSS('opacity', '1');
  await float.getByRole('button', { name: 'Hide bill photo' }).click();
  await expect(post.getByLabel('Bill attachment')).toContainText('Upload confirmed');
  await post.getByLabel('Quick bill total ₹').fill('480');
  await post.getByRole('button', { name: 'Post purchase', exact: true }).click();
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: "Quick bill posted: ₹480.00 to Sunil Jain's ledger" })
      .first(),
  ).toBeVisible();

  // Listed under ⚡ Items pending, with its photo.
  await page.goto('/purchases');
  await page.getByRole('tab', { name: '⚡ Items pending' }).click();
  const row = page.getByRole('button', { name: /Sunil Jain.*QB-1/ });
  await expect(row).toContainText('Items pending');
  await row.click();
  const detail = page.getByLabel('Purchase detail');
  await expect(detail.locator('.bill-photo-inline').first()).toBeVisible();

  // Add items at a corrected total (0095): the paper-total prompt warns, accepting saves the new total.
  await detail.getByTestId('edit-bill').click();
  const edit = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Edit bill', exact: true }) })
    .last();
  await expect(edit.getByLabel('Extra charge 1 name', { exact: true })).toHaveCount(0);
  const prompts: string[] = [];
  page.on('dialog', (d) => {
    prompts.push(d.message());
    void d.accept();
  });
  await fillBillItem(edit, 1, 'Quick Oil', '5', '95');
  await edit.getByRole('button', { name: 'Save corrected bill', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Bill corrected (1 item)' }).first(),
  ).toBeVisible();
  expect(prompts.some((m) => /paper bill total/.test(m))).toBe(true);

  // Owner, 26 Dec: a bill that may already be saved opens beside this one. The saved one is a quick bill, so the items
  // go into it: one bill in the supplier's account, not two.
  const chooseSupplier = async () => {
    await page.goto('/purchases?new=1');
    await expect(post.locator('input[name="date"]')).not.toHaveValue('');
    await post.locator('select[name="partyId"]').selectOption({ label: 'Sunil Jain' });
  };
  const press = () => post.getByRole('button', { name: 'Post purchase', exact: true }).click();
  const same = page.getByRole('dialog', { name: 'Is this the same bill?' });
  await chooseSupplier();
  await post.getByLabel('Quick bill total ₹').fill('960');
  await press();
  await expect(
    page.getByRole('status').filter({ hasText: 'Quick bill posted: ₹960.00' }).first(),
  ).toBeVisible();
  await chooseSupplier();
  await post.getByLabel('Choose bill image', { exact: true }).setInputFiles({
    name: 'paper.png',
    mimeType: 'image/png',
    buffer: Buffer.from(image, 'base64'),
  });
  await expect(post.getByLabel('Bill attachment')).toContainText('Upload confirmed');
  await fillBillItem(post, 1, 'Quick Oil', '10', '96');
  await press();
  await expect(same).toContainText('only its total was entered');
  await expect(same.locator('.dup-photos img').first()).toBeVisible();
  await same.getByRole('button', { name: 'Same bill: put 1 item into it' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Nothing is saved yet' })).toBeVisible();
  await edit.getByRole('button', { name: 'Save corrected bill', exact: true }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Bill corrected (1 item)' }).first(),
  ).toBeVisible();

  // The same total typed as a quick bill once more: asked about, compared and removed. Nothing is posted.
  await chooseSupplier();
  await post.getByLabel('Quick bill total ₹').fill('960');
  await press();
  await expect(same).toContainText('Quick Oil');
  await same.getByRole('button', { name: 'Same bill: remove this entry' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'nothing was posted' }).first(),
  ).toBeVisible();
  await page.goto('/purchases');
  const saved = page.getByRole('button', { name: /Sunil Jain.*₹960\.00/ });
  await expect(saved).toHaveCount(1);
  await saved.click();
  await expect(detail).toContainText('Quick Oil');
  await expect(detail.locator('.bill-photo-inline').first()).toBeVisible();

  // An older app still open (owner, 28 Dec): its update notice stands above an open sheet, and covers no part of it.
  await page.route('**/version.json', (route) =>
    route.fulfill({ json: { commit: 'b'.repeat(40) } }),
  );
  await page.goto('/purchases?new=1');
  const update = page.getByRole('button', { name: 'Update now' });
  await expect(update).toBeVisible({ timeout: 20_000 });
  // Also on a narrow phone, with the keyboard open, and on its side.
  for (const [width, height] of [
    [390, 844],
    [360, 640],
    [320, 568],
    [360, 380],
    [740, 360],
  ] as const) {
    await page.setViewportSize({ width, height });
    const notice = (await page.locator('.app-update').boundingBox())!;
    const sheet = (await page.locator('main.bill-sheet').boundingBox())!;
    expect(notice.y).toBe(0);
    expect(notice.y + notice.height, `${width}×${height}`).toBeLessThanOrEqual(sheet.y);
    await page.getByRole('link', { name: 'Close' }).click({ trial: true });
    if (process.env.SHOTS)
      await page.screenshot({ path: `${process.env.SHOTS}/update-${width}x${height}.png` });
  }
  await Promise.all([page.waitForEvent('load'), update.click()]);
});
