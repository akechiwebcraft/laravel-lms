import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright config for the web BFF.
 *
 * The suite drives a REAL browser against a running web app, which in turn talks to a
 * running API (see docs/12-PROGRESS-TRACKER.md, E5). It is the automated form of the
 * manual login round-trip: cookie is httpOnly, tokens never reach client JS, protected
 * routes bounce to /login. It also runs axe (WCAG 2.2 AA) on every rendered page — a
 * violation fails CI (CLAUDE.md rule 15).
 *
 * Ports: web defaults to 3001, API to 4100 for this session. Override with E2E_BASE_URL.
 * When E2E_REUSE_SERVER is unset the config boots `next dev` itself; the API must already
 * be reachable at API_URL (the BFF reads it). In CI both services are started by the
 * pipeline and E2E_REUSE_SERVER=1 is passed.
 */
const BASE_URL = process.env.E2E_BASE_URL ?? 'http://localhost:3001';
const PORT = new URL(BASE_URL).port || '3001';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  timeout: 30_000,
  expect: { timeout: 10_000 },

  use: {
    baseURL: BASE_URL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },

  /*
   * Three engines, not one.
   *
   * The suite ran on Chromium alone, which meant Safari and every iOS browser — all of which are
   * WebKit, by App Store rule — were entirely unverified. That is the engine where flex/grid
   * differences, `<input type="date">` and sticky positioning actually diverge, so "it works" was
   * a claim about roughly the share of users who run Chrome.
   *
   * `webkit-small` is the same engine at **320px**, the narrowest width the product claims to
   * support. 360px was the only width under test, and the gap between the two is where a control
   * that fits at 360 wraps its label onto a second line and pushes a row over.
   */
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
    {
      name: 'webkit-small',
      use: { ...devices['Desktop Safari'], viewport: { width: 320, height: 720 } },
    },
  ],

  // Start the web app unless we're pointed at an already-running one. The API is a
  // separate process (it needs the DB); the BFF reaches it via API_URL.
  webServer: process.env.E2E_REUSE_SERVER
    ? undefined
    : {
        command: `next dev --port ${PORT}`,
        url: BASE_URL,
        reuseExistingServer: true,
        timeout: 120_000,
      },
});
