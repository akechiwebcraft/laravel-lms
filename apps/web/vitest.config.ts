import { defineConfig } from 'vitest/config';

/**
 * Unit tests only. The Playwright suite under `e2e/` uses `@playwright/test` and is run
 * by `pnpm test:e2e` (a real browser), so it must be excluded here — otherwise vitest
 * tries to execute `test.describe()` from a different test runner and fails to collect.
 */
export default defineConfig({
  test: {
    include: ['src/**/*.spec.ts'],
    exclude: ['**/node_modules/**', 'e2e/**', '.next/**'],
    environment: 'node',
    globals: true,
  },
});
