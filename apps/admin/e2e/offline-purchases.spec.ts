import { test, expect, type Page, type Route } from '@playwright/test';
import { swReady } from './sw-ready';
import { setLastSyncDate } from './last-sync-date';
import { addItemForm, fillBillItem, stockTask, openAllScreens, openItem } from './design-helpers';

// Offline purchases (docs/OFFLINE_PURCHASES_PLAN.md): bills saved without a connection survive a restart,
// post exactly once when the connection returns (credit and cash), upload their photo once, and a bill the
// server refuses stays visible as refused with its form kept for correction.

const PASSWORD = 'TestOnly-2026!pw';

async function createOwnerShop(page: Page) {
  await page.goto('/signup');
  await page
    .getByLabel('Email')
    .fill(`offline-purchase-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await page.goto('/');
  await page.getByLabel('Shop name').fill('Offline Purchase Shop');
  await page.getByRole('button', { name: 'Create your shop' }).click();
  await expect(page.getByText(/Overview/)).toBeVisible();
}

async function waitForServiceWorker(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller)
      await new Promise<void>((resolve, reject) => {
        const t = window.setTimeout(() => reject(new Error('service worker did not claim')), 5000);
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => {
            window.clearTimeout(t);
            resolve();
          },
          { once: true },
        );
      });
  });
}

const purchaseSection = (page: Page) =>
  page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Post purchase', exact: true }) })
    .last();
const pending = (page: Page) => page.getByLabel('Purchases saved on this device');
const saveButton = (page: Page) =>
  purchaseSection(page).getByRole('button', {
    name: 'Save on this device (syncs later)',
    exact: true,
  });

async function saveOfflineBill(
  page: Page,
  billNo: string,
  qty: string,
  rate: string,
  pay: 'Credit' | 'Cash',
) {
  const purchase = purchaseSection(page);
  await purchase.locator('select[name="partyId"]').selectOption({ label: 'Offline Supplier' });
  await purchase.locator('input[name="billNo"]').fill(billNo);
  await fillBillItem(purchase, 1, 'Offline Rice', qty, rate);
  if (pay === 'Cash')
    await purchase
      .getByRole('group', { name: 'Payment type' })
      .getByRole('button', { name: 'Cash', exact: true })
      .click();
  await saveButton(page).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Saved on this device — will sync' }).first(),
  ).toBeVisible();
}

/** Names of the items saved on this device. */
const deviceItems = (page: Page) =>
  page.evaluate(async () => {
    const names: string[] = [];
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open(name!);
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      if (db.objectStoreNames.contains('items'))
        names.push(
          ...(await new Promise<string[]>((resolve, reject) => {
            const all = db.transaction('items').objectStore('items').getAll();
            all.onsuccess = () => resolve(all.result.map((x: { name: string }) => x.name));
            all.onerror = () => reject(all.error);
          })),
        );
      db.close();
    }
    return names;
  });

/** A supplier, an item, and everything a bill needs saved on this device. */
async function savedShopCopy(page: Page) {
  await page.goto('/inventory');
  await stockTask(page, 'Suppliers');
  await page.getByPlaceholder('Supplier name').fill('Offline Supplier');
  await page.getByRole('button', { name: 'Create supplier' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Created supplier Offline Supplier' }).first(),
  ).toBeVisible();
  await addItemForm(page);
  await page.getByPlaceholder('Item name').fill('Offline Rice');
  await page.getByPlaceholder('Big unit (e.g. case)').fill('piece');
  await page.getByRole('button', { name: 'Create item' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Created Offline Rice' }).first(),
  ).toBeVisible();

  // One online visit to Purchases saves the supplier list and the catalog on this device.
  await page.goto('/purchases?new=1');
  await waitForServiceWorker(page);
  await expect(purchaseSection(page).locator('input[name="date"]')).not.toHaveValue('');
  // A pull leaves out rows newer than a second (PULL_CUTOFF_MS), and an empty outbox says nothing about it: wait
  // until the new item itself is in the device copy, or a form opened after the cut has no item to pick.
  await page.goto('/sync');
  await expect(async () => {
    await page.getByRole('button', { name: 'Sync now' }).click({ timeout: 2000 });
    await expect.poll(() => deviceItems(page), { timeout: 2000 }).toContain('Offline Rice');
  }).toPass({ timeout: 20000 });
  await expect(page.getByTestId('sync-outbox-count')).toHaveText('0');
  await page.goto('/purchases?new=1');
  // Explicit ready signal (catalog, suppliers and the bill form loaded), not just a filled date.
  await expect(purchaseSection(page)).toHaveAttribute('data-purchase-ready', 'true');
}

test('offline purchases: saved without a connection, kept over a restart, posted once each on reconnect', async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await createOwnerShop(page);
  await savedShopCopy(page);

  // Stored photo objects (path of each upload the server accepted). An attempt cut off by the network and
  // retried to the same path is still one object; two paths would be a second copy.
  let attempts = 0;
  const stored = new Set<string>();
  await page.route('**/storage/v1/object/bill-documents/**', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    attempts++;
    const response = await route.fetch().catch(() => null);
    if (!response) return route.abort().catch(() => undefined); // cut off: the app retries it
    if (response.ok()) stored.add(new URL(route.request().url()).pathname);
    return route.fulfill({ response }).catch(() => undefined);
  });
  // A refusal from the server for one bill (deterministic stand-in for e.g. a supplier archived elsewhere).
  await page.route('**/rest/v1/rpc/post_purchase_v2', (route) => {
    if ((route.request().postData() ?? '').includes('OFF-R1'))
      return route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'P0001', message: 'party not in tenant' }),
      });
    return route.continue();
  });

  await swReady(page);

  await context.setOffline(true);
  await expect(purchaseSection(page).getByTestId('offline-post')).toContainText('syncs when you');
  // A new item cannot be created offline.
  const image = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 400;
    c.height = 600;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 400, 600);
    ctx.fillStyle = '#111';
    ctx.font = '24px sans-serif';
    ctx.fillText('OFFLINE PAPER BILL', 30, 60);
    return c.toDataURL('image/png').split(',')[1];
  });
  // Credit bill with a photo kept on the device.
  {
    const purchase = purchaseSection(page);
    await purchase.locator('.bill-details-toggle').click();
    await expect(purchase.locator('select[name="partyId"]')).toBeEnabled();
    // The picker is refused (silently) while the form is still settling; pick again only if no photo
    // was added, so the bill never carries two copies.
    await expect(async () => {
      if (!(await purchase.getByTestId('bill-photo-1').count()))
        await purchase.getByLabel('Choose bill image', { exact: true }).setInputFiles({
          name: 'offline-bill.png',
          mimeType: 'image/png',
          buffer: Buffer.from(image, 'base64'),
        });
      await expect(purchase.getByTestId('bill-photo-1')).toHaveCount(1, { timeout: 1500 });
    }).toPass({ timeout: 15000 });
    await expect(purchase.getByTestId('bill-photo-2')).toHaveCount(0);
    await expect(purchase.getByLabel('Bill attachment')).toContainText(
      'Kept on this device; uploads when the bill syncs',
    );
  }
  await saveOfflineBill(page, 'OFF-C1', '3', '5', 'Credit');
  await saveOfflineBill(page, 'OFF-K1', '2', '10', 'Cash');
  await saveOfflineBill(page, 'OFF-R1', '1', '7', 'Credit');
  expect(attempts).toBe(0);
  await expect(pending(page).getByTestId('offline-purchase')).toHaveCount(3);

  // Restart while offline: the bills are still on the device, nothing was sent.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(pending(page).getByTestId('offline-purchase')).toHaveCount(3);
  await expect(pending(page)).toContainText('3 not synced yet');
  await expect(
    pending(page).locator('[data-status="QUEUED"]').filter({ hasText: 'OFF-C1' }),
  ).toContainText('+3 piece Offline Rice');

  // Back online: the queue drains in order. Exactly one bill each; the refused one stays visible.
  await context.setOffline(false);
  await page.goto('/sync');
  await page.getByRole('button', { name: 'Retry queued work now' }).click();
  await expect(page.getByTestId('sync-outbox-count')).toHaveText('0', { timeout: 20000 });
  // Sync again: a second cycle sends nothing more.
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(page.getByTestId('sync-outbox-count')).toHaveText('0');
  expect(stored.size).toBe(1);

  await page.goto('/purchases?new=1');
  await expect(pending(page).locator('[data-status="SYNCED"]')).toHaveCount(2);
  const refused = pending(page).locator('[data-status="REJECTED"]');
  await expect(refused).toHaveCount(1);
  await expect(refused).toContainText('OFF-R1');
  await expect(refused).toContainText('party not in tenant');
  await refused.getByRole('button', { name: 'Correct this bill', exact: true }).click();
  await expect(pending(page)).toContainText('The refused bill is now a draft');
  await page.getByRole('link', { name: 'Bill list', exact: true }).click();
  await page.getByRole('link', { name: /^Draft bills \(\d+\)$/ }).click();
  await expect(page.locator('.context-actions').filter({ hasText: 'OFF-R1' })).toHaveCount(1);

  await page.getByRole('link', { name: 'Bill list', exact: true }).click();
  await expect(page.getByRole('button', { name: /Offline Supplier.*OFF-C1/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /Offline Supplier.*OFF-K1/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /OFF-R1/ })).toHaveCount(0);

  // Stock: 3 + 2 (the refused bill added nothing).
  await page.goto('/inventory');
  await stockTask(page, 'Items');
  await openItem(page, 'Offline Rice');
  await expect(page.getByLabel('item peek')).toContainText('Stock 5 piece');

  // Supplier balance: the credit bill is open (₹15); the cash bill was paid with it.
  await page.goto('/');
  await openAllScreens(page);
  await page.getByRole('link', { name: 'Suppliers & payments' }).click();
  await page.getByLabel('Supplier', { exact: true }).selectOption({ label: 'Offline Supplier' });
  const openBills = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Open bills', includeHidden: true }) });
  const credit = openBills.locator('tbody tr').filter({ hasText: 'OFF-C1' });
  const cash = openBills.locator('tbody tr').filter({ hasText: 'OFF-K1' });
  await expect(credit).toHaveCount(1);
  await expect(cash).toHaveCount(1);
  // Credit: nothing paid, ₹15 outstanding. Cash: ₹20 paid with the bill (one payment), nothing outstanding.
  await expect(credit.locator('td').nth(4)).toHaveText('₹0.00');
  await expect(credit.locator('td').nth(5)).toHaveText('₹15.00');
  await expect(cash.locator('td').nth(4)).toHaveText('₹20.00');
  await expect(cash.locator('td').nth(5)).toHaveText('₹0.00');
});

test('offline purchases: a connection lost while Purchases is loading falls back to the saved supplier list', async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  await createOwnerShop(page);
  await page.goto('/inventory');
  await stockTask(page, 'Suppliers');
  await page.getByPlaceholder('Supplier name').fill('Offline Supplier');
  await page.getByRole('button', { name: 'Create supplier' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Created supplier Offline Supplier' }).first(),
  ).toBeVisible();
  // One online visit saves the supplier list and the catalog on this device.
  await page.goto('/purchases?new=1');
  await waitForServiceWorker(page);
  await expect(purchaseSection(page)).toHaveAttribute('data-purchase-ready', 'true');
  await expect(purchaseSection(page)).toHaveAttribute('data-suppliers-saved', 'true');
  await page.goto('/sync');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(page.getByTestId('sync-outbox-count')).toHaveText('0');

  // A slow connection: the supplier read is still on its way when the device goes offline.
  await page.route('**/rest/v1/parties?*', async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue().catch(() => undefined);
  });
  await page.goto('/purchases?new=1');
  const purchase = purchaseSection(page);
  await expect(purchase.getByTestId('supplier-source')).toHaveText('Loading suppliers and items…');
  await swReady(page);
  await context.setOffline(true);
  await expect(purchase).toHaveAttribute('data-purchase-ready', 'true');
  // The note says how old the saved list is (saved a moment ago on the visit above) and what sync refuses.
  await expect(purchase.getByTestId('supplier-source')).toHaveText(
    /^Offline: using the supplier list saved on this device \(1 supplier, saved (just now|1 minute ago)\)\. A supplier archived since then is refused when the bill syncs\.$/,
  );
  // The interrupted online load is not reported as an error: the device copy replaced it.
  await expect(page.getByRole('alert').filter({ hasText: /fetch|TypeError/i })).toHaveCount(0);
  await purchase.locator('.bill-details-toggle').click();
  await expect(purchase.locator('select[name="partyId"]')).toBeEnabled();
  await purchase.locator('select[name="partyId"]').selectOption({ label: 'Offline Supplier' });

  // Back online: the supplier list is re-read from the server and the offline label goes.
  await page.unroute('**/rest/v1/parties?*');
  const reread = page.waitForResponse((r) => r.url().includes('/rest/v1/parties?') && r.ok());
  await context.setOffline(false);
  await reread;
  await expect(purchase.getByTestId('supplier-source')).toHaveCount(0);
  await expect(purchase.locator('select[name="partyId"]')).toHaveValue(/.+/);
});

/** The page's own load gets its date; the bill form's question, asked once the list is here, is never answered. */
async function holdFormDate(page: Page) {
  let held = 0;
  await page.route('**/rpc/shop_business_date', async (route) => {
    const listHere = await page
      .evaluate(
        () =>
          !!document.querySelector('[data-purchase-ready]') &&
          !document
            .querySelector('[data-testid="supplier-source"]')
            ?.textContent?.startsWith('Loading'),
      )
      .catch(() => false); // the page before this one, still closing
    if (listHere) held++;
    else await route.continue().catch(() => undefined);
  });
  return () => held;
}

// 23 Dec: the list was here, the signal died while New Bill asked for today's date, and the form stayed locked.
test('offline purchases: a signal lost while New Bill asks for today’s date never leaves the form locked', async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  await createOwnerShop(page);
  await page.goto('/purchases?new=1');
  const name = purchaseSection(page).getByLabel('Item 1 name', { exact: true });
  await expect(name).toBeEnabled();
  await waitForServiceWorker(page);
  await swReady(page);
  const held = await holdFormDate(page);
  await page.goto('/purchases?new=1');
  await expect.poll(held).toBeGreaterThan(0);
  await expect(name).toBeDisabled();
  const today = await purchaseSection(page).locator('input[name="date"]').inputValue();
  expect(today).toMatch(/^\d{4}-\d\d-\d\d$/);
  // The last sync was long ago: its date must not end up on today's bill.
  await setLastSyncDate(page, '2026-01-02');
  await context.setOffline(true);
  await expect(name).toBeEnabled();
  await expect(purchaseSection(page).locator('input[name="date"]')).toHaveValue(today);
  await expect(saveButton(page)).toBeVisible();
  // Opened without a signal on a later day: not the old date either.
  await page.reload();
  await expect(name).toBeEnabled();
  await expect(purchaseSection(page).locator('input[name="date"]')).toHaveValue(/^20/);
  await expect(purchaseSection(page).locator('input[name="date"]')).not.toHaveValue('2026-01-02');
});

test('offline purchases: with a signal but no answer, New Bill opens after a few seconds', async ({
  page,
}) => {
  test.setTimeout(90000);
  await createOwnerShop(page);
  const held = await holdFormDate(page);
  await page.goto('/purchases?new=1');
  await expect.poll(held).toBeGreaterThan(0);
  await expect(purchaseSection(page).getByLabel('Item 1 name', { exact: true })).toBeEnabled({
    timeout: 8000,
  });
  await expect(purchaseSection(page).locator('input[name="date"]')).toHaveValue(/^20/);
});

/** Not used for over an hour: the sign-in must be renewed by the server before it is good again. */
const oldSignIn = (page: Page) =>
  page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => /^sb-.*-auth-token$/.test(k))!;
    const kept = JSON.parse(localStorage.getItem(key)!);
    localStorage.setItem(key, JSON.stringify({ ...kept, expires_at: 1_700_000_000 }));
  });

// Signal bars but no data: New Bill was a blank page, then "Loading suppliers and items…", for as long as it lasted.
for (const old of [false, true])
  test(`offline purchases: with a signal but no answer at all, New Bill opens from the saved copy and saves here${old ? ' (sign-in over an hour old)' : ''}`, async ({
    page,
  }) => {
    test.setTimeout(120000);
    await createOwnerShop(page);
    await savedShopCopy(page);
    const section = purchaseSection(page);
    const name = section.getByLabel('Item 1 name', { exact: true });
    await swReady(page);
    let dead = true;
    let posts = 0;
    const waiting: Route[] = [];
    await page.route(/\/(rest|auth)\/v1\//, async (route) => {
      if (dead) return void waiting.push(route);
      const url = route.request().url();
      if (url.includes('/rpc/post_purchase')) posts++;
      if (url.includes('/rpc/shop_business_date')) return route.fulfill({ json: '2026-06-01' });
      await route.continue().catch(() => undefined);
    });
    if (old) await oldSignIn(page);
    await page.goto('/purchases?new=1');
    await expect(name).toBeEnabled({ timeout: 15000 });
    expect(await page.evaluate(() => navigator.onLine)).toBe(true);
    await expect(section.getByTestId('supplier-source')).toContainText('saved on this device');
    const date = section.locator('input[name="date"]');
    await expect(date).toHaveValue(/^20/);
    await expect(date).not.toHaveValue('2026-06-01');
    await saveOfflineBill(page, 'WEAK-1', '2', '50', 'Cash');

    if (!old) {
      // A new item created now is saved here too, and must survive the item list being read again.
      await name.fill('Weak Sugar');
      await section.getByRole('button', { name: '+ Create “Weak Sugar”' }).click();
      const form = section.getByRole('group', { name: 'New item for item 1' });
      await form.getByLabel('Item 1 big unit').fill('Kg');
      await form.getByRole('button', { name: 'Save item' }).click();
      await expect(form).toHaveCount(0);
    }

    // The server answers again: the form goes back to normal, the blank form takes the shop's own date, and the bill
    // is posted once, all by itself.
    dead = false; // and the phone gives up on the requests that got no answer
    for (const route of waiting) await route.abort('timedout').catch(() => undefined);
    await expect(section.getByTestId('supplier-source')).toHaveCount(0, { timeout: 20000 });
    await expect(saveButton(page)).toHaveCount(0);
    // A begun bill keeps its date.
    if (old) await expect(date).toHaveValue('2026-06-01');
    await expect.poll(() => posts, { timeout: 45000 }).toBe(1);
    if (!old) {
      await section.locator('select[name="partyId"]').selectOption({ label: 'Offline Supplier' });
      await section.locator('input[name="billNo"]').fill('WEAK-2');
      await section.getByLabel('Item 1 quantity', { exact: true }).fill('3');
      await section.getByLabel('Item 1 rate ₹', { exact: true }).fill('40');
      await page.waitForTimeout(3000); // longer than the re-read takes
      await section.getByRole('button', { name: /^Post purchase|^Post bill/ }).click();
      await expect.poll(() => posts, { timeout: 20000 }).toBe(2);
      await expect(page.getByText(/item or units changed/)).toHaveCount(0);
    }
    await page.goto('/sync');
    await page.getByRole('button', { name: 'Sync now' }).click();
    await expect(page.getByTestId('sync-outbox-count')).toHaveText('0');
    expect(posts).toBe(old ? 1 : 2);
    await page.goto('/purchases');
    for (const no of old ? ['WEAK-1'] : ['WEAK-1', 'WEAK-2'])
      await expect(
        page.getByRole('button', { name: new RegExp(`Offline Supplier.*${no}`) }),
      ).toHaveCount(1);
  });

test('offline purchases: Wi-Fi without internet (every request fails at once) opens New Bill the same way', async ({
  page,
}) => {
  test.setTimeout(90000);
  await createOwnerShop(page);
  await savedShopCopy(page);
  await page.route(/\/(rest|auth)\/v1\//, (route) => route.abort('failed'));
  await oldSignIn(page);
  await page.goto('/purchases?new=1');
  const section = purchaseSection(page);
  await expect(section.getByLabel('Item 1 name', { exact: true })).toBeEnabled({ timeout: 12000 });
  expect(await page.evaluate(() => navigator.onLine)).toBe(true);
  await expect(section.getByTestId('supplier-source')).toContainText('saved on this device');
  await expect(saveButton(page)).toBeVisible();
});

// The phone was not used for over an hour, then opened with no internet: "Offline cache did not start in time."
test('offline purchases: opened offline with a sign-in over an hour old, a bill is saved and posted once later', async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  await createOwnerShop(page);
  await savedShopCopy(page);
  // Leaving a page mid-send makes the app send the same bill again under the same id; the server keeps one.
  const ids: string[] = [];
  let answered = 0;
  page.on('request', (q) => {
    if (q.url().includes('/rpc/post_purchase'))
      ids.push(/"p_client_id":"([^"]+)"/.exec(q.postData() ?? '')?.[1] ?? 'no id');
  });
  page.on('response', (a) => void (a.url().includes('/rpc/post_purchase') && a.ok() && answered++));
  await oldSignIn(page);
  await context.setOffline(true);
  await page.goto('/purchases?new=1');
  const section = purchaseSection(page);
  await expect(section.getByLabel('Item 1 name', { exact: true })).toBeEnabled({ timeout: 12000 });
  await saveOfflineBill(page, 'OLD-1', '2', '50', 'Cash');
  // Longer than the sign-in library keeps trying: the app must not turn into a sign-in page.
  await page.waitForTimeout(32000);
  await page.goto('/');
  await expect(page.getByText(/Overview/)).toBeVisible();
  expect(ids).toEqual([]);
  await context.setOffline(false);
  await expect.poll(() => answered, { timeout: 45000 }).toBeGreaterThan(0);
  await page.goto('/sync');
  await page.getByRole('button', { name: 'Sync now' }).click();
  await expect(page.getByTestId('sync-outbox-count')).toHaveText('0');
  expect(new Set(ids).size).toBe(1);
  expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/);
  await page.goto('/purchases');
  await expect(page.getByRole('button', { name: /Offline Supplier.*OLD-1/ })).toHaveCount(1);
});
