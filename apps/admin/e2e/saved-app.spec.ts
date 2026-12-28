import { test, expect, type BrowserContext } from '@playwright/test';
import { createServer, type Server } from 'node:http';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';

// Owner, 28 Dec: the phone opened the app of 26 Dec, long after two newer ones were live. The app is one page for all its
// addresses; public/sw.js is run here against a small server whose version and speed the test sets.
const SW = readFileSync(new URL('../public/sw.js', import.meta.url));
let server: Server;
let base = '';
let version = 1;
let slow = 0;
let swTail = '';
let broken = false;
let listed = 0;
let wide = 0;

test.beforeEach(async () => {
  version = 1;
  slow = 0;
  swTail = '';
  broken = false;
  listed = 0;
  wide = 0;
  server = createServer((req, res) => {
    const path = new URL(req.url!, 'http://x').pathname;
    const send = (type: string, body: string | Buffer) => {
      res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' });
      res.end(body);
    };
    if (path === '/sw.js') return send('text/javascript', SW + swTail);
    if (path === '/photo.png') return send('image/png', 'x');
    if (path === '/version.json') return send('application/json', '{}');
    if (path === '/precache.json')
      return send(
        'application/json',
        JSON.stringify(['app', 'more'].map((f) => `assets/${f}-${listed || version}.js`)),
      );
    // In the middle of a deploy a file can be answered with a page.
    if (broken && path === '/assets/more-2.js') return send('text/html', '');
    if (path.startsWith('/assets/'))
      return send(
        'text/javascript',
        `document.title = 'app ${/\d+/.exec(path)![0]}' //${'x'.repeat(wide)}`,
      );
    const html = `<!doctype html><script src="/assets/app-${version}.js"></script>
      <script>navigator.serviceWorker.register('/sw.js?v=dev')</script>`;
    setTimeout(() => send('text/html', html), slow);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
test.afterEach(async () => {
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
});

/** What a fresh start at this address opens. */
async function opens(context: BrowserContext, path: string) {
  const page = await context.newPage();
  await page.goto(base + path);
  await expect(page).toHaveTitle(/^app \d$/);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    while (!navigator.serviceWorker.controller) await new Promise((r) => setTimeout(r, 20));
  });
  const title = await page.title();
  await page.close();
  return title;
}

/** The version that is stored on the phone, and the addresses it is stored for. */
async function saved(context: BrowserContext) {
  // One page that stays: the browser looks for a new service file only after a quiet second.
  const looks = `${base}/version.json`;
  let page = context.pages().find((p) => p.url() === looks);
  if (!page) await (page = await context.newPage()).goto(looks);
  return page.evaluate(async () => {
    const cache = await caches.open('dsb-pro-shell-dev');
    const pages = [];
    for (const key of await cache.keys()) {
      const body = await (await cache.match(key))!.text();
      if (body.startsWith('<!doctype'))
        pages.push(`${new URL(key.url).pathname} ${/app-(\d)/.exec(body)![1]}`);
    }
    return pages.sort();
  });
}
const isSaved = (context: BrowserContext, pages: string[]) =>
  expect.poll(() => saved(context), { timeout: 20_000, intervals: [500] }).toEqual(pages);

test('a slow signal opens the newest saved app at every address, never an older one', async ({
  context,
}) => {
  test.setTimeout(90_000);
  await opens(context, '/');
  // Two addresses were last opened while version 1 was live.
  expect(await opens(context, '/purchases?bill=1')).toBe('app 1');
  expect(await opens(context, '/ledger')).toBe('app 1');
  version = 2;
  expect(await opens(context, '/purchases')).toBe('app 2');
  await isSaved(context, ['/ 2']);
  slow = 5000;
  for (const path of ['/ledger', '/purchases', '/purchases?bill=1'])
    expect(await opens(context, path)).toBe('app 2');
  // Slow every time: the saved one opens, and the live one is saved for the next start.
  version = 3;
  expect(await opens(context, '/ledger')).toBe('app 2');
  await isSaved(context, ['/ 3']);
  expect(await opens(context, '/purchases?bill=1')).toBe('app 3');
});

test('without a signal too, also at an address never opened before', async ({ context }) => {
  test.setTimeout(60_000);
  await opens(context, '/');
  await opens(context, '/ledger');
  version = 2;
  await opens(context, '/');
  // The signal is lost right after: a start without an answer does not stop the new one from being saved.
  slow = 100_000;
  await isSaved(context, ['/ 2']);
  await context.setOffline(true);
  expect(await opens(context, '/ledger')).toBe('app 2');
  expect(await opens(context, '/reports?from=2026-12-01')).toBe('app 2');
});

test('a version whose files did not all arrive is not saved: the complete one stays', async ({
  context,
}) => {
  test.setTimeout(60_000);
  await opens(context, '/');
  await isSaved(context, ['/ 1']);
  version = 2;
  broken = true;
  expect(await opens(context, '/ledger')).toBe('app 2');
  await new Promise((r) => setTimeout(r, 10_000));
  expect(await saved(context)).toEqual(['/ 1']);
  // This file itself changed, and its own download fails the same way.
  swTail = '\n// newer';
  await opens(context, '/');
  await new Promise((r) => setTimeout(r, 2000));
  expect(await saved(context)).toEqual(['/ 1']);
  await context.setOffline(true);
  expect(await opens(context, '/ledger')).toBe('app 1');
});

test('the copies older versions left for single addresses are thrown away', async ({ context }) => {
  test.setTimeout(60_000);
  await opens(context, '/');
  const page = await context.newPage();
  await page.goto(`${base}/`);
  await page.evaluate(async () => {
    const cache = await caches.open('dsb-pro-shell-dev');
    for (const path of ['/purchases?bill=1', '/ledger'])
      await cache.put(path, (await cache.match('/'))!.clone());
  });
  await page.close();
  expect(await saved(context)).toEqual(['/ 1', '/ledger 1', '/purchases 1']);
  version = 2;
  swTail = '\n// newer';
  await opens(context, '/');
  await isSaved(context, ['/ 2']);
});

test('a new version is saved also while the shop keeps opening pages', async ({ context }) => {
  test.setTimeout(60_000);
  await opens(context, '/');
  await isSaved(context, ['/ 1']);
  version = 2;
  for (let n = 0; n < 5; n++) {
    await opens(context, n % 2 ? '/ledger' : '/pos');
    await new Promise((r) => setTimeout(r, 2500));
  }
  expect(await saved(context)).toEqual(['/ 2']);
});

test('a page is never saved with the files of another version', async ({ context }) => {
  test.setTimeout(60_000);
  await opens(context, '/');
  await isSaved(context, ['/ 1']);
  // The page arrives, and the next version goes live before its list of files is asked for.
  version = 2;
  listed = 3;
  expect(await opens(context, '/ledger')).toBe('app 2');
  await new Promise((r) => setTimeout(r, 10_000));
  expect(await saved(context)).toEqual(['/ 1']);
  swTail = '\n// newer';
  await opens(context, '/');
  await new Promise((r) => setTimeout(r, 2000));
  expect(await saved(context)).toEqual(['/ 1']);
});

test('a photo opened at its own address does not take the place of the app', async ({
  context,
}) => {
  test.setTimeout(60_000);
  await opens(context, '/');
  const photo = await context.newPage();
  await photo.goto(`${base}/photo.png`);
  await new Promise((r) => setTimeout(r, 10_000));
  await context.setOffline(true);
  expect(await opens(context, '/ledger')).toBe('app 1');
});

test('a phone without free space opens the live version, and the saved one without a signal', async ({
  context,
}) => {
  test.setTimeout(60_000);
  await opens(context, '/');
  await isSaved(context, ['/ 1']);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await page.goto(`${base}/version.json`);
  const { usage } = await page.evaluate(() => navigator.storage.estimate());
  await cdp.send('Storage.overrideQuotaForOrigin', { origin: base, quotaSize: usage! + 2000 });
  version = 2;
  wide = 200_000;
  expect(await opens(context, '/ledger')).toBe('app 2');
  await new Promise((r) => setTimeout(r, 10_000));
  await context.setOffline(true);
  expect(await opens(context, '/ledger')).toBe('app 1');
});
