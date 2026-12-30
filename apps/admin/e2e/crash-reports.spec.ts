import { test, expect } from './test';

// 0115: a fault on the phone is noted, sent without its text, kept by the real database and shown on Devices.
// A page file taken from the phone's own store would not be missing.
test.use({ serviceWorkers: 'block' });
const PASSWORD = 'TestOnly-2026!pw';

test('what breaks on the phone is on the Devices page, without the words of the error', async ({
  page,
}) => {
  test.setTimeout(90000);
  const sent: string[] = [];
  // Only what the server took counts.
  page.on('response', (r) => {
    if (r.url().endsWith('/rpc/report_crashes') && r.request().method() === 'POST' && r.ok())
      sent.push(r.request().postData() ?? '');
  });
  await page.goto('/signup');
  await page.getByLabel('Email').fill(`crash-${Date.now()}-${Math.random()}@example.com`);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign up' }).click();
  await expect(page.getByRole('heading', { name: 'Welcome' })).toBeVisible();
  // Before there is a shop nothing can be sent: it waits on the phone.
  await page.evaluate(() => {
    const e = new TypeError("Cannot read properties of undefined (reading 'Ramesh 4,500')");
    e.stack = `TypeError: Ramesh 4,500\n    at udhaar (${location.origin}/assets/index-AbCdEf12.js:1:2345)`;
    dispatchEvent(new ErrorEvent('error', { error: e, message: e.message }));
  });
  expect(sent).toEqual([]);
  await page.goto('/');
  await page.getByLabel('Shop name').fill('Crash Shop');
  await page.getByRole('button', { name: 'Create your shop' }).click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toContain('index-AbCdEf12.js:1:2345');
  expect(sent[0]).not.toMatch(/Ramesh|4,500|udhaar|Crash Shop/);

  // A page whose file does not come, with a signal.
  await page.route('**/assets/workScreens-*.js', (r) => r.abort());
  await page.goto('/suppliers');
  await expect(page.getByRole('button', { name: 'Reload the app' })).toBeVisible();
  await expect.poll(() => sent.length, { timeout: 10000 }).toBe(2);

  await page.unroute('**/assets/workScreens-*.js');
  await page.goto('/devices');
  const list = page.getByTestId('app-problems');
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list.getByRole('listitem').first()).toContainText('A page did not open');
  await expect(list.getByRole('listitem').first()).toContainText('Suppliers');
  await expect(list.getByRole('listitem').last()).toContainText('Something broke');
  await expect(list).not.toContainText('Ramesh');
  if (process.env.SHOT) {
    await page.setViewportSize({ width: 360, height: 740 });
    await list.scrollIntoViewIfNeeded();
    await page.screenshot({ path: process.env.SHOT, fullPage: true });
  }
  // Sent once: nothing is left on the phone.
  expect(await page.evaluate(() => localStorage.getItem('dsb-crashes'))).toBe('[]');
});
