#!/usr/bin/env node
// Shop reset purge, step 1 (operator only, scheduled workflow): delete every stored photo/PDF of the archived
// shops that are due for erasure, through the Storage API (deleting storage.objects rows alone would leave the
// files). Then verify none remain. Database rows are erased afterwards by purge_due_resets().
//
//   PURGE_DB_URL=... PURGE_STORAGE_URL=... PURGE_SERVICE_KEY=... node scripts/shop-purge-storage.mjs
import pg from 'pg';

const BUCKETS = ['bill-documents', 'item-images'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export async function duePaths(db) {
  const due = (await db.query('select unnest(shop_reset_due_tenants()) as t')).rows.map((r) => r.t);
  if (due.some((t) => !UUID.test(t)))
    throw new Error('Unexpected tenant id from shop_reset_due_tenants().');
  if (!due.length) return { due, paths: [] };
  const paths = (
    await db.query(
      `select bucket_id as bucket, name from storage.objects
       where bucket_id = any($1) and split_part(name,'/',1) = any($2::text[]) order by bucket_id, name`,
      [BUCKETS, due],
    )
  ).rows;
  return { due, paths };
}

export async function removeObjects(base, key, paths, request = globalThis.fetch) {
  const byBucket = new Map();
  for (const p of paths) byBucket.set(p.bucket, [...(byBucket.get(p.bucket) ?? []), p.name]);
  for (const [bucket, names] of byBucket)
    for (let i = 0; i < names.length; i += 100) {
      const response = await request(`${new URL(base).origin}/storage/v1/object/${bucket}`, {
        method: 'DELETE',
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ prefixes: names.slice(i, i + 100) }),
        signal: AbortSignal.timeout(60000),
      });
      if (!response.ok)
        throw new Error(`Storage delete failed in ${bucket} (HTTP ${response.status}).`);
    }
}

async function main() {
  const { PURGE_DB_URL, PURGE_STORAGE_URL, PURGE_SERVICE_KEY } = process.env;
  if (!PURGE_DB_URL || !PURGE_STORAGE_URL || !PURGE_SERVICE_KEY)
    throw new Error('PURGE_DB_URL, PURGE_STORAGE_URL and PURGE_SERVICE_KEY are required.');
  const db = new pg.Client({ connectionString: PURGE_DB_URL });
  await db.connect();
  try {
    const { due, paths } = await duePaths(db);
    console.log(`due shops: ${due.length}; stored files: ${paths.length}`);
    if (paths.length) await removeObjects(PURGE_STORAGE_URL, PURGE_SERVICE_KEY, paths);
    const left = (await duePaths(db)).paths.length;
    if (left)
      throw new Error(
        `${left} stored file(s) of due shops are still there; nothing else is erased.`,
      );
    console.log('stored files of due shops: none left');
  } finally {
    await db.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`)
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
