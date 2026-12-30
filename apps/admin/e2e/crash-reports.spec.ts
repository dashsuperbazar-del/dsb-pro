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
    setTimeout(() => {
      throw e;
    });
  });
  expect(sent).toEqual([]);
  await page.goto('/');
  await page.getByLabel('Shop name').fill('Crash Shop');
  await page.getByRole('button', { name: 'Create your shop' }).click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  await expect.poll(() => sent.length).toBe(1);
  expect(sent[0]).toContain('index-AbCdEf12.js:1:2345');
  expect(sent[0]).not.toMatch(/Ramesh|4,500|udhaar|Crash Shop/);
  // The true version: the live build has no name for it but this one, and without it a place says nothing.
  const { commit } = await (await page.request.get('/version.json')).json();
  expect(commit).toMatch(/^[0-9a-f]{40}$/);
  expect(sent[0]).toContain(`"version":"${commit}"`);

  // A page whose file does not come, with a signal.
  await page.route('**/assets/workScreens-*.js', (r) => r.abort());
  await page.goto('/suppliers');
  await expect(page.getByRole('button', { name: 'Reload the app' })).toBeVisible();
  await expect.poll(() => sent.length, { timeout: 10000 }).toBe(2);
  expect(sent[1]).toMatch(/"place":"workScreens-[\w-]{8}\.js:1:1"/);

  await page.unroute('**/assets/workScreens-*.js');
  await page.goto('/devices');
  const list = page.getByTestId('app-problems');
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await expect(list.getByRole('listitem').first()).toContainText('A page did not open');
  await expect(list.getByRole('listitem').first()).toContainText('Suppliers');
  await expect(list.getByRole('listitem').last()).toContainText('The app broke');
  await expect(list).not.toContainText('Ramesh');
  if (process.env.SHOT) {
    await page.setViewportSize({ width: 360, height: 740 });
    await list.scrollIntoViewIfNeeded();
    await page.screenshot({ path: process.env.SHOT, fullPage: true });
  }
  // Sent once: another start tells nothing new.
  await page.reload();
  await expect(list.getByRole('listitem')).toHaveCount(2);
  await page.waitForTimeout(4000);
  expect(sent).toHaveLength(2);

  // The review of 30 Dec: the app does not open at all. A page that breaks at the start, and a file that does not come.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('broken'))
      Date.prototype.toLocaleDateString = Intl.DateTimeFormat.prototype.format = () => {
        throw new TypeError('x is not a function');
      };
  });
  await page.evaluate(() => sessionStorage.setItem('broken', '1'));
  await page.goto('/');
  await expect.poll(() => sent.length, { timeout: 15000 }).toBe(3);
  expect(sent[2]).toMatch(/"kind":"(page|background)"/);
  expect(sent[2]).toMatch(/"what":"TypeError; is not a function"/);
  await page.evaluate(() => sessionStorage.removeItem('broken'));
  await page.route('**/assets/posPicker-*.js', (r) => r.abort());
  await page.goto('/');
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem('dsb-crashes')))
    .toContain('"load"');
  expect(sent).toHaveLength(3);
  await page.unroute('**/assets/posPicker-*.js');
  await page.goto('/');
  await expect.poll(() => sent.length, { timeout: 15000 }).toBe(4);
  expect(sent[3]).toMatch(/"kind":"load".*"place":"index-[\w-]+\.js:1:1"/);

  // A fault inside a function of the server: which one and its code, not its words.
  await page.route('**/rest/v1/rpc/list_devices*', (r) =>
    r.fulfill({ status: 400, json: { code: '42703', message: 'column "Ramesh" does not exist' } }),
  );
  await page.route('**/rest/v1/devices*', (r) =>
    r.fulfill({ status: 400, json: { code: '42703', message: 'column "Ramesh" does not exist' } }),
  );
  await page.goto('/devices');
  await expect.poll(() => sent.length, { timeout: 15000 }).toBe(5);
  expect(sent[4]).toMatch(/"kind":"shown","what":"\w*devices; 42703"/);
  expect(sent[4]).not.toContain('Ramesh');
  await page.unroute('**/rest/v1/rpc/list_devices*');
  await page.unroute('**/rest/v1/devices*');

  // Reading a bill: a reload is no closed app, a phone that ends the app is.
  const reading = () => page.evaluate(() => window.dsbCrash!.reading(true));
  await page.goto('/purchases');
  await reading();
  await page.reload();
  await page.waitForTimeout(4000);
  expect(sent).toHaveLength(5);
  await reading();
  await page.goto('chrome://crash').catch(() => undefined);
  const next = await page.context().newPage();
  const later: string[] = [];
  next.on('request', (r) => {
    if (r.url().endsWith('/rpc/report_crashes') && r.method() === 'POST')
      later.push(r.postData() ?? '');
  });
  await next.goto('/');
  await expect.poll(() => later.length, { timeout: 15000 }).toBe(1);
  expect(later[0]).toMatch(/"kind":"closed".*"page":"\/purchases"/);

  // The first script stalls: the page itself stands and says so, as when the app's own file stalls.
  await next.route('**/assets/crash-*.js', () => undefined);
  await next.goto('/', { waitUntil: 'commit' });
  await expect(next.locator('body')).toContainText(/longer than usual/i, { timeout: 20000 });
});
