// @vitest-environment jsdom
import { beforeEach, describe, expect, test, vi } from 'vitest';

const send = vi.hoisted(() => vi.fn<(reports: unknown[]) => Promise<void>>(async () => undefined));
vi.mock('@dsb-pro/adapters', () => ({ reportCrashes: send }));

const load = async () => {
  vi.resetModules();
  const a = await import('./crash');
  const b = await import('./crashSend');
  await import('./crashWatch');
  return { ...a, ...b, sendCrashes: () => b.startCrashReports(a.CRASHES, a.crashesHere) };
};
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
      version: 'dev',
      times: 1,
      ago: 0,
    });
    expect(Object.keys(sent()[0]!).sort()).toEqual(
      ['ago', 'id', 'kind', 'page', 'phone', 'place', 'times', 'version', 'what'].sort(),
    );
    expect(localStorage.getItem('dsb-crashes')).toBe('[]');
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
      at(`${'a'.repeat(76)}.js`, 99999, 9999999 + i),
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
    ].forEach((e) => crash('page', e));
    await sendCrashes();
    expect(sent().map((r) => r.times)).toEqual([6, 1, 1, 1]);
    for (const r of sent()) {
      expect(r.what).toMatch(/^[A-Za-z0-9_ ;-]{0,200}$/);
      expect(r.place).toMatch(/^[A-Za-z0-9_.: -]*$/);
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
    const { crash, sendCrashes, crashesHere } = await load();
    crash('page', broke('TypeError', 'x is null', '  at chrome-extension://abc/content.js:1:2'));
    crash('background', broke('TypeError', 'Failed to fetch', at('index-a.js')));
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now - 31 * 86400_000);
    crash('page', broke('TypeError', 'x is null', at('index-a.js')));
    vi.spyOn(Date, 'now').mockReturnValue(now);
    expect(crashesHere()).toHaveLength(3);
    await sendCrashes();
    expect(send).not.toHaveBeenCalled();
    expect(crashesHere()).toEqual([]);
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
      ['load', 'TypeError; Failed to fetch; dynamically imported module'],
      ['reader', 'stopped'],
      ['reader', 'RangeError; allocation failed'],
      ['closed', ''],
    ]);
  });

  test('the browser tells: an error of ours, a promise nobody waited for; not its own remarks', async () => {
    const { crashesHere } = await load();
    dispatchEvent(new ErrorEvent('error', { error: broke('TypeError', 'x is null') }));
    dispatchEvent(new ErrorEvent('error', { message: 'ResizeObserver loop completed' }));
    dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason: broke('Error', 'b') }));
    expect(crashesHere().map((c) => c.kind)).toEqual(['page', 'background']);
  });

  test('the same one again is counted, ten different ones are kept, and a flood stops', async () => {
    const { crash, crashesHere } = await load();
    const e = broke('TypeError', 'x is null', at('a.js'));
    crash('page', e);
    crash('page', e);
    expect(crashesHere()).toMatchObject([{ times: 2 }]);
    for (let i = 0; i < 12; i++) crash('page', broke('TypeError', `${i}`));
    expect(crashesHere()).toHaveLength(10);
    const set = vi.spyOn(Storage.prototype, 'setItem');
    for (let i = 0; i < 100; i++) crash('page', e);
    expect(set.mock.calls.length).toBeLessThan(40);
  });
});

describe('0115 when it cannot be sent', () => {
  test('without a signal, or refused, it waits; sent once, it is forgotten; a newer one stays', async () => {
    const { crash, sendCrashes, crashesHere } = await load();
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
    expect(crashesHere()).toMatchObject([{ text: 'TypeError: two' }]);
  });

  test('sends by itself soon after, and when the signal is back', async () => {
    vi.useFakeTimers();
    const { crash, sendCrashes } = await load();
    online(false);
    await sendCrashes();
    crash('page', broke('TypeError', 'one', at('a.js')));
    await vi.advanceTimersByTimeAsync(3000);
    expect(send).not.toHaveBeenCalled();
    online(true);
    dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(3000);
    expect(send).toHaveBeenCalledTimes(1);
    // With a signal nothing else has to happen.
    crash('page', broke('TypeError', 'two', at('a.js')));
    await vi.advanceTimersByTimeAsync(3000);
    expect(send).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  test('a phone without room, or with something else under that name, goes on', async () => {
    const { crash, sendCrashes, crashesHere } = await load();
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
