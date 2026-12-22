import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequest } from '../apps/admin/functions/api/item-images.js';

const T = 'e8500000-0000-0000-0000-0000000000bb';
const call = async (method, role) => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify([{ tenant_id: T, role }]));
  const done = [];
  const env = {
    SUPABASE_URL: 'https://x.supabase.co',
    SUPABASE_ANON_KEY: 'anon',
    ITEM_IMAGES: {
      put: async () => done.push('put'),
      delete: async () => done.push('delete'),
      get: async () => ({ body: 'x', httpEtag: 'e', writeHttpMetadata: () => {} }),
    },
  };
  const request = new Request(`https://app/api/item-images?path=${T}/items/a.webp`, {
    method,
    headers: { Authorization: 'Bearer t', 'Content-Type': 'image/webp' },
    ...(method === 'PUT' ? { body: 'photo' } : {}),
  });
  try {
    const res = await onRequest({ request, env });
    return [res.status, done.join()];
  } finally {
    globalThis.fetch = real;
  }
};

test('only owner and manager may change an item photo, as in the database rules; everyone may see it', async () => {
  for (const role of ['cashier', 'accountant', undefined]) {
    assert.deepEqual(await call('PUT', role), [403, '']);
    assert.deepEqual(await call('DELETE', role), [403, '']);
    assert.deepEqual(await call('GET', role), [200, '']);
  }
  for (const role of ['owner', 'manager']) {
    assert.deepEqual(await call('PUT', role), [201, 'put']);
    assert.deepEqual(await call('DELETE', role), [204, 'delete']);
  }
});
