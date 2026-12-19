import { test, expect, type Page } from '@playwright/test';
import { setupPosShop, toPayment } from './pos-shop-setup';
// Quick Bill (owner decisions 4 Dec 2026): builds a bill on this device, Charge opens the normal POS checkout,
// the sale posts through the existing path, and the quick bill is kept until that sale is done.
const NAME = 'Basmati rice 1kg';

async function openQuick(page: Page) {
  await page.goto('/quick');
  await expect(page.getByRole('heading', { name: 'Quick Bill' })).toBeVisible();
  await expect(page.getByRole('button', { name: `Add ${NAME}` })).toContainText('1,200/piece');
}

test('quick add, tiles, −/+, amount only, 3 bills, kept after reload and Back, then charged through the POS', async ({
  page,
}) => {
  test.setTimeout(180000);
  await setupPosShop(page, 'quickbill');
  await openQuick(page);

  // A tile adds 1, + makes 2; the smart bar adds 3 more (same line). A bare "rice" only offers choices.
  await page.getByRole('button', { name: `Add ${NAME}` }).click();
  await page.getByRole('button', { name: `More ${NAME}` }).click();
  await expect(page.getByLabel(`Quantity for ${NAME}`)).toHaveValue('2');
  await page.getByLabel('Quick add').fill('rice 3');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Choose' })).toBeVisible();
  await expect(page.getByLabel(`Quantity for ${NAME}`)).toHaveValue('2');
  await page.getByLabel('Quick add').fill(`${NAME} 3`);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByLabel(`Quantity for ${NAME}`)).toHaveValue('5');
  await expect(page.getByTestId('qb-total')).toHaveText('₹6,000.00');

  // "₹2500 of rice" at ₹1200/piece = 2 whole pieces (never more than asked).
  await page.getByRole('tab', { name: /Bill 2/ }).click();
  await page.getByLabel('Quick add').fill(`${NAME} 2500rs`);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByLabel(`Quantity for ${NAME}`)).toHaveValue('2');
  await expect(page.getByTestId('qb-total')).toHaveText('₹2,400.00');

  // Amount only (owner): 45 then + Add amount.
  await page.getByLabel('Amount only (₹)').fill('45');
  await page.getByRole('button', { name: '+ Add amount' }).click();
  await page.getByRole('button', { name: 'Add typed line' }).click();
  await expect(page.getByTestId('qb-total')).toHaveText('₹2,445.00');

  // Saved on the device: a reload keeps both bills.
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Bill 1 (1)' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Bill 2 (2)' })).toBeVisible();

  // Charge Bill 1 → POS; Back without paying keeps the quick bill.
  await page.getByRole('tab', { name: /Bill 1/ }).click();
  await page.getByRole('button', { name: /Charge ₹6,000.00/ }).click();
  await expect(page.getByRole('heading', { name: 'Sales POS', exact: true })).toBeVisible();
  await expect(page.locator('#pos-cart tbody tr')).toContainText('₹6,000.00');
  await page.goBack();
  await expect(page.getByRole('tab', { name: 'Bill 1 (1)' })).toBeVisible();
  // Locked while at checkout: no edits, so the sale can never delete lines it did not sell.
  await expect(page.getByText('This bill is at the POS checkout.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Charge ₹6,000.00/ })).toBeDisabled();
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Cancel checkout' }).click();
  await expect(page.getByText('This bill is at the POS checkout.')).toHaveCount(0);

  // Charge again and pay: the sale posts and Bill 1 is cleared; Bill 2 stays.
  await page.getByRole('button', { name: /Charge ₹6,000.00/ }).click();
  await expect(page.locator('#pos-cart tbody tr')).toContainText('₹6,000.00');
  await toPayment(page);
  await page.getByLabel('Amount ₹').first().fill('6000');
  await page.getByRole('button', { name: 'Finalize sale' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Sale finalized' }).first(),
  ).toBeVisible();
  await page.goto('/quick');
  await expect(page.getByRole('tab', { name: 'Bill 1', exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Bill 2 (2)' })).toBeVisible();
  // The sold bill is now this device's last bill.
  await page.getByRole('tab', { name: 'Bill 1', exact: true }).click();
  await page.getByRole('button', { name: /Repeat this device's last bill/ }).click();
  await expect(page.getByLabel(`Quantity for ${NAME}`)).toHaveValue('5');
});

test('K2: one-tap "Paid UPI" posts the quick bill for its exact total and clears it', async ({
  page,
}) => {
  test.setTimeout(180000);
  await setupPosShop(page, 'quickpay');
  await openQuick(page);
  await page.getByRole('button', { name: `Add ${NAME}` }).click();
  await page.getByRole('button', { name: `More ${NAME}` }).click();
  await page.getByRole('button', { name: /Charge ₹2,400.00/ }).click();
  await expect(page.locator('#pos-cart tbody tr')).toContainText('₹2,400.00');
  await toPayment(page);
  // The manual tender is untouched; the one-tap button pays exactly the bill total.
  await page.getByRole('button', { name: 'Paid UPI ₹2,400.00' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Sale finalized' }).first(),
  ).toBeVisible();
  // The saved sale records the full amount paid (no credit balance).
  const facts = page.locator('.sale-done-facts');
  await expect(facts).toContainText('Paid₹2,400.00');
  await expect(facts).not.toContainText('Balance on credit');
  await page.goto('/quick');
  await expect(page.getByRole('tab', { name: 'Bill 1', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Charge ₹2,400.00/ })).toHaveCount(0);
});

test('price rule: "3 total 3500" makes the line exactly ₹3,500 and the POS posts it as a typed price', async ({
  page,
}) => {
  test.setTimeout(180000);
  page.on('dialog', (d) => void d.accept()); // a below-cost typed price asks "Sell anyway?"
  await setupPosShop(page, 'quickprice');
  await openQuick(page);
  await page.getByLabel('Quick add').fill(`${NAME} 3 total 3500`);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByLabel(`Quantity for ${NAME}`)).toHaveValue('3');
  await expect(page.locator('.qb-lines')).toContainText('typed price');
  await expect(page.getByTestId('qb-total')).toHaveText('₹3,500.00');
  // a bare price after a quantity asks rate or total, and adds nothing until picked
  await page.getByLabel('Quick add').fill(`${NAME} 2 pc 1100`);
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Choose' })).toBeVisible();
  await expect(page.getByTestId('qb-total')).toHaveText('₹3,500.00');
  await page.getByLabel('Quick add').fill('');
  await page.getByRole('button', { name: /Charge ₹3,500.00/ }).click();
  await expect(page.locator('#pos-cart tbody tr')).toContainText('₹3,500.00');
  await toPayment(page);
  await page.getByRole('button', { name: 'Paid UPI ₹3,500.00' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Sale finalized' }).first(),
  ).toBeVisible();
  await expect(page.locator('.sale-done-facts')).toContainText('Paid₹3,500.00');
});

test('saved names (0096): pick the suggestion once, "Remember", then the word adds the item directly', async ({
  page,
}) => {
  test.setTimeout(180000);
  await setupPosShop(page, 'quickalias');
  await openQuick(page);
  await page.getByLabel('Quick add').fill('basmti 2');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  const choose = page.getByRole('group', { name: 'Choose' });
  await expect(choose).toContainText('is not in your items');
  await choose.getByRole('button', { name: NAME }).click();
  await expect(page.getByLabel(`Quantity for ${NAME}`)).toHaveValue('2');
  // the missed-phrase log keeps what was typed and what was picked (this phone only)
  await page.getByText('Missed words (1)').click();
  await expect(page.locator('.qb-missed li')).toHaveText(`1× "basmti 2" — asked → picked ${NAME}`);
  await page.getByRole('button', { name: `Remember "basmti" = ${NAME}` }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved: "basmti"' })).toBeVisible();
  await page.getByLabel('Quick add').fill('basmti 3');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByLabel(`Quantity for ${NAME}`)).toHaveValue('5');
  await expect(page.locator('.qb-note')).toContainText('"basmti" = Basmati rice 1kg (saved name)');
  // kept after a reload (stored on the server, not this phone only)
  await openQuick(page);
  await page.getByLabel('Quick add').fill('basmti 1');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Choose' })).toHaveCount(0);
  await expect(page.locator('.qb-note')).toContainText('"basmti" = Basmati rice 1kg (saved name)'); // the list shows it; Forget removes it and the word is unknown again
  await page.getByText('Saved names (1)').click();
  await expect(page.locator('.qb-saved li')).toHaveText(/"basmti" = Basmati rice 1kg/);
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Forget basmti' }).click();
  await expect(page.locator('.qb-saved')).toHaveCount(0);
  await page.getByLabel('Quick add').fill('basmti 1');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Choose' })).toContainText('is not in your items');
});

test('mic: keeps listening, each pause becomes a comma, the bar fills on Stop and Add bills both', async ({
  page,
}) => {
  test.setTimeout(180000);
  // a fake recogniser: two phrases closed by a pause, then waits for Stop (Chrome's continuous mode)
  await page.addInitScript(() => {
    const fin = (t: string) => Object.assign([{ transcript: t }], { isFinal: true });
    class FakeRec {
      continuous = false;
      interimResults = false;
      lang = '';
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      start() {
        setTimeout(() => this.onresult?.({ results: [fin('basmati rice 1kg 2')] }), 50);
        setTimeout(
          () =>
            this.onresult?.({ results: [fin('basmati rice 1kg 2'), fin('basmati rice 1kg 3')] }),
          100,
        );
      }
      stop() {
        setTimeout(() => this.onend?.(), 10);
      }
    }
    const w = window as unknown as Record<string, unknown>;
    w.SpeechRecognition = FakeRec; // Chromium also has the unprefixed one, which the app prefers
    w.webkitSpeechRecognition = FakeRec;
  });
  await setupPosShop(page, 'quickmic');
  await openQuick(page);
  await page.getByRole('button', { name: 'Speak', exact: true }).click();
  await expect(page.getByText('Heard: basmati rice 1kg 2, basmati rice 1kg 3')).toBeVisible();
  await expect(page.getByLabel('Quick add')).toHaveValue('');
  await page.getByRole('button', { name: 'Stop listening' }).click();
  await expect(page.getByLabel('Quick add')).toHaveValue('basmati rice 1kg 2, basmati rice 1kg 3');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByLabel(`Quantity for ${NAME}`)).toHaveValue('5');
});
