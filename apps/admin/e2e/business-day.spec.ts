import { test, expect, type Page } from '@playwright/test';
import { swReady } from './sw-ready';
import { setupPosShop, addToCart, toPayment } from './pos-shop-setup';
import { savedSaleDates, setLastSyncDate } from './last-sync-date';

// 23 Dec: an offline sale took the last sync's date (days old), and a Sales POS left open overnight kept yesterday's.
const OLD = '2026-01-02';
const DAY = /^\d{4}-\d\d-\d\d$/;

async function openPos(page: Page) {
  await page.goto('/pos');
  await expect(page.getByRole('heading', { name: 'Sales POS', exact: true })).toBeVisible();
}
async function sell(page: Page) {
  await addToCart(page, '1');
  await toPayment(page);
  await page.getByLabel('Amount ₹').first().fill('1200');
  await page.getByRole('button', { name: 'Finalize sale' }).click();
  await expect(page.getByRole('region', { name: 'Sale done' })).toBeVisible();
}

test('a sale is dated today: Sales POS left open overnight, and offline long after the last sync', async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await setupPosShop(page, 'business-day');
  await page.goto('/sync');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(page.getByTestId('sync-outbox-count')).toHaveText('0');

  // Opened on an earlier day: every date answer until the page is ready is that day's.
  let overnight = true;
  let today = '';
  await page.route('**/rpc/shop_business_date', async (route) => {
    if (overnight) return route.fulfill({ json: OLD });
    const response = await route.fetch();
    today = (await response.json()) as string;
    await route.fulfill({ response });
  });
  await openPos(page);
  await page.waitForLoadState('networkidle');
  overnight = false;
  await sell(page);
  expect(today).toMatch(DAY);
  await expect.poll(() => savedSaleDates(page)).toEqual([today]);

  await swReady(page);
  await setLastSyncDate(page, OLD);
  await context.setOffline(true);
  await openPos(page);
  await sell(page);
  const dates = await savedSaleDates(page);
  expect(dates).toHaveLength(2);
  expect(dates[1]).toMatch(DAY);
  expect(dates[1]).not.toBe(OLD);
});
