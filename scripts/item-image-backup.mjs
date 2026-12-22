#!/usr/bin/env node
// Nightly copy of the item photos (private Storage bucket `item-images`). The database backup keeps only their
// paths, so without this a lost bucket meant every item photo gone (audit, 22 Dec).
//
//   ITEM_IMAGE_DB_URL=... ITEM_IMAGE_URL=... ITEM_IMAGE_KEY=... node scripts/item-image-backup.mjs backup <dir>
//   ITEM_IMAGE_URL=...    ITEM_IMAGE_KEY=...                     node scripts/item-image-backup.mjs restore <dir>
//
// `restore` refuses a changed or missing file and never overwrites a photo that is already in the bucket.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const BUCKET = 'item-images';
const PATH = /^[0-9a-f-]{36}\/items\/[A-Za-z0-9._/-]+$/;
const MIME = { webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const checkedPath = (name) => {
  if (!PATH.test(name) || name.includes('..')) throw new Error(`Unexpected photo path: ${name}`);
  return name;
};
const objectUrl = (base, name) =>
  `${new URL(base).origin}/storage/v1/object/${BUCKET}/${name.split('/').map(encodeURIComponent).join('/')}`;
const auth = (key) => ({ apikey: key, Authorization: `Bearer ${key}` });

export async function listPhotos(db) {
  const { rows } = await db.query(
    'select name from storage.objects where bucket_id=$1 order by name',
    [BUCKET],
  );
  return rows.map((r) => checkedPath(r.name));
}

/** Saves every photo and a manifest with its checksum. A photo removed while this ran is left out. */
export async function backupPhotos({ db, base, key, dir, request = globalThis.fetch }) {
  const names = await listPhotos(db);
  const files = [];
  const missing = [];
  for (let i = 0; i < names.length; i += 8)
    await Promise.all(
      names.slice(i, i + 8).map(async (name) => {
        const res = await request(objectUrl(base, name), {
          headers: auth(key),
          signal: AbortSignal.timeout(60000),
        });
        if (!res.ok) return void missing.push({ name, status: res.status });
        const bytes = Buffer.from(await res.arrayBuffer());
        const to = join(dir, 'files', name);
        await mkdir(dirname(to), { recursive: true });
        await writeFile(to, bytes, { mode: 0o600 });
        files.push({ name, bytes: bytes.length, sha256: sha256(bytes) });
      }),
    );
  if (missing.length) {
    const still = new Set(await listPhotos(db));
    const lost = missing.filter((m) => still.has(m.name));
    if (lost.length)
      throw new Error(`${lost.length} item photo(s) could not be read (HTTP ${lost[0].status}).`);
  }
  files.sort((a, b) => (a.name < b.name ? -1 : 1));
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'manifest.json'), JSON.stringify({ bucket: BUCKET, files }), {
    mode: 0o600,
  });
  return files.length;
}

export async function restorePhotos({ base, key, dir, request = globalThis.fetch }) {
  const { bucket, files } = JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8'));
  if (bucket !== BUCKET) throw new Error('This is not an item photo backup.');
  const all = [];
  for (const f of files) {
    const bytes = await readFile(join(dir, 'files', checkedPath(f.name)));
    if (bytes.length !== f.bytes || sha256(bytes) !== f.sha256)
      throw new Error(`${f.name} does not match its checksum; nothing was sent.`);
    all.push([f.name, bytes]);
  }
  let sent = 0;
  for (const [name, bytes] of all) {
    const res = await request(objectUrl(base, name), {
      method: 'POST',
      headers: {
        ...auth(key),
        'Content-Type': MIME[name.split('.').pop().toLowerCase()] ?? 'image/webp',
        'x-upsert': 'false',
      },
      body: bytes,
      signal: AbortSignal.timeout(60000),
    });
    if (res.ok) sent++;
    else if (!/Duplicate|already exists/i.test(await res.text()))
      throw new Error(`${name} could not be restored (HTTP ${res.status}).`);
  }
  return { sent, kept: all.length - sent };
}

async function main() {
  const [cmd, dir] = process.argv.slice(2);
  const { ITEM_IMAGE_DB_URL, ITEM_IMAGE_URL: base, ITEM_IMAGE_KEY: key } = process.env;
  if (!['backup', 'restore'].includes(cmd) || !dir || !base || !key)
    throw new Error('Use: backup|restore <dir> with ITEM_IMAGE_URL and ITEM_IMAGE_KEY set.');
  if (cmd === 'restore') {
    const r = await restorePhotos({ base, key, dir });
    console.log(`item photos restored: ${r.sent}; already there: ${r.kept}`);
    return;
  }
  if (!ITEM_IMAGE_DB_URL) throw new Error('ITEM_IMAGE_DB_URL is required for a backup.');
  const { default: pg } = await import('pg');
  const db = new pg.Client({ connectionString: ITEM_IMAGE_DB_URL });
  await db.connect();
  try {
    console.log(`item photos saved: ${await backupPhotos({ db, base, key, dir })}`);
  } finally {
    await db.end();
  }
}

if (import.meta.url === `file://${process.argv[1]}`)
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
