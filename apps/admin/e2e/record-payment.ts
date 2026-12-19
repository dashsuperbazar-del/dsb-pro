import { expect, type Page } from '@playwright/test';

// The supplier page's Record payment form (the same form as "+ Payment", party fixed). It saves the
// payment on the device and syncs it at once; this waits until the server has it.
export async function recordSupplierPayment(page: Page, amount: string, tickBill?: string) {
  const form = page.getByTestId('pay-supplier');
  const synced = form.locator('[data-testid="offline-supplier-payment"][data-status="SYNCED"]');
  const before = await synced.count();
  if (tickBill) await form.getByLabel(new RegExp(`Bill ${tickBill} `)).check();
  await form.getByLabel('Amount paid (₹)').fill(amount);
  await form.getByRole('button', { name: 'Save payment', exact: true }).click();
  await form.getByRole('button', { name: 'Save on this device', exact: true }).click();
  await expect(synced).toHaveCount(before + 1, { timeout: 20000 });
}
