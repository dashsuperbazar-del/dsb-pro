import {
  stockTask,
  addItemForm,
  reviewPayment,
  fillBillItem,
  openAllScreens,
  acceptNoSupplier,
} from './design-helpers';
import { swReady } from './sw-ready';
import { test, expect } from '@playwright/test';
import { addByTap } from './pos-shop-setup';

const PASSWORD = 'TestOnly-2026!pw';
function uniqueEmail() {
  return `pos-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}

async function createOwnerShop(page: import('@playwright/test').Page) {
  await page.goto('/signup');
  await page.getByLabel('Email').fill(uniqueEmail());
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await page.goto('/');
  await page.getByLabel('Shop name').fill('POS Smoke Shop');
  await page.getByRole('button', { name: 'Create your shop' }).click();
  await expect(page.getByText(/Overview/)).toBeVisible();
}

test('owner can open the Phase 4 POS and customer payment surface', async ({ page }) => {
  await createOwnerShop(page);
  await openAllScreens(page);
  await page.getByRole('link', { name: 'Sales POS' }).click();
  await expect(page.getByRole('heading', { name: 'Sales POS' })).toBeVisible();
  await expect(page.getByText('Cart is empty.')).toBeVisible();
  await page.getByText('Keyboard map', { exact: true }).click();
  await expect(page.getByText(/Ctrl.*Enter.*finalizes the current sale/)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Customer payment / advance' })).toBeVisible();
  await reviewPayment(page);
  await expect(page.getByRole('button', { name: 'Finalize sale' })).toBeDisabled();
});

test('real browser money path posts stock then finalizes a paid sale', async ({
  page,
  context,
}) => {
  acceptNoSupplier(page);
  test.setTimeout(60000);
  await createOwnerShop(page);
  await page.goto('/inventory');
  await addItemForm(page);
  await page.getByPlaceholder('Item name').fill('POS E2E Item');
  await page.getByPlaceholder('SKU', { exact: true }).fill(`POS-${Date.now()}`);
  await page.getByPlaceholder('Big unit (e.g. case)').fill('piece');
  await page.getByRole('button', { name: 'Create item' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Created POS E2E Item' }).first(),
  ).toBeVisible();

  await stockTask(page, 'Items');
  await page.getByLabel('Item details').selectOption({ label: 'POS E2E Item' });
  const priceForm = page.getByRole('button', { name: 'Set price' }).locator('xpath=..');
  await priceForm.locator('input[name="price"]').fill('10');
  await page.getByRole('button', { name: 'Set price' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Price history updated' }).first(),
  ).toBeVisible();

  await stockTask(page, 'Purchases');
  const purchase = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Post purchase' }) });
  await fillBillItem(purchase, 1, 'POS E2E Item', '5', '5');
  await purchase.getByRole('button', { name: 'Post purchase' }).click();
  await expect(page.getByRole('status')).toContainText(
    'Purchase posted (1 item) and stock updated',
  );

  await page.goto('/pos');
  await addByTap(page, 'POS E2E Item', '1');
  await expect(page.getByRole('cell', { name: /POS E2E Item/ })).toBeVisible();
  await reviewPayment(page);
  await page.getByLabel('Amount ₹').first().fill('10');
  await reviewPayment(page);
  await page.getByRole('button', { name: 'Finalize sale' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Sale finalized' }).first(),
  ).toBeVisible();
  await expect(page.locator('table').last()).toContainText('₹10.00');

  await page.goto('/sales-history');
  const reconciliation = page.locator('section[aria-label="Day reconciliation"]');
  await expect(reconciliation.getByRole('heading', { name: 'Day reconciliation' })).toBeVisible();
  await expect(
    reconciliation.locator('tr').filter({ hasText: 'Finalized invoices' }),
  ).toContainText('1');
  await expect(reconciliation.locator('tr').filter({ hasText: 'Sales total' })).toContainText(
    '₹10.00',
  );
  await expect(
    reconciliation.locator('tr').filter({ hasText: 'All customer receipts' }),
  ).toContainText('₹10.00');
  await expect(reconciliation.locator('table').nth(1).locator('tbody td').first()).toHaveText(
    '₹10.00',
  );

  // The day reconciliation is a collapsed row (D6): open it to use the comparison.
  await reconciliation.getByRole('button', { name: /Day reconciliation/ }).click();
  const businessDate = await page.getByLabel('Reconciliation business date').inputValue();
  const legacyClosingBackup = {
    version: 3,
    exportedAt: new Date().toISOString(),
    saleInvoices: [
      {
        id: 'LEGACY-E2E-1',
        date: businessDate,
        customerId: 'C-WALKIN',
        customerName: 'Walk-in Customer',
        paymentType: 'cash',
        items: [],
        extraCharges: [],
        subtotal: 10,
        discountTotal: 0,
        gstTotal: 0,
        grandTotal: 10,
      },
    ],
    salePayments: [],
  };
  await page.getByLabel('Choose closing DSB backup JSON').setInputFiles({
    name: 'DSB_closing_test.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(legacyClosingBackup)),
  });
  const comparison = page.locator('[aria-label="Legacy DSB comparison result"]');
  await expect(comparison.getByRole('status')).toContainText(
    'MATCH — Phase 4 day totals reconcile',
  );
  await expect(comparison.locator('tbody tr').filter({ hasText: 'Sales total' })).toContainText(
    'MATCH',
  );
  await expect(comparison.locator('tbody tr').filter({ hasText: 'Cash' })).toContainText('MATCH');

  await page.goto('/returns');
  await expect(page.getByRole('heading', { name: 'Returns', exact: true })).toBeVisible();
  await expect(page.getByLabel('Source document').locator('option')).toHaveCount(2);
  await page.getByLabel('Source document').selectOption({ index: 1 });
  await swReady(page);
  await context.setOffline(true);
  await page.getByLabel('Return quantity for POS E2E Item').fill('1');
  await page.getByRole('button', { name: 'Post return' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Refund pending confirmation' }).first(),
  ).toBeVisible();
  await expect(
    page.getByRole('status').filter({ hasText: 'do not hand over cash' }).first(),
  ).toBeVisible();
  // The provisional document and stock overlay survive a full app restart.
  await page.reload();
  const queue = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'This till’s return queue' }) });
  await expect(queue).toContainText('Refund pending confirmation — no cash payout');
  const projection = await page.evaluate(async () => {
    const name = (await indexedDB.databases()).find((db) =>
      db.name?.startsWith('dsb-pro-sync-'),
    )!.name!;
    return new Promise<{
      stock: number;
      reservation: number;
      refund: number | null;
      outbox: number;
    }>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result,
          tx = db.transaction(['stock', 'reservations', 'offlineReturns', 'outbox'], 'readonly');
        const stock = tx.objectStore('stock').getAll(),
          reservations = tx.objectStore('reservations').getAll(),
          returns = tx.objectStore('offlineReturns').getAll(),
          outbox = tx.objectStore('outbox').count();
        tx.oncomplete = () => {
          resolve({
            stock: stock.result[0].available,
            reservation: reservations.result[0].qty,
            refund: returns.result[0].cashRefundPaise,
            outbox: outbox.result,
          });
          db.close();
        };
      };
    });
  });
  expect(projection).toEqual({ stock: 4, reservation: -1, refund: null, outbox: 1 });
  // Commit at the server, then deliberately lose its response. The retry must
  // reuse the durable intent/client ID, not create another outgoing payment.
  let lostAcknowledgement = false;
  await swReady(page); // before the handler: the handler runs mid-request and must not navigate
  await page.route('**/rest/v1/rpc/phase65_sync_post_return', async (route) => {
    if (!lostAcknowledgement) {
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      lostAcknowledgement = true;
      await context.setOffline(true);
      await route.abort('failed');
    } else await route.continue();
  });
  await context.setOffline(false);
  await expect.poll(() => lostAcknowledgement).toBe(true);
  await expect(queue).toContainText('Refund pending confirmation — no cash payout');
  await context.setOffline(false);
  await page.goto('/sync');
  await page.getByRole('button', { name: 'Retry queued work now' }).click();
  await expect(page.getByTestId('sync-outbox-count')).toHaveText('0', { timeout: 15000 });
  await page.goto('/returns');
  await expect(
    page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'This till’s return queue' }) }),
  ).toContainText('Confirmed: ₹10.00 cash');
  const returnRow = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Recent returns' }) })
    .locator('tbody tr')
    .first();
  await expect(returnRow).toContainText('₹10.00');
  await expect(returnRow).toContainText('₹10.00 cash');

  await page.goto('/sales-history');
  const afterReturn = page.locator('section[aria-label="Day reconciliation"]');
  await expect(afterReturn.locator('tr').filter({ hasText: 'Sale returns' })).toContainText(
    '₹10.00',
  );
  await expect(afterReturn.locator('tr').filter({ hasText: 'Net sales' })).toContainText('₹0.00');
  await expect(afterReturn.locator('table').nth(1).locator('tbody td').first()).toHaveText('₹0.00');

  // Model a stale replica: another till has already returned the whole line,
  // but this till still believes it is available. Server rejection must retain
  // the document as a conflict and undo only its provisional stock projection.
  await swReady(page);
  // The app must not be running while its local copy is changed: a sync already on its way would put the server's
  // true figures back (nothing left to return) and the box would rightly stay closed.
  await page.goto('/favicon.svg');
  await page.evaluate(async () => {
    const name = (await indexedDB.databases()).find((db) =>
      db.name?.startsWith('dsb-pro-sync-'),
    )!.name!;
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result,
          tx = db.transaction('returnSources', 'readwrite'),
          cursor = tx.objectStore('returnSources').openCursor();
        cursor.onsuccess = () => {
          const row = cursor.result;
          if (!row) return;
          if (row.value.return_type === 'SALE')
            row.update({
              ...row.value,
              lines: row.value.lines.map((line: Record<string, unknown>) => ({
                ...line,
                returned_qty: 0,
              })),
            });
          row.continue();
        };
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => reject(tx.error);
      };
    });
  });
  await context.setOffline(true);
  await page.goto('/returns');
  await expect(page.getByLabel('Source document').locator('option')).toHaveCount(2);
  await page.getByLabel('Source document').selectOption({ index: 1 });
  await page.getByLabel('Return quantity for POS E2E Item').fill('1');
  await page.getByRole('button', { name: 'Post return' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Refund pending confirmation' }).first(),
  ).toBeVisible();
  await context.setOffline(false);
  await expect(
    page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'This till’s return queue' }) }),
  ).toContainText('Rejected: sale return quantity exceeds sold quantity');
  await page.goto('/sync');
  await expect(page.getByTestId('sync-outbox-count')).toHaveText('0');
  await page.goto('/inventory');
  await stockTask(page, 'Items');
  await page.getByLabel('Item details').selectOption({ label: 'POS E2E Item' });
  await expect(page.locator('[aria-label="item peek"]')).toContainText('Stock 5 piece');
  // Exercise the actual counter void path, not just the sync helper. Lose the
  // response after commit, restart offline, then replay and save reversed stock.
  let heldPull = false;
  let releasePull!: () => void;
  const pullGate = new Promise<void>((resolve) => {
    releasePull = resolve;
  });
  await page.route('**/rest/v1/rpc/phase5_sync_pull', async (route) => {
    if (!heldPull) {
      heldPull = true;
      await pullGate;
    }
    await route.continue();
  });
  await page.goto('/returns');
  await expect.poll(() => heldPull).toBe(true);
  let lostVoid = false;
  await swReady(page); // before the handler: the handler runs mid-request and must not navigate
  await page.route('**/rest/v1/rpc/phase65_sync_void_return', async (route) => {
    if (!lostVoid) {
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      lostVoid = true;
      await context.setOffline(true);
      await route.abort('failed');
    } else await route.continue();
  });
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Void', exact: true }).first().click();
  await expect(
    page.getByText('Void confirmation pending — stock is unconfirmed.', { exact: false }),
  ).toBeVisible();
  releasePull();
  await expect.poll(() => lostVoid).toBe(true);
  await expect(page.getByRole('alert')).toContainText('Void confirmation pending');
  await page.reload();
  const pendingVoid = await page.evaluate(async () => {
    const name = (await indexedDB.databases()).find((db) =>
      db.name?.startsWith('dsb-pro-sync-'),
    )!.name!;
    return new Promise<boolean>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result,
          tx = db.transaction('meta', 'readonly'),
          get = tx.objectStore('meta').get('pendingReturnVoid');
        get.onsuccess = () => {
          resolve(!!get.result);
          db.close();
        };
      };
    });
  });
  expect(pendingVoid).toBe(true);
  await context.setOffline(false);
  await page.goto('/sync');
  await page.getByRole('button', { name: 'Retry queued work now' }).click();
  await expect(page.getByTestId('sync-outbox-count')).toHaveText('0', { timeout: 15000 });
  await swReady(page);
  await context.setOffline(true);
  await page.goto('/returns');
  await expect(
    page
      .locator('section')
      .filter({ has: page.getByRole('heading', { name: 'This till’s return queue' }) }),
  ).toContainText('Voided — refund and stock reversed');
  const reversedStock = await page.evaluate(async () => {
    const name = (await indexedDB.databases()).find((db) =>
      db.name?.startsWith('dsb-pro-sync-'),
    )!.name!;
    return new Promise<{ stock: number; pending: boolean }>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result,
          tx = db.transaction(['stock', 'meta'], 'readonly'),
          stocks = tx.objectStore('stock').getAll(),
          pending = tx.objectStore('meta').get('pendingReturnVoid');
        tx.oncomplete = () => {
          resolve({ stock: stocks.result[0].available, pending: !!pending.result });
          db.close();
        };
      };
    });
  });
  expect(reversedStock).toEqual({ stock: 4, pending: false });
});

test('bill total rounds to the nearest rupee while the item keeps exact paise (R0)', async ({
  page,
}) => {
  acceptNoSupplier(page);
  test.setTimeout(60000);
  await createOwnerShop(page);
  await page.goto('/inventory');
  await addItemForm(page);
  await page.getByPlaceholder('Item name').fill('Round Item');
  await page.getByPlaceholder('Big unit (e.g. case)').fill('piece');
  await page.getByRole('button', { name: 'Create item' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Created Round Item' }).first(),
  ).toBeVisible();
  await stockTask(page, 'Items');
  await page.getByLabel('Item details').selectOption({ label: 'Round Item' });
  const priceForm = page.getByRole('button', { name: 'Set price' }).locator('xpath=..');
  await priceForm.locator('input[name="price"]').fill('10.49');
  await page.getByRole('button', { name: 'Set price' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Price history updated' }).first(),
  ).toBeVisible();
  await stockTask(page, 'Purchases');
  const purchase = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Post purchase' }) });
  await fillBillItem(purchase, 1, 'Round Item', '5', '5');
  await purchase.getByRole('button', { name: 'Post purchase' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Purchase posted' }).first(),
  ).toBeVisible();

  await page.goto('/pos');
  await addByTap(page, 'Round Item', '1');
  await expect(page.getByText('Round off −₹0.49')).toBeVisible();
  await expect(page.getByText('Preview ₹10.00')).toBeVisible();
  await reviewPayment(page);
  await page.getByLabel('Amount ₹').first().fill('10');
  await reviewPayment(page);
  await page.getByRole('button', { name: 'Finalize sale' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Sale finalized' }).first(),
  ).toBeVisible();
  await expect(page.locator('table').last()).toContainText('₹10.00');
});

test('phone navigation and checkout stay readable at narrow widths', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await createOwnerShop(page);
  await openAllScreens(page);
  const actions = page.getByRole('navigation', { name: 'Shop actions' });
  await expect(actions.getByRole('link', { name: /Sales POS/ })).toBeVisible();
  await expect(page.getByText(/Signed in as tenant/)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await actions.getByRole('link', { name: /Sales POS/ }).click();
  const nav = page.getByRole('navigation', { name: 'Quick navigation' });
  await expect(nav.getByRole('link', { name: 'Sales', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByLabel('Quick customer')).not.toBeVisible();
  await reviewPayment(page);
  await expect(page.getByRole('button', { name: 'Finalize sale' })).toBeVisible();
  const finalize = page.getByRole('button', { name: 'Finalize sale' });
  await finalize.scrollIntoViewIfNeeded();
  expect(
    await finalize.evaluate((button) => {
      const rect = button.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const hit = document.elementFromPoint(x, y);
      return (
        x > 0 &&
        x < window.innerWidth &&
        y > 0 &&
        y < window.innerHeight &&
        (hit === button || button.contains(hit))
      );
    }),
  ).toBe(true);
  await reviewPayment(page);
  await page.getByText('Add a new customer', { exact: true }).click();
  await expect(page.getByLabel('Quick customer')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await nav.getByRole('link', { name: 'Home', exact: true }).click();
  await expect(actions).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Home', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
});
