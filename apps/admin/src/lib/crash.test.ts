// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { Crash } from './crash';

const send = vi.hoisted(() => vi.fn<(reports: unknown[]) => Promise<void>>(async () => undefined));
vi.mock('@dsb-pro/adapters', () => ({ reportCrashes: send }));

const code = readFileSync(`${process.cwd()}/crash.js`, 'utf8');
let heard: [string, EventListener, unknown?][] = [];
/** A start of the app: index.html runs crash.js, and the sender is new. */
const load = async (version = '8de889a') => {
  heard.forEach((h) => removeEventListener(...(h as [string, EventListener])));
  heard = [];
  Object.defineProperty(document, 'currentScript', {
    configurable: true,
    value: { src: `${location.origin}/assets/crash-AbCdEf12.js`, dataset: { version } },
  });
  new Function('addEventListener', code)((...h: [string, EventListener]) => {
    heard.push(h);
    addEventListener(...h);
  });
  vi.resetModules();
  const b = await import('./crashSend');
  return { ...b, crash: globalThis.dsbCrash! };
};
const crashesHere = () => JSON.parse(localStorage.getItem('dsb-crashes') ?? '[]') as Crash[];
type Sent = Record<string, unknown>;
const sent = () => send.mock.calls.flatMap((c) => c[0]) as Sent[];
const at = (file: string, line = 1, col = 2345) =>
  `    at Ge (https://dsb-pro.pages.dev/assets/${file}:${line}:${col})`;
/** An error as Chrome makes it. */
const broke = (name: string, message: string, ...frames: string[]) =>
  Object.assign(new Error(message), {
    name,
    stack: [`${name}: ${message}`, ...frames].join('\n'),
  });
const online = (on: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(on);

beforeEach(() => {
  localStorage.clear();
  send.mockReset();
  send.mockResolvedValue(undefined);
  vi.restoreAllMocks();
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  online(true);
  history.replaceState(null, '', '/purchases');
});

describe('0115 what leaves the phone', () => {
  test('the error, its place in our files, the page, the version, the phone and the time', async () => {
    const { crash, sendCrashes } = await load();
    crash(
      'page',
      broke(
        'TypeError',
        "Cannot read properties of undefined (reading 'x')",
        at('index-AbC_1-23.js'),
        at('workScreens-Zz.js', 2, 9),
      ),
    );
    await sendCrashes();
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({
      kind: 'page',
      what: 'TypeError; Cannot read properties of undefined',
      place: 'index-AbC_1-23.js:1:2345 workScreens-Zz.js:2:9',
      page: '/purchases',
      version: '8de889a',
      times: 1,
      ago: 0,
    });
    expect(Object.keys(sent()[0]!).sort()).toEqual(
      ['ago', 'id', 'kind', 'page', 'phone', 'place', 'times', 'version', 'what'].sort(),
    );
    await sendCrashes();
    expect(send).toHaveBeenCalledTimes(1);
  });

  test('never a name, an amount, a word of a bill or a key', async () => {
    const { crash, sendCrashes } = await load();
    history.replaceState(null, '', '/join/SecretToken12345');
    const f = at('index-a.js');
    const texts = [
      broke('SyntaxError', 'Unexpected token \'R\', "Ramesh 5400" is not valid JSON', f),
      broke('TypeError', "Cannot read properties of undefined (reading 'Ramesh')", f),
      broke('TypeError', "Cannot create property 'x' on string 'Ramesh 5400'", f),
      broke('Error', 'Ramesh owes ₹5400', f),
      broke('Ramesh', 'Ramesh', f),
      broke(
        'Error',
        'DSB_CREDIT_LIMIT: Ramesh is over 5400',
        '    at Ramesh (https://dsb-pro.pages.dev/assets/index-a.js:1:9)',
      ),
      { message: 'duplicate key (name)=(Ramesh)', details: 'Ramesh 5400', code: '23505' },
      { message: 'Ramesh', code: 'Ramesh 5400' },
      'Ramesh 5400',
      { name: { Ramesh: 5400 } },
    ];
    texts.forEach((e, i) => crash(i % 2 ? 'page' : 'reader', e));
    await sendCrashes();
    expect(sent()).toHaveLength(10);
    const all = JSON.stringify(sent());
    expect(all).not.toMatch(/ramesh|5400|₹|secret|token12345/i);
    expect(sent().map((r) => r.what)).toEqual([
      'SyntaxError; Unexpected token; is not valid JSON',
      'TypeError; Cannot read properties of undefined',
      'TypeError',
      '',
      '',
      'DSB_CREDIT_LIMIT',
      '23505',
      '',
      '',
      '',
    ]);
    expect(new Set(sent().map((r) => r.page))).toEqual(new Set(['/join']));
  });

  test('a form the server takes, whatever is thrown', async () => {
    const { crash, sendCrashes } = await load();
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Ünknown/1 (₹; <b>) Chrome/x');
    const long = Array.from({ length: 200 }, (_, i) =>
      at(`${'a'.repeat(70)}.mjs`, 9999999, 9999999 - i),
    );
    history.replaceState(null, '', '/Ünï_9');
    [
      null,
      undefined,
      0,
      '',
      [],
      Symbol.iterator,
      broke('TypeError', `${'is not a function is null '.repeat(90)}`, ...long),
      broke('TypeError', 'x', ...long),
      broke('RangeError', `DSB_${'A'.repeat(400)}`, at('x.js?v=1')),
      broke(
        'TypeError',
        'no file of ours is so long',
        ...long.map((l) => l.replace('.mjs', `${'b'.repeat(29)}.mjs`)),
      ),
    ].forEach((e) => crash('page', e));
    await sendCrashes();
    expect(sent().map((r) => r.times)).toEqual([6, 1, 1, 1]);
    for (const r of sent()) {
      expect(r.what).toMatch(/^[A-Za-z0-9_ ;-]{0,200}$/);
      expect(r.place).toMatch(/^[A-Za-z0-9_.: -]*$/);
      expect((r.place as string).length).toBeLessThanOrEqual(900);
      expect((r.place as string).length).toBeLessThanOrEqual(900);
      expect((r.place as string).split(' ').length).toBeLessThanOrEqual(9);
      expect(r.page).toMatch(/^\/[a-z-]{0,40}$/);
      expect(r.phone).toMatch(/^[A-Za-z0-9 ._-]{0,80}$/);
      expect(r.version).toMatch(/^[A-Za-z0-9._-]{1,40}$/);
    }
  });

  test('the phone in a few words', async () => {
    const { phoneText, crash, sendCrashes } = await load();
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q === '(display-mode: standalone)' }));
    crash('closed');
    await sendCrashes();
    expect(sent()[0]!.phone).toMatch(/ installed/);
    const android =
      'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
    expect(phoneText(android, true, 4)).toBe('Android 10 Chrome 131 installed 4 GB');
    expect(phoneText(android.replace('Chrome/', 'SamsungBrowser/27.0 Chrome/'), false)).toBe(
      'Android 10 SamsungBrowser 27',
    );
    expect(
      phoneText(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',
        true,
      ),
    ).toBe('iPhone OS 17_5 Safari 17 installed');
    expect(phoneText('', false)).toBe('other');
  });
});

describe('0115 what is worth a report', () => {
  test('not an addition to the browser, not a lost signal, not one of long ago', async () => {
    const { crash, sendCrashes } = await load();
    crash('page', broke('TypeError', 'x is null', '  at chrome-extension://abc/content.js:1:2'));
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now - 31 * 86400_000);
    crash('page', broke('TypeError', 'x is null', at('index-a.js')));
    vi.spyOn(Date, 'now').mockReturnValue(now);
    expect(crashesHere()).toHaveLength(2);
    await sendCrashes();
    expect(send).not.toHaveBeenCalled();
    expect(crashesHere().filter((c) => !c.sent)).toEqual([]);
  });

  test('a page that could not be loaded, and what stopped the bill reader', async () => {
    const { crash, sendCrashes } = await load();
    crash(
      'load',
      broke('TypeError', 'Failed to fetch dynamically imported module: https://x/y.js'),
    );
    crash('reader', broke('Error', 'stopped', at('workScreens-a.js')));
    crash('reader', broke('Error', 'RangeError: Array buffer allocation failed', '/x.js:1:2'));
    crash('closed');
    await sendCrashes();
    expect(sent().map((r) => [r.kind, r.what])).toEqual([
      ['load', 'TypeError; Failed to fetch; imported module'],
      ['reader', 'stopped'],
      ['reader', 'RangeError; allocation failed'],
      ['closed', ''],
    ]);
  });

  test('the browser tells: an error of ours, a promise nobody waited for; not its own remarks', async () => {
    await load();
    dispatchEvent(new ErrorEvent('error', { error: broke('TypeError', 'x is null') }));
    dispatchEvent(new ErrorEvent('error', { message: 'ResizeObserver loop completed' }));
    dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: broke('Error', 'b') }));
    expect(crashesHere().map((c) => c.kind)).toEqual(['page', 'background']);
  });

  test('a file of the app that does not come, with a signal', async () => {
    await load();
    const script = document.createElement('script');
    Object.defineProperty(script, 'src', { value: 'https://x/assets/index-AbCdEf12.js' });
    const photo = document.createElement('img');
    document.body.append(script, photo);
    photo.dispatchEvent(new Event('error'));
    online(false);
    script.dispatchEvent(new Event('error'));
    expect(crashesHere()).toEqual([]);
    online(true);
    script.dispatchEvent(new Event('error'));
    const { sendCrashes } = await import('./crashSend');
    await sendCrashes();
    expect(sent()).toMatchObject([{ kind: 'load', place: 'index-AbCdEf12.js:1:1' }]);
  });

  test('a lost signal, as each browser words it, neither counts nor pushes out what broke', async () => {
    const { crash } = await load();
    const lost = [
      ['TypeError', 'Failed to fetch'],
      ['TypeError', 'Load failed'],
      ['TypeError', 'NetworkError when attempting to fetch resource.'],
      ['TypeError', 'network error'],
      ['TypeError', 'The network connection was lost.'],
      ['TypeError', 'The Internet connection appears to be offline.'],
      ['TypeError', 'The request timed out.'],
      ['TimeoutError', 'signal timed out'],
      ['AbortError', 'signal is aborted without reason'],
    ] as const;
    for (let i = 0; i < 10; i++)
      for (const [n, m] of lost)
        for (const k of ['background', 'page', 'shown'] as const) crash(k, broke(n, m));
    expect(crashesHere()).toEqual([]);
    crash('page', broke('TypeError', 'x is null', at('a.js')));
    expect(crashesHere()).toHaveLength(1);
    // Asked for with a signal, a page or the reader's own files must come.
    for (const e of [
      broke('TypeError', 'Failed to fetch dynamically imported module: https://x/y.js'),
      broke('TypeError', 'Importing a module script failed.'),
      broke('TypeError', 'error loading dynamically imported module: https://x/y.js'),
      broke('Error', 'download'),
      // A page with a style file of its own; it says nothing of "import" (second review).
      broke('Error', 'Unable to preload CSS for /assets/supplierPayForm-AbCdEf12.css'),
    ]) {
      const before = crashesHere().length;
      online(false);
      crash('load', e);
      crash('reader', e);
      expect(crashesHere()).toHaveLength(before);
      online(true);
      crash('load', e);
      expect(crashesHere()).toHaveLength(before + 1);
    }
  });

  test('the same one again is one report with a count, told at 2, 4, 8 … times', async () => {
    const { crash, sendCrashes } = await load();
    const e = () => broke('TypeError', 'x is null', at('a.js'));
    for (let i = 0; i < 20; i++) {
      crash('page', e());
      await sendCrashes();
    }
    expect(crashesHere()).toMatchObject([{ times: 20, sent: 16 }]);
    expect(sent().map((r) => r.times)).toEqual([1, 2, 4, 8, 16]);
    expect(new Set(sent().map((r) => r.id)).size).toBe(1);
    // Another version of the app, or another page, is another report; so is the next day.
    const next = await load('9ffffff');
    next.crash('page', e());
    history.replaceState(null, '', '/devices');
    next.crash('page', e());
    expect(crashesHere()).toHaveLength(3);
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 25 * 3600_000);
    next.crash('page', e());
    expect(crashesHere()).toHaveLength(4);
    await next.sendCrashes();
    // What was sent more than a day ago is forgotten.
    expect(crashesHere()).toHaveLength(1);
  });

  test('one error that is shown twice and thrown on is one', async () => {
    const { crash } = await load();
    const e = broke('TypeError', 'x is null', at('a.js'));
    crash('shown', e);
    crash('shown', e);
    crash('page', e);
    expect(crashesHere()).toMatchObject([{ kind: 'shown', times: 1 }]);
    // Words, or nothing, have no identity: the same again is another.
    crash('background', 'words');
    crash('background', 'words');
    expect(crashesHere()[1]).toMatchObject({ times: 2 });
  });

  test('which file did not come, for a script and for a style', async () => {
    const { crash, sendCrashes } = await load();
    crash(
      'load',
      broke(
        'TypeError',
        'Failed to fetch dynamically imported module: https://x/assets/workScreens-AbCdEf12.js',
        at('index-a.js'),
      ),
    );
    crash('load', broke('Error', 'Unable to preload CSS for /assets/rareScreens-AbCdEf12.css'));
    await sendCrashes();
    expect(sent()).toMatchObject([
      { what: 'TypeError; Failed to fetch; imported module', place: 'workScreens-AbCdEf12.js:1:1' },
      { what: 'preload CSS', place: 'rareScreens-AbCdEf12.css:1:1' },
    ]);
  });

  test('something broken among the notes does not stop the rest', async () => {
    localStorage.setItem('dsb-crashes', '[null]');
    const { crash, sendCrashes } = await load();
    await sendCrashes();
    expect(localStorage.getItem('dsb-crashes')).toBeNull();
    localStorage.setItem('dsb-crashes', '[null]');
    // Its own place, not that of a file named in its text: only a page that did not open is about that file.
    crash(
      'page',
      broke('TypeError', 'https://x/assets/b-AbCdEf12.js is not a function', at('a.js')),
    );
    await sendCrashes();
    expect(sent()).toMatchObject([{ place: 'a.js:1:2345' }]);
  });

  test('a fault inside a server function: its name and its code', async () => {
    const { crash, sendCrashes } = await load();
    crash('shown', { name: 'server', message: 'post_sale', code: '42703' });
    crash('shown', { name: 'server', message: 'post_sale', code: '57014' });
    crash('shown', { name: 'server', message: 'Ramesh owes', code: 'RAMES' });
    crash('shown', { name: 'x', message: 'y', code: '98765' });
    await sendCrashes();
    expect(sent().map((x) => x.what)).toEqual(['post_sale; 42703', 'post_sale; 57014', '', '']);
  });

  test('the store on the phone gives up: that is no lost signal', async () => {
    const { crash } = await load();
    crash(
      'background',
      broke('AbortError', 'The transaction was aborted, so the request cannot be fulfilled.'),
    );
    crash('background', broke('AbortError', 'The user aborted a request.'));
    crash('background', broke('AbortError', 'Fetch is aborted'));
    crash('background', broke('AbortError', 'The operation was aborted. '));
    expect(crashesHere().map((c) => c.text)).toEqual([
      'AbortError: The transaction was aborted, so the request cannot be fulfilled.',
    ]);
  });

  test('one that comes back all the time does not hide another; forty different ones are enough', async () => {
    const { crash, sendCrashes } = await load();
    for (let i = 0; i < 300; i++) crash('page', broke('TypeError', 'again'));
    crash('page', broke('TypeError', 'another'));
    expect(crashesHere()).toMatchObject([
      { text: 'TypeError: again', times: 40 },
      { text: 'TypeError: another', times: 1 },
    ]);
    for (let i = 0; i < 60; i++) {
      crash('page', broke('TypeError', `${i}`));
      await sendCrashes();
    }
    expect(new Set(sent().map((x) => x.id)).size).toBe(40);
  });

  test('no more room on the server today: what was taken is not sent again, the rest waits', async () => {
    const { crash, sendCrashes } = await load();
    for (const k of ['one', 'two', 'three']) crash('page', broke('TypeError', k));
    send.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('enough reports'));
    await sendCrashes();
    expect(crashesHere().map((c) => c.sent)).toEqual([1, undefined, undefined]);
    await sendCrashes();
    expect(send).toHaveBeenCalledTimes(4);
    expect(crashesHere().map((c) => c.sent)).toEqual([1, 1, 1]);
    // Nothing is left after a day, not even an empty list: the next start has nothing to do.
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 25 * 3600_000);
    await sendCrashes();
    expect(localStorage.getItem('dsb-crashes')).toBeNull();
  });

  test('the first ten stay until they are sent, and a flood stops for an hour', async () => {
    const { crash, sendCrashes } = await load();
    for (let i = 0; i < 12; i++) crash('page', broke('TypeError', `${i}`));
    expect(
      crashesHere()
        .map((c) => c.text.slice(-1))
        .join(''),
    ).toBe('0123456789');
    await sendCrashes();
    crash('page', broke('TypeError', 'new'));
    expect(crashesHere()).toHaveLength(10);
    expect(crashesHere().at(-1)!.text).toBe('TypeError: new');
    for (let i = 0; i < 100; i++) crash('page', broke('TypeError', 'new'));
    expect(crashesHere().at(-1)!.times).toBe(40);
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 3601_000);
    crash('page', broke('TypeError', 'new'));
    expect(crashesHere().at(-1)!.times).toBe(41);
  });

  test('the phone closed the app while it read a bill: told at the next start, as it was then', async () => {
    const held: { name: string }[] = [];
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        query: async () => ({ held: [...held] }),
        request: async (name: string, _: object, run: () => Promise<void>) => {
          await null; // given a little later, as in a browser
          held.push({ name });
          await run();
          held.pop();
        },
      },
    });
    const settled = () => new Promise((r) => setTimeout(r));
    // Read to the end: nothing.
    let app = await load();
    app.crash.reading(true);
    app.crash.reading(false);
    await settled();
    expect(held).toEqual([]);
    await load();
    await settled();
    expect(crashesHere()).toEqual([]);
    // Another window opens while this one reads: nothing, and the mark stays.
    app = await load();
    app.crash.reading(true);
    await settled();
    history.replaceState(null, '', '/');
    await load('9ffffff');
    await settled();
    expect(crashesHere()).toEqual([]);
    // Two bills wait for each other: the end of the first is not the end.
    app.crash.reading(true);
    app.crash.reading(false);
    await settled();
    expect(localStorage.getItem('dsb-reading')).not.toBeNull();
    app.crash.reading(false);
    await settled();
    expect(held).toEqual([]);
    expect(localStorage.getItem('dsb-reading')).toBeNull();
    // It can end before the lock is given.
    app.crash.reading(true);
    app.crash.reading(false);
    await settled();
    expect(held).toEqual([]);
    // Reloaded or updated: nothing. Another window without a reading leaves the mark alone.
    app = await load();
    app.crash.reading(true);
    dispatchEvent(new Event('pagehide'));
    expect(localStorage.getItem('dsb-reading')).toBeNull();
    app.crash.reading(false);
    app = await load();
    localStorage.setItem('dsb-reading', '{}');
    dispatchEvent(new Event('pagehide'));
    expect(localStorage.getItem('dsb-reading')).toBe('{}');
    history.replaceState(null, '', '/purchases');
    app.crash.reading(true);
    await settled();
    history.replaceState(null, '', '/');
    // Closed by the phone: no lock any more.
    held.length = 0;
    const at = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(at + 3600_000);
    await load('9ffffff');
    await settled();
    expect(crashesHere()).toMatchObject([
      { kind: 'closed', page: 'purchases', version: '8de889a', times: 1 },
    ]);
    expect(crashesHere()[0]!.at).toBeLessThan(at + 1000);
    await load('9ffffff');
    await settled();
    expect(crashesHere()).toMatchObject([{ times: 1 }]);
    delete (navigator as { locks?: unknown }).locks;
  });

  test('one of two days ago that is noted while others are sent still goes; a build without a version', async () => {
    const { crash, sendCrashes } = await load('');
    crash('page', broke('TypeError', 'one', at('a.js')));
    send.mockImplementationOnce(async () => {
      crash('closed', null, {
        page: 'ai-bills',
        version: '8de889a',
        at: Date.now() - 48 * 3600_000,
      });
    });
    await sendCrashes();
    await sendCrashes();
    expect(sent()).toMatchObject([
      { kind: 'page', version: 'dev' },
      { kind: 'closed', version: '8de889a', ago: 172800 },
    ]);
    expect(crashesHere()).toHaveLength(1);
  });

  test('the kinds of error of the store on the phone, an iPhone short of memory, our own sentence', async () => {
    const { crash, sendCrashes } = await load();
    crash('page', broke('DatabaseClosedError', 'Database has been closed'));
    crash('page', broke('Error', 'Offline cache did not start in time.'));
    crash('reader', Object.assign(new Error('Out of memory'), { stack: 'RangeError\nx@y' }));
    await sendCrashes();
    expect(sent().map((r) => r.what)).toEqual([
      'DatabaseClosedError',
      'did not start in time',
      'Out of memory; RangeError',
    ]);
  });
});

describe('0115 when it cannot be sent', () => {
  test('without a signal, or refused, it waits; sent once, it is forgotten; a newer one stays', async () => {
    const { crash, sendCrashes } = await load();
    crash('page', broke('TypeError', 'one', at('a.js')));
    online(false);
    await sendCrashes();
    expect(send).not.toHaveBeenCalled();
    online(true);
    send.mockRejectedValueOnce({ code: 'PGRST202' });
    await sendCrashes();
    expect(crashesHere()).toHaveLength(1);
    const [id] = crashesHere().map((c) => c.id);
    send.mockImplementationOnce(async () => {
      crash('page', broke('TypeError', 'two', at('b.js')));
      await sendCrashes();
      return undefined;
    });
    await sendCrashes();
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]![0]).toMatchObject([{ id }]);
    expect(crashesHere().filter((c) => !c.sent)).toMatchObject([{ text: 'TypeError: two' }]);
  });

  test('the app is told at its start, at a new one and when the signal is back (main.tsx sends)', async () => {
    const { crash } = await load();
    const told = vi.fn();
    heard.push(['dsb-crashes', told]);
    addEventListener('dsb-crashes', told);
    dispatchEvent(new Event('load'));
    dispatchEvent(new Event('online'));
    expect(told).not.toHaveBeenCalled();
    crash('page', broke('TypeError', 'one', at('a.js')));
    expect(told).toHaveBeenCalledTimes(1);
    dispatchEvent(new Event('load'));
    dispatchEvent(new Event('online'));
    expect(told).toHaveBeenCalledTimes(3);
  });

  test('a phone without room, or with something else under that name, goes on', async () => {
    const { crash, sendCrashes } = await load();
    localStorage.setItem('dsb-crashes', '{broken');
    crash('page', broke('TypeError', 'one', at('a.js')));
    expect(crashesHere()).toHaveLength(1);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(() => crash('page', broke('TypeError', 'two'))).not.toThrow();
    await expect(sendCrashes()).resolves.toBeUndefined();
  });
});
