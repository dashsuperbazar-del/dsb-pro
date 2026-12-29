// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, test, vi } from 'vitest';

// Runs public/sw.js against stubbed worker globals (D2 review): the worker must never store the SPA
// fallback page under a build-file URL, and a failed install must leave no half-filled cache.
type Listener = (event: unknown) => void;
const source = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');

function boot(fetchImpl: (req: Request) => Promise<Response>) {
  const listeners: Record<string, Listener> = {};
  const stores = new Map<string, Map<string, Response>>();
  const open = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name)!;
    return {
      put: vi.fn(async (r: Request | string, res: Response) => {
        m.set(typeof r === 'string' ? r : r.url, res);
      }),
      match: vi.fn(async (r: Request | string) =>
        m.get(typeof r === 'string' ? r : r.url)?.clone(),
      ),
      keys: async () => [...m.keys()].map((url) => ({ url })),
      delete: async (r: { url: string }) => m.delete(r.url),
    };
  };
  const caches = {
    open: async (n: string) => open(n),
    delete: vi.fn(async (n: string) => stores.delete(n)),
    keys: async () => [...stores.keys()],
  };
  const self = {
    location: { href: 'https://shop.test/sw.js?v=t', origin: 'https://shop.test' },
    registration: { scope: 'https://shop.test/' },
    addEventListener: (type: string, fn: Listener) => (listeners[type] = fn),
    skipWaiting: async () => undefined,
    clients: { claim: vi.fn(async () => undefined) },
  };
  new Function('self', 'caches', 'fetch', 'URL', 'Request', 'Response', source)(
    self,
    caches,
    fetchImpl,
    URL,
    Request,
    Response,
  );
  return { listeners, stores, claim: self.clients.claim };
}
const html = (body = '<script src="/assets/a.js"></script>') =>
  new Response(body, { headers: { 'content-type': 'text/html' } });
const js = () => new Response('x', { headers: { 'content-type': 'text/javascript' } });
const json = (body: string) =>
  new Response(body, { headers: { 'content-type': 'application/json' } });

/** A page being opened (a script cannot make a request with mode "navigate" itself). */
const navigation = (url: string, cache: RequestCache = 'default') =>
  Object.defineProperty(new Request(url, { cache }), 'mode', { value: 'navigate' });

test('a page the browser brings back from its own old copy still asks the server for the current one', async () => {
  const asked: string[] = [];
  const { listeners } = boot(async (req) => {
    if (req.url.endsWith('/precache.json')) return json('[]');
    asked.push(req.cache);
    return html('NEW');
  });
  let answer: Promise<Response>;
  listeners.fetch({
    request: navigation('https://shop.test/pos', 'force-cache'),
    respondWith: (p: Promise<Response>) => (answer = p),
    waitUntil: () => undefined,
  });
  expect(await (await answer!).text()).toBe('NEW');
  expect(asked).toEqual(['no-cache']);
});

test('an HTML 200 for a build-file URL is served but never cached', async () => {
  const { listeners, stores } = boot(async () => html('<!doctype html>'));
  let answer: Promise<Response> | undefined;
  listeners.fetch({
    request: new Request('https://shop.test/assets/ghost-1.js'),
    respondWith: (p: Promise<Response>) => (answer = p),
  });
  expect((await answer!).status).toBe(200);
  expect([...(stores.get('dsb-pro-shell-t')?.keys() ?? [])]).toEqual([]);
});

test('a real build file is cached', async () => {
  const { listeners, stores } = boot(async () => js());
  let answer: Promise<Response> | undefined;
  listeners.fetch({
    request: new Request('https://shop.test/assets/real-1.js'),
    respondWith: (p: Promise<Response>) => (answer = p),
  });
  await answer;
  expect([...stores.get('dsb-pro-shell-t')!.keys()]).toEqual([
    'https://shop.test/assets/real-1.js',
  ]);
});

test('install writes nothing when one build file cannot be fetched', async () => {
  const { listeners, stores } = boot(async (req) => {
    const path = new URL(req.url).pathname;
    if (path === '/') return html();
    if (path === '/precache.json') return json('["assets/a.js","assets/b.js"]');
    if (path === '/assets/b.js') return html(); // SPA fallback instead of the chunk
    return js();
  });
  let done: Promise<unknown> | undefined;
  listeners.install({ waitUntil: (p: Promise<unknown>) => (done = p) });
  await expect(done).rejects.toThrow('Unable to fetch');
  expect(stores.has('dsb-pro-shell-t')).toBe(false);
});

test('install fills the cache with every build file and one page, for all addresses', async () => {
  const { listeners, stores } = boot(async (req) => {
    const path = new URL(req.url).pathname;
    if (path === '/') return html();
    if (path === '/precache.json') return json('["assets/a.js","assets/rare.js"]');
    return js();
  });
  let done: Promise<unknown> | undefined;
  listeners.install({ waitUntil: (p: Promise<unknown>) => (done = p) });
  await done;
  expect([...stores.get('dsb-pro-shell-t')!.keys()].sort()).toEqual([
    'https://shop.test/',
    'https://shop.test/assets/a.js',
    'https://shop.test/assets/rare.js',
  ]);
});

test('a page with no answer opens from the saved copy after 3 s; a late new page is kept with its files, or not at all', async () => {
  vi.useFakeTimers();
  let reply: (r: Response) => void = () => undefined;
  let hang = true;
  let files = '["assets/a.js"]';
  let missing = '';
  const { listeners, stores } = boot(async (req) => {
    const path = new URL(req.url).pathname;
    if (path === '/precache.json') return json(files);
    if (path === missing) return html();
    if (path.startsWith('/assets/')) return js();
    return hang ? new Promise<Response>((resolve) => (reply = resolve)) : html('SAVED');
  });
  const open = () => {
    let answer: Promise<Response>;
    const request = navigation('https://shop.test/pos');
    listeners.fetch({
      request,
      respondWith: (p: Promise<Response>) => (answer = p),
      waitUntil: () => undefined,
    });
    return answer!;
  };
  const store = () => stores.get('dsb-pro-shell-t')!;
  const saved = async () => store().get('https://shop.test/')!.clone().text();
  // Nothing saved yet: keep waiting for the server.
  let first: Response | undefined;
  void open().then((r) => (first = r));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(first).toBeUndefined();
  hang = false;
  let done: Promise<unknown> | undefined;
  listeners.install({ waitUntil: (p: Promise<unknown>) => (done = p) });
  await done;
  hang = true;

  // A new version whose files cannot all be fetched: the saved app stays as it is.
  files = '["assets/a.js","assets/new.js"]';
  missing = '/assets/new.js';
  for (const kept of ['SAVED', 'NEWER']) {
    const page = open();
    await vi.advanceTimersByTimeAsync(3000);
    expect(await (await page).clone().text()).toBe('SAVED');
    reply(html('NEWER'));
    await vi.advanceTimersByTimeAsync(50);
    expect(await saved()).toBe(kept);
    expect(store().has('https://shop.test/assets/new.js')).toBe(kept === 'NEWER');
    missing = '';
  }
  vi.useRealTimers();
});

test('a new version saves its other screens too, and GitHub Pages addresses answered 404 open the live app', async () => {
  vi.useFakeTimers();
  let files = '["assets/a.js"]';
  const asked: string[] = [];
  const { listeners, stores } = boot(async (req) => {
    const path = new URL(req.url).pathname;
    if (path.startsWith('/assets/')) asked.push(`${path} ${req.cache}`);
    if (path === '/precache.json') return json(files);
    if (path.startsWith('/assets/')) return js();
    return path === '/' ? html('LIVE') : new Response('not here', { status: 404 });
  });
  const open = async () => {
    const later: Promise<unknown>[] = [];
    let answer: Promise<Response>;
    listeners.fetch({
      request: navigation('https://shop.test/pos'),
      respondWith: (p: Promise<Response>) => (answer = p),
      waitUntil: (p: Promise<unknown>) => later.push(p),
    });
    const text = await (await answer!).text();
    // The screen being opened comes first: nothing else is asked for yet.
    await vi.advanceTimersByTimeAsync(5000);
    const early = asked.length;
    await vi.advanceTimersByTimeAsync(5000);
    for (let i = 0; i < later.length; i++) await later[i];
    expect(asked.length).toBe(early + 1);
    return text;
  };
  expect(await open()).toBe('LIVE');
  files = '["assets/a.js","assets/quick-new.js"]';
  expect(await open()).toBe('LIVE');
  const store = stores.get('dsb-pro-shell-t')!;
  expect(store.has('https://shop.test/assets/quick-new.js')).toBe(true);
  expect(await store.get('https://shop.test/')!.clone().text()).toBe('LIVE');
  // A page answered for a file in the middle of a deploy must not stay in the browser's own cache.
  expect(asked).toEqual(['/assets/a.js no-store', '/assets/quick-new.js no-store']);
  vi.useRealTimers();
});

test('0113: a new file of the bill reader takes the place of the old one, whatever its hash looks like', async () => {
  const { listeners, stores } = boot(async () => new Response('x'));
  const get = async (name: string) => {
    let answer: Promise<Response>;
    listeners.fetch!({
      request: new Request(`https://shop.test/reader/${name}`),
      respondWith: (p: Promise<Response>) => (answer = p),
    });
    await answer!;
  };
  for (const n of ['find-TknwdM-b.onnx', 'read-DBSNxJkt.onnx', 'find-Ab_dM-xy.onnx']) await get(n);
  expect([...stores.get('dsb-pro-reader')!.keys()].map((u) => u.split('/').pop())).toEqual([
    'read-DBSNxJkt.onnx',
    'find-Ab_dM-xy.onnx',
  ]);
});

test('a page the worker missed when it took over is taken when it asks', () => {
  const { listeners, claim } = boot(async () => js());
  listeners.message({ data: 'other', waitUntil: () => undefined });
  expect(claim).not.toHaveBeenCalled();
  listeners.message({ data: 'claim', waitUntil: () => undefined });
  expect(claim).toHaveBeenCalledOnce();
});
