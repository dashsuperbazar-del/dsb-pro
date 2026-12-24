import { test, expect, type Page } from '@playwright/test';
import { setupPosShop, addToCart, toPayment } from './pos-shop-setup';
// D6: Sales history cards (Void only inside the opened invoice, with a confirm), the day
// reconciliation row starting collapsed, the table scroll cue, and the Sync status summary.

async function sell(page: Page) {
  await page.goto('/pos');
  await expect(page.getByLabel('Find product')).toBeEnabled();
  await addToCart(page, '2');
  await toPayment(page);
  await page.locator('#pos-payment input[type="number"]').first().fill('2400');
  await page.getByRole('button', { name: 'Finalize sale' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Sale finalized' }).first(),
  ).toBeVisible();
}

test('sales history: a card opens the invoice, Void is inside and is confirmed; reconciliation collapsed', async ({
  page,
}) => {
  test.setTimeout(180000);
  await setupPosShop(page, 'd6sh');
  await sell(page);
  await page.goto('/sales-history');
  const card = page.getByTestId('sales-list').getByRole('button', { name: /INV-/ });
  // Thousands separators; a walk-in sale that was paid says so.
  await expect(card).toContainText('₹2,400.00');
  await expect(card).toContainText('Paid');
  // Void and print are not on the list until the invoice is opened.
  await expect(page.getByRole('button', { name: 'Void sale' })).toHaveCount(0);
  await card.click();
  const sheet = page.getByLabel('Invoice detail');
  for (const name of [/WhatsApp/, /Print A4/, /Print thermal/, 'Void sale'])
    await expect(sheet.getByRole('button', { name })).toBeVisible();
  await expect(sheet.getByTestId('sale-receivable')).toContainText('Fully paid');
  await expect(sheet.getByTestId('sale-receivable')).not.toContainText('Receivable');
  // Void is confirmed (dismissing the confirm voids nothing).
  page.once('dialog', (d) => void d.dismiss());
  await sheet.getByRole('button', { name: 'Void sale' }).click();
  await expect(sheet.getByTestId('sale-status')).toHaveText('Paid');
  page.once('dialog', (d) => void d.accept());
  await sheet.getByRole('button', { name: 'Void sale' }).click();
  await expect(page.getByText(/voided\./).first()).toBeVisible();

  // The day reconciliation is one collapsed row until opened.
  const rec = page.locator('section[aria-label="Day reconciliation"]');
  const toggle = rec.getByRole('button', { name: /Day reconciliation/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(rec.getByTestId('day-reconciliation-summary')).toBeHidden();
  await toggle.click();
  await expect(rec.getByTestId('day-reconciliation-summary')).toBeVisible();
});

test('tables that overflow show a scroll cue; Sync leads with a status summary', async ({
  page,
}) => {
  test.setTimeout(180000);
  await setupPosShop(page, 'd6sy');
  // A narrow phone (about 200% zoom): the seven-column Day book cannot fit.
  await page.setViewportSize({ width: 260, height: 700 });
  await page.goto('/reports');
  await page.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(page.getByText('Invariant check: PASS')).toBeVisible();
  // The Day book has seven columns: here it overflows and says so.
  await expect(page.getByTestId('scroll-hint').first()).toContainText('Swipe sideways');
  await expect(page.locator('.scroll-table[data-scrollable="true"]').first()).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/sync');
  await expect(page.getByTestId('sync-headline')).toHaveText('All saved. Nothing waiting.');
  await expect(page.getByTestId('sync-chip-waiting')).toHaveText('0 waiting');
  await expect(page.getByTestId('sync-chip-attention')).toHaveText('0 need attention');
  await expect(page.getByText('Outbox')).toHaveCount(0);
  await expect(page.getByText('Clock drift')).toHaveCount(0);
  // Technical counts sit in a collapsed Details row.
  const details = page.locator('section[aria-label="Sync details"]');
  const toggle = details.getByRole('button', { name: /Details/ });
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(details.getByTestId('sync-outbox-count')).toBeVisible();
});
