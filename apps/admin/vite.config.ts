import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { buildVersionJson, resolveCommit } from './src/lib/buildVersion.ts';

// Cloudflare Pages serves the app at the domain root. GitHub Pages uses the
// repository subpath. Keep the default production build root-relative, while
// allowing CI to create the Pages fallback build with VITE_BASE_PATH=/dsb-pro/.
const base = process.env.VITE_BASE_PATH ?? '/';

// Build version marker: dist/version.json {commit, builtAt} and the short commit in Settings.
const commit = resolveCommit(process.env.GITHUB_SHA, () =>
  execFileSync('git', ['rev-parse', 'HEAD'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }),
);
const builtAt = new Date().toISOString();

// The first script of all (0115): it notes what breaks, so it may not be one of the app's own files. Without its comments,
// and hashed like the others: a phone never goes on with an old one.
const crashJs = readFileSync(new URL('./crash.js', import.meta.url), 'utf8').replace(
  /^\s*(?:\/\/.*|\/\*.*\*\/)?\n?/gm,
  '',
);
const crashHash = createHash('sha256').update(crashJs).digest('base64url').slice(0, 8);
const crashFile = `assets/crash-${crashHash}.js`;

// The bill reader (its thread, its models and the program that runs them, ~14 MB) is downloaded only by a phone that
// reads a bill. It lies in its own folder: not in the shell the service worker stores at install, nor in its size limit.
const inReader = (name = '') => /\.(onnx|wasm)$/.test(name);
const assetFileNames = (a: { names?: string[] }) =>
  inReader(a.names?.[0]) ? 'reader/[name]-[hash][extname]' : 'assets/[name]-[hash][extname]';

export default defineConfig({
  base,
  build: { rollupOptions: { output: { assetFileNames } } },
  worker: {
    format: 'es',
    rollupOptions: { output: { entryFileNames: 'reader/[name]-[hash].js', assetFileNames } },
  },
  // Library parts this app never opens (the relative ones are inside @supabase/auth-js).
  resolve: {
    alias: Object.fromEntries(
      ['iceberg-js', '@supabase/functions-js', './lib/webauthn', './lib/web3/ethereum'].map(
        (part) => [part, fileURLToPath(new URL('./src/lib/notUsed.ts', import.meta.url))],
      ),
    ),
  },
  define: {
    __BUILD_COMMIT__: JSON.stringify(commit),
    __BUILD_TIME__: JSON.stringify(builtAt),
  },
  plugins: [
    preact(),
    {
      name: 'dsb-crash-js',
      transformIndexHtml: (_html, { bundle }) => [
        {
          tag: 'script',
          // defer: it still runs before the app, but a line that stalls on it leaves the page itself standing.
          attrs: {
            defer: true,
            src: base + (bundle ? crashFile : 'crash.js'),
            'data-version': commit,
          },
          injectTo: 'head-prepend',
        },
      ],
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: crashFile, source: crashJs });
      },
    },
    {
      name: 'dsb-version-json',
      apply: 'build',
      generateBundle(_options, bundle) {
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: buildVersionJson(commit, builtAt),
        });
        // Every built JS/CSS file, for the service worker to precache at install (D2): screens that
        // load on demand must still open offline even if they were never opened online.
        this.emitFile({
          type: 'asset',
          fileName: 'precache.json',
          source: JSON.stringify(
            [...new Set([crashFile, ...Object.keys(bundle)])]
              .filter((f) => /\.(js|css)$/.test(f) && !f.startsWith('reader/'))
              .sort(),
          ),
        });
      },
    },
  ],
});
