import { test, expect } from '@playwright/test';
import { createOwnerShop, PASSWORD } from './d9-helpers';

// Shop reset (mig 0085): the owner resets with CONFIRM + password; the app starts empty; Home offers to
// recover; restoring brings every record back exactly.
test('reset empties the app; Recover brings the old data back, all or nothing', async ({
  page,
}) => {
  test.setTimeout(180000);
  await createOwnerShop(page);
  await page.goto('/customers');
  await page.getByRole('button', { name: 'Add customer', exact: true }).click();
  await page.getByLabel('Name').fill('Reset Test Customer');
  await page.getByRole('button', { name: 'Create customer' }).click();
  await expect(page.getByRole('dialog', { name: 'Customer detail' })).toBeVisible();
  await expect(page.getByTestId('owed-row').filter({ hasText: 'Reset Test Customer' })).toHaveCount(
    1,
  );

  await page.goto('/settings');
  const panel = page.getByRole('region', { name: 'Reset everything' });
  await expect(panel.getByText('No earlier data to recover.')).toBeVisible();
  await panel.getByRole('button', { name: 'Reset everything…' }).click();
  await expect(panel.getByText(/Will be hidden now:.*1 customers/)).toBeVisible();
  await expect(panel.getByText('This phone has nothing waiting to sync.')).toBeVisible();
  // No CONFIRM box until the backup choice is made.
  await expect(panel.getByLabel('Type CONFIRM')).toHaveCount(0);
  await panel.getByLabel('I don’t need a backup').check();
  // Still no CONFIRM until the owner decides what happens to the old cloud backups.
  await expect(panel.getByLabel('Type CONFIRM')).toHaveCount(0);
  await panel.getByLabel(/Erase them too/).check();
  const go = panel.getByRole('button', { name: 'Reset everything', exact: true });
  await panel.getByLabel('Type CONFIRM').fill('confirm');
  await panel.getByLabel('Your password').fill(PASSWORD);
  await expect(go).toBeDisabled();
  await panel.getByLabel('Type CONFIRM').fill('CONFIRM');
  await panel.getByLabel('Your password').fill('wrong-password');
  await go.click();
  await expect(panel.getByRole('alert')).toContainText('That password is not right.');
  await panel.getByLabel('Your password').fill(PASSWORD);
  await go.click();

  // Fresh, empty app; Home offers to recover the old data.
  const recover = page.getByTestId('home-recover');
  await expect(recover).toContainText('Recover old data (30 days left)');
  await page.goto('/customers');
  await expect(page.getByText('No customers yet.')).toBeVisible();
  await expect(page.getByTestId('owed-row').filter({ hasText: 'Reset Test Customer' })).toHaveCount(
    0,
  );

  await page.goto('/settings');
  const p2 = page.getByRole('region', { name: 'Reset everything' });
  // The choice was saved with the restore point and can still be changed.
  await expect(p2.getByLabel(/Also erase all older cloud backups, this shop’s too/)).toBeChecked();
  await p2.getByRole('button', { name: 'Restore…' }).click();
  await p2.getByLabel('Type CONFIRM').fill('CONFIRM');
  await p2.getByLabel('Your password').fill(PASSWORD);
  await p2.getByRole('button', { name: 'Restore this data' }).click();
  await expect(page.getByTestId('home-recover')).toBeVisible();
  // It loads late, so it sits below the search box and never moves it.
  const top = async (l: ReturnType<typeof page.locator>) => (await l.boundingBox())!.y;
  expect(await top(page.getByTestId('home-recover'))).toBeGreaterThan(
    await top(page.getByLabel('Search everything')),
  );
  await page.goto('/customers');
  await expect(page.getByTestId('owed-row').filter({ hasText: 'Reset Test Customer' })).toHaveCount(
    1,
  );
});
