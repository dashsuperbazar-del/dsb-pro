// The live preflight must say truthfully whether the API serves the "extensions" schema (its http add-on can call any address).
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const run = (...args) =>
  new Promise((done, fail) =>
    execFile('bash', ['scripts/live-extension-rules.sh', 'api', ...args], (error, out) =>
      error ? fail(error) : done(out.trim()),
    ),
  );

/** Asks a stand-in that gives this answer. */
async function ask(status, body) {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push(req.headers['accept-profile'], req.headers.apikey);
    res.writeHead(status, { 'content-type': 'application/json' }).end(body);
  });
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  try {
    const said = await run(`http://127.0.0.1:${server.address().port}`, 'key-1');
    assert.deepEqual(seen, ['extensions', 'key-1']);
    assert.ok(!said.includes('key-1'));
    return said;
  } finally {
    server.close();
  }
}

test('closed, in the words of a newer and an older API', async () => {
  const hint = 'Only the following schemas are exposed: public, graphql_public';
  const now = { code: 'PGRST106', hint, message: 'Invalid schema: extensions' };
  assert.match(
    await ask(406, JSON.stringify(now)),
    /^live_api_closed=yes \(.*public, graphql_public\)$/,
  );
  const old = {
    code: 'PGRST106',
    hint: null,
    message: 'The schema must be one of the following: public',
  };
  assert.match(await ask(406, JSON.stringify(old)), /^live_api_closed=yes \(The schema must be/);
});

test('open: said loudly', async () => {
  const missing = { code: 'PGRST205', message: "Could not find the table 'extensions.none'" };
  assert.match(await ask(404, JSON.stringify(missing)), /^live_api_closed=NO/);
});

test('no clear answer is never "yes"', async () => {
  assert.match(
    await ask(401, '{"message":"Invalid API key"}'),
    /^live_api_closed=unreadable \(status 401/,
  );
  assert.match(
    await ask(502, '<html>bad gateway</html>'),
    /^live_api_closed=unreadable \(status 502/,
  );
  assert.match(await ask(200, '[]'), /^live_api_closed=unreadable/);
  assert.match(await run('http://127.0.0.1:9', 'k'), /^live_api_closed=unreadable/);
  assert.match(await run('', ''), /^live_api_closed=unreadable \(no address/);
});

test('no job uses the app address without its fallback (the preflight once asked nobody)', () => {
  const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
  assert.deepEqual(workflow.match(/secrets\.VITE_SUPABASE_\w+ *\}\}/g), null);
});
