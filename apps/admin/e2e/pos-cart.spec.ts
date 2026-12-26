import {
  stockTask,
  addItemForm,
  reviewPayment,
  fillBillItem,
  openBillOptions,
  acceptNoSupplier,
  openItem,
} from './design-helpers';
import { test, expect } from './test';
import { addByTap } from './pos-shop-setup';

const PASSWORD = 'TestOnly-2026!pw';
function uniqueEmail() {
  return `pos-cart-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.com`;
}
async function createOwnerShop(page: import('@playwright/test').Page) {
  await page.goto('/signup');
  await page.getByLabel('Email').fill(uniqueEmail());
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  await page.goto('/');
  await page.getByLabel('Shop name').fill('POS Cart Shop');
  await page.getByRole('button', { name: 'Create your shop' }).click();
  await expect(page.getByText(/Overview/)).toBeVisible();
}
async function createItemWithStock(
  page: import('@playwright/test').Page,
  name: string,
  priceRupees: string,
  stockQty: string,
) {
  await addItemForm(page);
  await page.getByPlaceholder('Item name').fill(name);
  await page.getByPlaceholder('Big unit (e.g. case)').fill('piece');
  await page.getByRole('button', { name: 'Create item' }).click();
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: `Created ${name}` })
      .first(),
  ).toBeVisible();
  await stockTask(page, 'Items');
  await openItem(page, name);
  const priceForm = page.getByRole('button', { name: 'Set price' }).locator('xpath=..');
  await priceForm.locator('input[name="price"]').fill(priceRupees);
  await page.getByRole('button', { name: 'Set price' }).click();
  await stockTask(page, 'Purchases');
  const purchase = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Post purchase' }) });
  await fillBillItem(purchase, 1, name, stockQty, priceRupees);
  await purchase.getByRole('button', { name: 'Post purchase' }).click();
  await expect(page.getByRole('status')).toContainText(
    'Purchase posted (1 item) and stock updated',
  );
}

test('cart lines edit in place, and a held cart survives being parked and comes back finalizable', async ({
  page,
}) => {
  acceptNoSupplier(page);
  test.setTimeout(60000);
  await page.setViewportSize({ width: 390, height: 844 });
  await createOwnerShop(page);
  await page.goto('/inventory');
  await createItemWithStock(page, 'Cart Edit Item A', '10', '5');
  await createItemWithStock(page, 'Cart Edit Item B', '20', '5');

  await page.goto('/pos');
  const cartSection = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'Current bill' }) });

  await addByTap(page, 'Cart Edit Item A', '2');
  await expect(page.getByRole('cell', { name: /Cart Edit Item A/ })).toBeVisible();
  await expect(cartSection).toContainText('₹20.00');

  await expect(page.locator('[aria-label="Bill summary"]')).toContainText('₹20.00');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );

  // Editing quantity in place recomputes the line and preview totals.
  await page.getByLabel('Cart qty for Cart Edit Item A').fill('3');
  await expect(cartSection).toContainText('₹30.00');

  // Editing the line discount in place does too.
  await page.getByLabel('Discount for Cart Edit Item A').fill('5');
  await expect(cartSection).toContainText('₹25.00');

  // Hold the cart. It must clear the active cart without losing the edits.
  await openBillOptions(page);
  await page.getByTestId('pos-hold-label').fill('Table 3');
  await page.getByRole('button', { name: 'Hold cart' }).click();
  await expect(page.getByText('Cart is empty.')).toBeVisible();
  const heldSection = page.locator('section[aria-label="Held carts"]');
  await expect(heldSection).toContainText('Table 3');
  await page.reload();
  await expect(heldSection).toContainText('Table 3');

  // A second, throwaway hold proves discard removes only the intended one.
  await page.getByLabel('Find product').fill('Cart Edit Item B');
  const holdLabel = page.getByTestId('pos-hold-label');
  await holdLabel.evaluate((node) => node.setAttribute('data-race-sentinel', 'same-node'));
  await page.getByRole('button', { name: 'Add Cart Edit Item B', exact: true }).click();
  await holdLabel.fill('Temp Cart');
  // The add-line price lookup resolves asynchronously. Its later cart render
  // must preserve the same input node and its freshly typed label.
  await expect(page.getByRole('cell', { name: /Cart Edit Item B/ })).toBeVisible();
  await expect(holdLabel).toHaveAttribute('data-race-sentinel', 'same-node');
  await expect(holdLabel).toHaveValue('Temp Cart');
  await page.getByRole('button', { name: 'Hold cart' }).click();
  await expect(heldSection.locator('tr').filter({ hasText: 'Temp Cart' })).toBeVisible();
  await heldSection
    .locator('tr')
    .filter({ hasText: 'Temp Cart' })
    .getByRole('button', { name: 'Discard' })
    .click();
  await expect(heldSection.locator('tr').filter({ hasText: 'Temp Cart' })).toHaveCount(0);
  await expect(heldSection).toContainText('Table 3');

  // A held cart does not block billing a different customer in the meantime.
  await addByTap(page, 'Cart Edit Item B', '1');
  await reviewPayment(page);
  await page.getByLabel('Amount ₹').first().fill('20');
  await reviewPayment(page);
  await page.getByRole('button', { name: 'Finalize sale' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Sale finalized' }).first(),
  ).toBeVisible();

  // Resume restores the exact edited quantity/discount, not the original add.
  // A double click must still yield one claimant, one active cart and one
  // cleanup. The Dexie token is the authority; button disabling is only UX.
  await page.getByRole('button', { name: 'Resume Table 3' }).dblclick();
  await expect(page.getByRole('status').filter({ hasText: 'Cart resumed' }).first()).toBeVisible();
  await expect(page.getByRole('cell', { name: /Cart Edit Item A/ })).toBeVisible();
  await expect(cartSection.locator('tbody tr')).toHaveCount(1);
  await expect(cartSection).toContainText('₹25.00');
  await expect(heldSection).toHaveCount(0);

  await reviewPayment(page);
  await page.getByLabel('Amount ₹').first().fill('25');
  await reviewPayment(page);
  await page.getByRole('button', { name: 'Finalize sale' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Sale finalized' }).first(),
  ).toBeVisible();
});

// An online sale finalized while a background sync cycle is already in flight must still post
// now. That cycle read the outbox before the sale was queued; joining it alone left the sale
// "Saved locally" until the next cycle (CI run 758, held-cart repeat).
test('an online sale finalized during an in-flight sync cycle is posted, not left saved locally', async ({
  page,
}) => {
  acceptNoSupplier(page);
  test.setTimeout(60000);
  await createOwnerShop(page);
  await page.goto('/inventory');
  await createItemWithStock(page, 'Race Item', '10', '5');
  // Let the start-up sync cycle cache the item and finish before the race is set up.
  await page.goto('/sync');
  await expect(page.getByTestId('sync-outbox-count')).toHaveText('0');
  await page.waitForTimeout(2000);
  await page.goto('/pos');
  await addByTap(page, 'Race Item', '1');
  await expect(page.getByRole('cell', { name: /Race Item/ })).toBeVisible();
  await reviewPayment(page);
  await page.getByLabel('Amount ₹').first().fill('10');

  // Start a fresh background cycle and hold its ack (only that cycle calls it): the cycle has
  // already read the empty outbox when the sale is finalized.
  let release: () => void = () => undefined;
  const gate = new Promise<void>((r) => (release = r));
  let held = false;
  await page.route('**/rest/v1/rpc/phase5_sync_ack', async (route) => {
    if (!held) {
      held = true;
      await gate;
    }
    await route.continue();
  });
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect.poll(() => held).toBe(true);
  await reviewPayment(page);
  await page.getByRole('button', { name: 'Finalize sale' }).click();
  setTimeout(release, 3000);
  await expect(page.getByRole('status').filter({ hasText: 'Sale finalized' }).first()).toBeVisible({
    timeout: 15000,
  });
});

test('Hold leaves no typed payment for the next bill', async ({ page }) => {
  acceptNoSupplier(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await createOwnerShop(page);
  await page.goto('/inventory');
  await createItemWithStock(page, 'Hold Reset Item', '10', '5');
  await page.goto('/pos');
  await addByTap(page, 'Hold Reset Item', '1');
  await page.getByRole('button', { name: 'Review payment →' }).click();
  await page.getByLabel('Amount ₹').first().fill('4');
  await page.getByRole('button', { name: '← Back to items' }).click();
  await openBillOptions(page);
  await page.getByRole('button', { name: 'Hold cart' }).click();
  await expect(page.getByText('Cart is empty.')).toBeVisible();
  await expect(page.locator('[data-tender-amount]').first()).toHaveValue('');
});
