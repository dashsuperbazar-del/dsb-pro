import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backupPhotos, restorePhotos } from './item-image-backup.mjs';

const T = 'e8500000-0000-0000-0000-0000000000bb';
const name = (n) => `${T}/items/${n}.webp`;
const fakeDb = (...lists) => ({
  query: async () => ({
    rows: (lists.length > 1 ? lists.shift() : lists[0]).map((n) => ({ name: n })),
  }),
});
const dir = () => mkdtemp(join(tmpdir(), 'item-photos-'));
const base = 'https://x.supabase.co/anything';

test('photos are saved with checksums and go back byte for byte, never over an existing one', async () => {
  const to = await dir();
  const get = async (url, init) => {
    assert.equal(init.headers.Authorization, 'Bearer KEY');
    return new Response(`photo ${url.split('/').pop()}`);
  };
  const n = await backupPhotos({
    db: fakeDb([name('a'), name('b')]),
    base,
    key: 'KEY',
    dir: to,
    request: get,
  });
  assert.equal(n, 2);
  const sent = [];
  const put = async (url, init) => {
    assert.equal(init.headers['x-upsert'], 'false');
    if (url.endsWith('b.webp')) return new Response('{"error":"Duplicate"}', { status: 400 });
    sent.push([url, init.body.toString(), init.headers['Content-Type']]);
    return new Response('{}');
  };
  assert.deepEqual(await restorePhotos({ base, key: 'KEY', dir: to, request: put }), {
    sent: 1,
    kept: 1,
  });
  assert.deepEqual(sent, [
    [
      `https://x.supabase.co/storage/v1/object/item-images/${name('a')}`,
      'photo a.webp',
      'image/webp',
    ],
  ]);
  // A damaged copy sends nothing at all.
  await writeFile(join(to, 'files', name('b')), 'changed');
  await assert.rejects(
    restorePhotos({ base, key: 'KEY', dir: to, request: () => assert.fail('sent') }),
    /checksum/,
  );
});

test('a photo deleted meanwhile is left out; one that is there but unreadable fails the backup', async () => {
  const get = async (url) =>
    url.endsWith('b.webp') ? new Response('', { status: 404 }) : new Response('x');
  const to = await dir();
  const run = (db) => backupPhotos({ db, base, key: 'KEY', dir: to, request: get });
  assert.equal(await run(fakeDb([name('a'), name('b')], [name('a')])), 1);
  assert.equal(JSON.parse(await readFile(join(to, 'manifest.json'), 'utf8')).files.length, 1);
  await assert.rejects(run(fakeDb([name('a'), name('b')])), /could not be read \(HTTP 404\)/);
  await assert.rejects(run(fakeDb([`${T}/items/../../x`])), /Unexpected photo path/);
  // A file the app did not name is saved too, not a reason to stop.
  assert.equal(await run(fakeDb([`${T}/.emptyFolderPlaceholder`, `${T}/a c.webp`])), 2);
  assert.equal(await run(fakeDb([])), 0);
});

test('a busy server or a dropped connection is tried again before the photo counts as unreadable', async () => {
  const waits = [];
  const answers = [
    () => Promise.reject(new Error('dropped')),
    () => new Response('', { status: 503 }),
    () => new Response('photo'),
  ];
  const once = { base, key: 'KEY', wait: async (ms) => void waits.push(ms) };
  const request = async () => answers.shift()();
  assert.equal(
    await backupPhotos({ ...once, db: fakeDb([name('a')]), dir: await dir(), request }),
    1,
  );
  assert.deepEqual(waits, [2000, 4000]);
  await assert.rejects(
    backupPhotos({
      ...once,
      db: fakeDb([name('a')]),
      dir: await dir(),
      request: async () => new Response('', { status: 503 }),
    }),
    /could not be read \(HTTP 503\)/,
  );
});
