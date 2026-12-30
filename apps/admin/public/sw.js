/* global self, caches, URL, Request, Response, fetch, setTimeout */
const version = new URL(self.location.href).searchParams.get('v') || 'dev';
const CACHE = 'dsb-pro-shell-' + version;
// The bill reader's files (~14 MB, content-hashed) stay when a new version of the app comes: they rarely change.
const READER = 'dsb-pro-reader';
const scopeRoot = new URL('./', self.registration.scope).toString();
// Every built JS/CSS file of a version, including chunks that load on demand (D2), so every screen opens offline.
const LIST = new URL('precache.json', scopeRoot).toString();
// The app is one page for all its addresses, so one copy is saved, under its root. A copy for each address went on
// opening the version it was saved with, for as long as that address was not opened on a good line (owner, 28 Dec).

// A real build file: ok, and never the SPA fallback page served under a script/style URL.
const isAsset = (response) =>
  response.ok && !(response.headers.get('content-type') || '').includes('text/html');

// All-or-nothing: everything is fetched and checked BEFORE anything is written, and the page is written last. The live
// app always runs under the same cache name, so what a failed write leaves behind stays: files nobody asks for, beside
// the complete older app.
async function precacheShell() {
  const response = await fetch(new Request(scopeRoot, { cache: 'reload' }));
  if (!response.ok) throw new Error('Unable to fetch app shell');
  const html = await response.clone().text();

  const refs = [...html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)="([^"]+)"/g)]
    .map((match) => new URL(match[1], scopeRoot))
    .filter((url) => url.origin === self.location.origin)
    .map((url) => url.toString());

  const files = await filesOf(html);
  const urls = [...new Set([...refs, ...files])];
  // Built files are content-hashed, so the browser's own copy (just downloaded by the page) is exactly
  // right: reuse it instead of downloading ~270 KiB a second time. Only index.html and precache.json
  // above bypass the cache. The isAsset check below still refuses an HTML fallback under a JS/CSS URL.
  const fetched = await Promise.all(
    urls.map(async (url) => {
      const res = await fetch(new Request(url));
      if (!isAsset(res)) throw new Error('Unable to fetch ' + url);
      return [url, res];
    }),
  );

  const cache = await caches.open(CACHE);
  await Promise.all(fetched.map(([url, res]) => cache.put(url, res)));
  await cache.put(scopeRoot, response);
}

// The files that belong to this page. In the middle of a deploy the list can be the next version's: then nothing is
// saved, and the next start asks again.
async function filesOf(html) {
  const list = await fetch(new Request(LIST, { cache: 'reload' }));
  if (!list.ok) throw new Error('Unable to fetch precache.json');
  const files = (await list.json()).map((file) => new URL(file, scopeRoot).toString());
  const named = [...html.matchAll(/"([^"\s]*assets\/[^"\s]+)"/g)];
  if (!named.every((m) => files.includes(new URL(m[1], scopeRoot).toString())))
    throw new Error('The page and the list of files are of two versions');
  return files;
}

// The page of the live version, for the next start on a bad line: only once all its files are here too, so the saved
// app is always complete. Of two answers close together, the later one counts.
let answers = 0;
let kept = 0;
async function keepPage(mine, response) {
  const cache = await caches.open(CACHE);
  const files = await filesOf(await response.clone().text());
  await saveMissingFiles(cache, files);
  if (mine < kept) return;
  kept = mine;
  await cache.put(scopeRoot, response);
}

// Pages saved for one address by the versions before 28 Dec.
async function dropOldPages() {
  const cache = await caches.open(CACHE);
  for (const key of await cache.keys())
    if (key.url !== scopeRoot && !isAsset(await cache.match(key, { ignoreVary: true })))
      await cache.delete(key);
}

async function saveMissingFiles(cache, files) {
  await Promise.all(
    files.map(async (url) => {
      if (await cache.match(url, { ignoreVary: true })) return;
      // no-store: asked in the middle of a deploy, the server can answer with a page. The browser would keep that
      // page under this file's address for a year, and the app would open blank.
      const res = await fetch(new Request(url, { cache: 'no-store' }));
      if (!isAsset(res)) throw new Error('Unable to fetch ' + url);
      await cache.put(url, res);
    }),
  );
}

async function savedPage() {
  const cache = await caches.open(CACHE);
  // A cached Response keeps the URL it was originally fetched from. Chromium
  // can treat a root-URL response differently for an offline deep navigation.
  // Re-materialize the cached SPA shell as a fresh 200 response so arbitrary
  // unvisited app routes still boot with the requested browser URL.
  const root = await cache.match(scopeRoot);
  if (!root) return Response.error();
  return new Response(await root.arrayBuffer(), {
    status: 200,
    statusText: 'OK',
    headers: root.headers,
  });
}

// A new file of the reader takes the place of the older one of the same name.
async function readerFile(request, url) {
  const cache = await caches.open(READER);
  const hit = await cache.match(url.href, { ignoreVary: true });
  if (hit) return hit;
  const response = await fetch(request);
  if (isAsset(response)) {
    // The hash may hold a "-" itself: find-TknwdM-b.onnx.
    const name = (href) => href.replace(/-[\w-]{8}(\.\w+)$/, '$1');
    const old = (await cache.keys()).filter((k) => name(k.url) === name(url.href));
    // A full phone must not stop the reading: then it is downloaded again the next time.
    await cache
      .put(url.href, response.clone())
      .then(() => Promise.all(old.map((k) => cache.delete(k))))
      .catch(() => undefined);
  }
  return response;
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key !== CACHE && key !== READER).map((key) => caches.delete(key)),
        ),
      )
      .then(dropOldPages)
      .then(() => self.clients.claim()),
  );
});

// Asked by a page that was still loading when this worker took over (main.tsx).
self.addEventListener('message', (event) => {
  if (event.data === 'claim') event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // The build marker must always be the deployed one, never a cached copy.
  if (url.pathname.endsWith('/version.json') || url.pathname.endsWith('/precache.json')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        // Signal but no answer: after 3 s the saved app opens.
        let late = false;
        const saved = new Promise((resolve) => setTimeout(resolve, 3000)).then(async () => {
          const copy = await savedPage();
          if (copy.type === 'error') return new Promise(() => undefined);
          late = true;
          return copy;
        });
        const answer = (async () => {
          // Coming back from recent apps after the phone closed the app, the browser asks for its own stored copy
          // (cache: force-cache), and the old version would open for days: the server is always asked.
          let response = await fetch(new Request(request, { cache: 'no-cache' }));
          // GitHub Pages answers 404 for every address but the app's root: the live app is there.
          if (response.status === 404)
            response = await fetch(new Request(scopeRoot, { cache: 'no-cache' }));
          if (!response.ok) return savedPage();
          // A photo or file opened at its own address is not the app.
          if (isAsset(response)) return response;
          await response.clone().arrayBuffer(); // the whole page, not only its first bytes
          // Its other screens must open without a signal too. A little later: on a weak signal they must not slow down
          // the screen being opened.
          const mine = ++answers;
          const copy = response.clone();
          event.waitUntil(
            new Promise((resolve) => setTimeout(resolve, late ? 0 : 8000))
              .then(() => keepPage(mine, copy))
              .catch(() => undefined),
          );
          return response;
        })().catch(savedPage);
        event.waitUntil(answer);
        return Promise.race([answer, saved]);
      })(),
    );
    return;
  }

  if (url.pathname.startsWith(new URL('reader/', scopeRoot).pathname)) {
    event.respondWith(readerFile(request, url));
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      // Built files are content-hashed: the stored copy is right whatever Origin asked (Vary: Origin).
      const hit = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
      if (hit) return hit;
      try {
        const response = await fetch(request);
        // A phone without free space still runs the live version; it is only not saved.
        if (isAsset(response)) await cache.put(request, response.clone()).catch(() => undefined);
        return response;
      } catch {
        return Response.error();
      }
    })(),
  );
});
