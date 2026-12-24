import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, login, TEST_USER } from './helpers';

/**
 * End-to-end auth journey through the BFF. This is the automated form of the manual
 * round-trip in docs/12-PROGRESS-TRACKER.md: the browser only ever holds an httpOnly
 * session cookie, tokens never reach client JS (CLAUDE.md rule 4), and protected routes
 * are gated by middleware, not by the client.
 */
test.describe('authenticated journey', () => {
  test('unauthenticated /dashboard bounces to /login', async ({ page }) => {
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });

  test('login lands on the dashboard', async ({ page }) => {
    await login(page);
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test('session token is never exposed to client JS', async ({ page }) => {
    await login(page);

    // The session cookie must be httpOnly — invisible to document.cookie…
    const clientCookies = await page.evaluate(() => document.cookie);
    expect(clientCookies).not.toContain('akechi_session');

    // …but present and flagged httpOnly in the browser's cookie jar.
    const jar = await page.context().cookies();
    const session = jar.find((c) => c.name === 'akechi_session');
    expect(session, 'akechi_session cookie should be set').toBeTruthy();
    expect(session?.httpOnly, 'session cookie must be httpOnly').toBe(true);
  });

  test('dashboard has no axe violations (desktop + 360px)', async ({ page }) => {
    await login(page);
    await expectNoAxeViolations(page, 'dashboard (desktop)');

    await page.setViewportSize({ width: 360, height: 780 });
    await page.reload();
    await page.waitForURL('**/dashboard');
    await expectNoAxeViolations(page, 'dashboard (360px)');
  });

  test('the signed-in user is reflected in the shell', async ({ page }) => {
    await login(page);
    // The user-menu button shows initials ("RK") but carries the full name as its
    // accessible name — that is the contract screen-reader users depend on.
    await expect(page.getByRole('button', { name: TEST_USER.name })).toBeVisible();
  });
});
