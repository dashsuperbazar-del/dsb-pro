import { expect, test } from '@playwright/test';

// 29 Dec: the first time on a phone, a page that was still loading while the worker took over was never in its charge:
// its screens not opened before did not open without a signal, until a reload.
test('first open: a page still loading when the offline worker takes over is in its charge too', async ({
  page,
}) => {
  await page.goto('/login');
  await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration()));
  await page.route(
    (url) => url.pathname === '/signup',
    async (route) => {
      await new Promise((r) => setTimeout(r, 6000));
      await route.continue();
    },
  );
  await page.goto('/signup');
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 20000 })
    .toBe(true);
});
