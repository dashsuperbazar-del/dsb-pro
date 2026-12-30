#!/usr/bin/env node
// 0115: a crash report names a place in the built app ("index-7gRXEeSW.js:1:20481"). This says which line of our code that is.
//   git checkout <the report's version>; pnpm install --frozen-lockfile
//   node scripts/crash-where.mjs "index-7gRXEeSW.js:1:20481 posPicker-CE2c8Yi5.js:2:311"
// Builds the checked-out version again, with source maps, into a folder of its own that is deleted afterwards.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_ANON, DEFAULT_URL } from './ai-entry.mjs';

const places = [
  ...process.argv
    .slice(2)
    .join(' ')
    .matchAll(/([\w.-]+?)(?:-[\w-]{8})?\.js:(\d+):(\d+)/g),
];
if (!places.length) {
  console.error('usage: node scripts/crash-where.mjs "<file>.js:<line>:<column> …"');
  process.exit(1);
}
const admin = fileURLToPath(new URL('../apps/admin', import.meta.url));
const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: admin, encoding: 'utf8' }).trim();
const out = mkdtempSync(join(tmpdir(), 'crash-where-'));
try {
  // As ci.yml builds the live app: the same settings give the same lines and columns.
  execFileSync(
    'npx',
    ['vite', 'build', '--sourcemap', 'hidden', '--outDir', out, '--logLevel', 'error'],
    {
      cwd: admin,
      stdio: 'inherit',
      env: {
        ...process.env,
        GITHUB_SHA: head,
        VITE_SUPABASE_URL: DEFAULT_URL,
        VITE_SUPABASE_ANON_KEY: DEFAULT_ANON,
      },
    },
  );
  const files = ['assets', 'reader'].flatMap((d) =>
    readdirSync(join(out, d))
      .filter((f) => existsSync(join(out, d, `${f}.map`)))
      .map((f) => [f, join(out, d, f)]),
  );
  for (const [asked, name, line, column] of places) {
    const file = asked.split(':')[0];
    const same = files.filter(([f]) => f === file);
    // Another name only means another build; two files can share the first part, so all of them are shown.
    const like = same.length
      ? same
      : files.filter(([f]) => new RegExp(`^${name.replace(/\./g, '\\.')}-[\\w-]{8}\\.js$`).test(f));
    if (!like.length) console.log(`${asked}  ->  no such file in version ${head.slice(0, 7)}`);
    for (const [f, path] of like) {
      const at = new SourceMap(JSON.parse(readFileSync(`${path}.map`, 'utf8'))).findEntry(
        Number(line) - 1,
        Number(column) - 1,
      );
      const from = at.originalSource
        ? relative(join(admin, '../..'), resolve(dirname(path), at.originalSource)).replace(
            // The reader is built by itself: its files count from another folder.
            /^(?:\.\.\/)+src\//,
            'apps/admin/src/',
          )
        : 'no line of ours';
      console.log(
        `${asked}  ->  ${from}:${(at.originalLine ?? 0) + 1}${at.name ? ` (${at.name})` : ''}${f === file ? '' : `  [taken from ${f}]`}`,
      );
    }
  }
} finally {
  rmSync(out, { recursive: true, force: true });
}
