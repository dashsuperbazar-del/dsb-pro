import { dayText } from '../src/lib/dayText';
import { test, expect, type Page } from '@playwright/test';
import { swReady } from './sw-ready';
import { setupPosShop, addToCart, toPayment } from './pos-shop-setup';
import { addCustomerForm } from './design-helpers';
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
  let nextDay = '';
  await page.clock.install();
  await page.route('**/rpc/shop_business_date', async (route) => {
    if (overnight) return route.fulfill({ json: OLD });
    if (nextDay) return route.fulfill({ json: nextDay });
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

  // Opened offline with a date ahead of the shop's (a phone clock, or an odd last sync): back online the server decides.
  await setLastSyncDate(page, '2099-01-01');
  await openPos(page);
  await page.waitForLoadState('networkidle');
  await context.setOffline(false);
  await sell(page);
  await expect.poll(async () => (await savedSaleDates(page))[2]).toBe(today);

  // The shop's day turns while this phone, set behind, still shows the day before.
  nextDay = '2099-06-01';
  await page.clock.fastForward('02:00');
  await sell(page);
  await expect.poll(async () => (await savedSaleDates(page))[3]).toBe(nextDay);
});

test('a customer payment with a lost answer is retried with its first date and recorded once', async ({
  page,
}) => {
  test.setTimeout(120000);
  await setupPosShop(page, 'pay-retry');
  await page.goto('/customers');
  await addCustomerForm(page);
  await page.getByLabel('Name').fill('Night Customer');
  await page.getByRole('button', { name: 'Create customer' }).click();
  await expect(page.getByText(/Customer owes\s*₹0\.00/)).toBeVisible();

  let overnight = true;
  await page.route('**/rpc/shop_business_date', (route) =>
    overnight ? route.fulfill({ json: OLD }) : route.continue(),
  );
  const sent: { p_business_date: string; p_client_id: string }[] = [];
  await page.route('**/rpc/record_customer_payment', async (route) => {
    sent.push(route.request().postDataJSON());
    const response = await route.fetch();
    expect(response.ok()).toBe(true);
    if (sent.length === 1) await route.abort('failed');
    else await route.fulfill({ response });
  });
  await page.clock.install();
  await openPos(page);
  await page.waitForLoadState('networkidle');
  const toggle = page.locator('.home-row-toggle').filter({ hasText: 'Customer payment / advance' });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  const form = page
    .locator('form')
    .filter({ has: page.getByLabel('Mode') })
    .last();
  await form.getByLabel('Customer').selectOption({ label: 'Night Customer' });
  await form.getByLabel('Amount ₹').fill('100');
  const record = form.getByRole('button');
  await record.click();
  await expect(record).toBeEnabled();
  await expect.poll(() => sent.length).toBe(1);

  overnight = false; // the next morning
  await page.clock.fastForward('02:00');
  await record.click();
  await expect(page.getByText('Customer payment recorded.').first()).toBeVisible();
  expect(sent.map((x) => x.p_business_date)).toEqual([OLD, OLD]);
  expect(sent[1]!.p_client_id).toBe(sent[0]!.p_client_id);
});

test('Expenses and New Bill left open overnight move to the new day; typed, unconfirmed and begun ones do not', async ({
  page,
}) => {
  test.setTimeout(120000);
  await setupPosShop(page, 'overnight');
  let overnight = true;
  let today = '';
  await page.route('**/rpc/shop_business_date', async (route) => {
    if (overnight) return route.fulfill({ json: OLD });
    const response = await route.fetch();
    today = (await response.json()) as string;
    await route.fulfill({ response });
  });
  const date = page.locator('input[name="date"]');
  async function openOvernight(url: string) {
    overnight = true;
    await page.goto(url);
    await expect(date).toHaveValue(OLD);
    await page.waitForLoadState('networkidle');
  }
  async function wake() {
    overnight = false;
    const asked = page.waitForResponse('**/rpc/shop_business_date');
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await asked;
  }

  await openOvernight('/expenses');
  await wake();
  await expect(date).not.toHaveValue(OLD);
  await expect(date).toHaveValue(today);
  await expect(page.getByLabel('Spent today')).toContainText(dayText(today));

  // The answer is lost in the evening: the retry next morning shows and sends the first date.
  await openOvernight('/expenses');
  const sent: { p_business_date: string; p_client_id: string }[] = [];
  await page.route('**/rpc/post_expense*', async (route) => {
    sent.push(route.request().postDataJSON());
    if (sent.length === 1) await route.abort('failed');
    else await route.continue();
  });
  await page.locator('input[name="category"]').fill('Tea');
  await page.locator('input[name="amount"]').fill('20');
  await page.getByRole('button', { name: 'Post expense' }).click();
  const retry = page.getByRole('button', { name: 'Retry same expense' });
  await expect(retry).toBeEnabled();
  await wake();
  await expect(page.getByLabel('Spent today')).toContainText(dayText(today));
  await expect(date).toHaveValue(OLD);
  await retry.click();
  await expect(page.getByText('Expense posted.')).toBeVisible();
  expect(sent.map((x) => x.p_business_date)).toEqual([OLD, OLD]);
  expect(sent[1]!.p_client_id).toBe(sent[0]!.p_client_id);

  await openOvernight('/purchases?new=1');
  await wake();
  await expect(date).toHaveValue(today);

  // A bill begun in the evening keeps its date; once it is posted, the blank form is on the new day.
  await openOvernight('/purchases?new=1');
  await page.locator('select[name="partyId"]').selectOption({ label: 'Sharma Traders' });
  await page.locator('input[name="billNo"]').fill('N-1');
  await wake();
  await page.waitForTimeout(300);
  await expect(date).toHaveValue(OLD);
  await page.getByLabel('Quick bill total ₹').fill('480');
  await page.getByRole('button', { name: 'Post purchase', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Quick bill posted' })).toBeVisible();
  await expect(date).toHaveValue(today);

  // A date typed on the next bill stays.
  overnight = true;
  await page.reload();
  await expect(date).toHaveValue(OLD);
  await page.waitForLoadState('networkidle');
  await date.fill('2025-12-30');
  await wake();
  await page.waitForTimeout(300);
  await expect(date).toHaveValue('2025-12-30');
});
