// Bundle ceiling for apps/admin (plan §12: "admin bundle < 250KB gz"; raised to 260 KiB on 24 Oct 2026 for
// offline items + offline bill edit/void, decision recorded in docs/STATE.md, ratified by builder lead 24 Oct).
//
// The shop runs on throttled mobile data, so this is a real constraint rather
// than hygiene. D2 (26 Oct 2026): rarely used screens load on demand, so two
// numbers are gated (decision in docs/STATE.md):
//   initial — the gzipped JS/CSS that index.html loads before the first screen
//             (entry script, modulepreloads, stylesheets): <= 260 KiB, the
//             ratified ceiling, now applied to what blocks the first paint;
//   total   — every emitted JS/CSS file, which the service worker also
//             downloads once at install (dist/precache.json): <= 450 KiB (300 → 310 → 330 on 9 Nov 2026: on-demand online-shop/orders screens and the workScreens split; 330 → 360 on 4 Dec 2026 for the on-demand Quick Bill / Calculator / Price Desk screens; the initial gate was LOWERED to 220 KiB the same day; 360 → 380 on 6 Dec 2026 for the on-demand GSTR-1 / unit-price / cost-change code (initial gate unchanged); 380 → 390 on 19 Dec 2026 for the on-demand Stock close screen and AI drafts work (initial gate unchanged); 390 → 400 on 22 Dec 2026 for the on-demand search results, item sheet and Items list (initial gate unchanged); 400 → 420 on 23 Dec 2026, owner's decision after the unused library parts were left out (initial gate unchanged); 420 → 440 on 25 Dec 2026 for carton sizes, billing groups and the Stock Manager (initial gate unchanged)).
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const assets = join(root, 'apps', 'admin', 'dist', 'assets');
const LIMIT = 222 * 1024; // 220 → 222 on 30 Dec 2026: crash.js (0115), the first script of all; initial, 220 KiB (lowered from 260 on 9 Nov 2026 after Inventory/Suppliers moved to the workScreens chunk)
const TOTAL_LIMIT = 452 * 1024; // 450 → 452 on 30 Dec 2026: the same (0115); every JS/CSS file (precached at install); 440 → 450 on 26 Dec 2026 (Read now, 0112)

if (!existsSync(assets)) {
  console.error(`check-bundle-size: ${assets} does not exist — run the build first.`);
  process.exit(1);
}

const html = readFileSync(join(root, 'apps', 'admin', 'dist', 'index.html'), 'utf8');
const initialNames = new Set(
  [...html.matchAll(/(?:src|href)="[^"]*\/assets\/([^"/]+\.(?:js|css))"/g)].map((m) => m[1]),
);
if (![...initialNames].some((n) => n.endsWith('.js'))) {
  console.error('check-bundle-size: no entry script found in dist/index.html.');
  process.exit(1);
}

let total = 0;
let initial = 0;
const rows = [];
for (const name of readdirSync(assets)) {
  if (!['.js', '.css'].includes(extname(name))) continue;
  const size = gzipSync(readFileSync(join(assets, name))).length;
  rows.push([name, size]);
  total += size;
  if (initialNames.has(name)) initial += size;
}

// The service worker precaches exactly what precache.json lists; it must be every JS/CSS file built,
// and every asset index.html loads must exist (a missing one would be counted as 0 bytes).
const built = rows.map(([name]) => `assets/${name}`).sort();
const precachePath = join(root, 'apps', 'admin', 'dist', 'precache.json');
const listed = existsSync(precachePath) ? JSON.parse(readFileSync(precachePath, 'utf8')) : [];
if (!Array.isArray(listed) || listed.length === 0) {
  console.error('check-bundle-size: dist/precache.json is missing or empty.');
  process.exit(1);
}
if (JSON.stringify([...listed].sort()) !== JSON.stringify(built)) {
  console.error(
    `check-bundle-size: dist/precache.json does not match the built JS/CSS files.\n  listed: ${listed.join(', ')}\n  built:  ${built.join(', ')}`,
  );
  process.exit(1);
}
const rowNames = new Set(rows.map(([name]) => name));
for (const name of initialNames)
  if (!rowNames.has(name)) {
    console.error(`check-bundle-size: index.html references assets/${name}, which is not built.`);
    process.exit(1);
  }

rows.sort((a, b) => b[1] - a[1]);
for (const [name, size] of rows) {
  const tag = initialNames.has(name) ? 'initial' : 'on demand';
  console.log(`  ${String(Math.round(size / 1024)).padStart(5)} KB gz  ${tag.padEnd(9)}  ${name}`);
}

const kb = (n) => (n / 1024).toFixed(1);
console.log(
  `\ninitial ${kb(initial)} KB gz of ${LIMIT / 1024} KB ceiling (${Math.round((initial / LIMIT) * 100)}%)`,
);
console.log(
  `total   ${kb(total)} KB gz of ${TOTAL_LIMIT / 1024} KB ceiling (${Math.round((total / TOTAL_LIMIT) * 100)}%)`,
);

if (initial > LIMIT) {
  console.error('check-bundle-size: FAIL — the first-load bundle exceeds the plan §12 ceiling.');
  process.exit(1);
}
if (total > TOTAL_LIMIT) {
  console.error('check-bundle-size: FAIL — all JS/CSS together exceed the total ceiling.');
  process.exit(1);
}

console.log('check-bundle-size: PASS');
