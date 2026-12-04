import { test } from 'node:test';
import assert from 'node:assert/strict';
import { duePaths, removeObjects } from './shop-purge-storage.mjs';

const T = 'e8500000-0000-0000-0000-0000000000bb';
const fakeDb = (due, rows) => ({
  query: async (sql) =>
    sql.includes('shop_reset_due_tenants') ? { rows: due.map((t) => ({ t })) } : { rows },
});

test('only stored files of due shops are listed; nothing when no shop is due', async () => {
  assert.deepEqual(await duePaths(fakeDb([], [{ bucket: 'x', name: 'y' }])), {
    due: [],
    paths: [],
  });
  const rows = [{ bucket: 'bill-documents', name: `${T}/a.webp` }];
  assert.deepEqual((await duePaths(fakeDb([T], rows))).paths, rows);
  await assert.rejects(duePaths(fakeDb(['not-a-uuid'], [])), /Unexpected tenant id/);
});

test('files are removed per bucket in batches of 100 with the service key; a failure stops everything', async () => {
  const calls = [];
  const ok = async (url, init) => {
    calls.push({ url, n: JSON.parse(init.body).prefixes.length, auth: init.headers.Authorization });
    return { ok: true };
  };
  const paths = [
    ...Array.from({ length: 150 }, (_, i) => ({ bucket: 'bill-documents', name: `${T}/${i}` })),
    { bucket: 'item-images', name: `${T}/items/x` },
  ];
  await removeObjects('https://x.supabase.co/anything', 'KEY', paths, ok);
  assert.deepEqual(
    calls.map((c) => [c.url, c.n]),
    [
      ['https://x.supabase.co/storage/v1/object/bill-documents', 100],
      ['https://x.supabase.co/storage/v1/object/bill-documents', 50],
      ['https://x.supabase.co/storage/v1/object/item-images', 1],
    ],
  );
  assert.ok(calls.every((c) => c.auth === 'Bearer KEY'));
  await assert.rejects(
    removeObjects('https://x.supabase.co', 'KEY', paths, async () => ({ ok: false, status: 403 })),
    /HTTP 403/,
  );
});
