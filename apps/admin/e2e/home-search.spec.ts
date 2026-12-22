import { expect, test, type Page } from '@playwright/test';
import { setupPosShop } from './pos-shop-setup';

/** How many sale prices this device holds. */
const savedPrices = (page: Page) =>
  page.evaluate(async () => {
    const name = (await indexedDB.databases()).find((d) => d.name?.startsWith('dsb-pro-sync-'));
    if (!name?.name) return 0;
    return new Promise<number>((done, fail) => {
      const open = indexedDB.open(name.name!);
      open.onerror = () => fail(open.error);
      open.onsuccess = () => {
        const count = open.result.transaction('prices').objectStore('prices').count();
        count.onsuccess = () => {
          open.result.close();
          done(count.result);
        };
      };
    });
  });

test('Home search answers in place; an item opens over the results and Back returns to them, offline too', async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  await setupPosShop(page, 'home-search');
  await page.goto('/');
  const box = page.getByLabel('Search everything');
  // Words in any order; figures are the server's own: 40 in stock, ₹1,200 retail, ₹950 cost.
  await box.fill('1kg basmati');
  const results = page.getByRole('region', { name: 'Search results' });
  const hit = results.getByRole('link', { name: /Basmati rice 1kg/ });
  await expect(hit).toContainText('40 piece');
  await expect(page).toHaveURL(/\/\?q=1kg/);
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeHidden();

  await hit.click();
  const sheet = page.getByRole('dialog', { name: 'Basmati rice 1kg' });
  await expect(sheet.getByLabel('item peek')).toContainText('Stock 40 piece');
  await expect(sheet).toContainText('₹1,200.00');
  await expect(sheet.getByTestId('item-rate')).toHaveText('₹950.00');
  await page.goBack();
  await expect(sheet).toHaveCount(0);
  await expect(box).toHaveValue('1kg basmati');
  await expect(hit).toBeVisible();

  // No signal: the list saved on the phone still answers. Its price must have been downloaded first (stock and
  // prices arrive side by side, so the stock being there does not mean the price is).
  await expect.poll(() => savedPrices(page)).toBeGreaterThan(0);
  await context.setOffline(true);
  await box.fill('basmati');
  await expect(hit).toContainText('40 piece');
  await hit.click();
  await expect(sheet.getByLabel('item peek')).toContainText('Stock 40 piece');
  await expect(sheet).toContainText('₹1,200.00');
  await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  await context.setOffline(false);

  await page.getByLabel('Clear search').click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
});

// Owner's recording, 22 Dec: on a phone line Home rebuilt itself a moment after it opened, so the keyboard closed, and
// a word picked from the phone's suggestions did nothing.
test('the cursor stays in the search box while Home finishes loading, and a suggested word searches at once', async ({
  page,
}) => {
  test.setTimeout(90000);
  await setupPosShop(page, 'home-steady');
  await page.route(/\/(rest|auth)\/v1\//, async (r) => {
    await new Promise((done) => setTimeout(done, 700));
    await r.continue().catch(() => undefined);
  });
  await page.goto('/settings');
  await page.getByRole('link', { name: 'Home', exact: true }).last().click();
  const box = page.getByLabel('Search everything');
  await box.click();
  await box.evaluate((el) => ((window as unknown as { first: Element }).first = el));
  await page.waitForTimeout(3500); // session confirmed, tiles and notices loaded
  await expect(box).toBeFocused();
  expect(await box.evaluate((el) => (window as unknown as { first: Element }).first === el)).toBe(
    true,
  );
  // One change of the whole value, without keys or Enter.
  await box.evaluate((el: HTMLInputElement) => {
    el.value = 'Basmati';
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(
    page.getByRole('region', { name: 'Search results' }).getByRole('link', { name: /Basmati/ }),
  ).toBeVisible();
});
