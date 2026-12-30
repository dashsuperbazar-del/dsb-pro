import { afterEach, expect, test, vi } from 'vitest';
import { keepaliveFetch } from './client';

afterEach(() => vi.unstubAllGlobals());

test('set_item_price is sent with keepalive so leaving the page cannot cancel it', async () => {
  const f = vi.fn().mockResolvedValue(new Response('"id"'));
  vi.stubGlobal('fetch', f);
  await keepaliveFetch('http://x.test/rest/v1/rpc/set_item_price', { method: 'POST', body: '{}' });
  expect(f.mock.calls[0][1]).toMatchObject({ method: 'POST', keepalive: true });
});

test('other requests are sent unchanged', async () => {
  const f = vi.fn().mockResolvedValue(new Response('[]'));
  vi.stubGlobal('fetch', f);
  const init = { method: 'POST', body: '{}' };
  await keepaliveFetch('http://x.test/rest/v1/rpc/post_purchase', init);
  await keepaliveFetch('http://x.test/rest/v1/rpc/set_item_price', { method: 'GET' });
  expect(f.mock.calls[0][1]).toBe(init);
  expect(f.mock.calls[1][1]).not.toHaveProperty('keepalive');
});

test('0115: a fault inside our own server function is noted: which one and its code, not its words', async () => {
  const crash = vi.fn();
  vi.stubGlobal('dsbCrash', crash);
  const says = (status: number, body: unknown) =>
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }),
      ),
    );
  const fault = { code: '42703', message: 'column "Ramesh" does not exist' };
  says(400, fault);
  const answer = await keepaliveFetch('http://x.test/rest/v1/rpc/post_sale', { method: 'POST' });
  expect(await answer.json()).toEqual(fault); // the caller still reads it
  await vi.waitFor(() => expect(crash).toHaveBeenCalledTimes(1));
  expect(crash.mock.calls[0]).toEqual([
    'shown',
    { name: 'server', message: 'post_sale', code: '42703' },
  ]);
  for (const code of ['22P02', '57014', 'XX000', 'PGRST202', '42P01']) {
    crash.mockClear();
    says(500, { code });
    await keepaliveFetch(new URL('http://x.test/rest/v1/items?name=eq.Ramesh'));
    await vi.waitFor(() => expect(crash).toHaveBeenCalledTimes(1));
    expect(crash.mock.calls[0]![1]).toEqual({ name: 'server', message: 'items', code });
  }
  crash.mockClear();
  says(500, { code: '57014' });
  await keepaliveFetch(new Request('http://x.test/rest/v1/rpc/report_sales', { method: 'POST' }));
  await vi.waitFor(() => expect(crash).toHaveBeenCalledTimes(1));
  expect(crash.mock.calls[0]![1]).toMatchObject({ message: 'report_sales' });
  crash.mockClear();
  // Refusals, other services, words that are no answer of ours, and the reports themselves.
  for (const [status, body, path] of [
    [400, { code: 'P0001' }, 'rpc/post_sale'],
    [403, { code: '42501' }, 'rpc/post_sale'],
    [409, { code: '23505' }, 'items'],
    [406, { code: 'PGRST116' }, 'items'],
    [502, '<html>bad gateway</html>', 'items'],
    [200, { code: '42703' }, 'items'],
    [400, fault, 'rpc/report_crashes'],
  ] as const) {
    says(status, body);
    await keepaliveFetch(`http://x.test/rest/v1/${path}`);
  }
  says(400, fault);
  await keepaliveFetch('http://x.test/storage/v1/object/bills/x.webp');
  await new Promise((r) => setTimeout(r, 20));
  expect(crash).not.toHaveBeenCalled();
  // The online shop has no crash.js.
  vi.stubGlobal('dsbCrash', undefined);
  await keepaliveFetch('http://x.test/rest/v1/rpc/post_sale');
});
