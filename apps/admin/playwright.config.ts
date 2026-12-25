import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  // Deliberately zero, including on CI. These specs cover the money path; a
  // retry would convert an intermittent financial-path defect into a green
  // run and hide it. Diagnose failures from the trace instead of re-running.
  retries: 0,
  // These specs check what the app does; speed has its own test (phase6-performance). On GitHub a page heading once
  // needed more than Playwright's usual 5 s (design-d3, 24 Dec): 15 s tells a slow page from a stuck one.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://localhost:4173',
    // Specs were written for per-unit cost entry; the app now starts new bill rows on Total (owner, 13 Nov).
    storageState: 'e2e/storage-state.json',
    // Without these a CI-only intermittent failure leaves nothing to diagnose,
    // which is exactly how the pos.spec.ts money-path failure went unexplained
    // across several runs.
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'pnpm run preview -- --port 4173',
    port: 4173,
    reuseExistingServer: !process.env.CI,
  },
});
