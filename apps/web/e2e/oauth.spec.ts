import { expect, test } from '@playwright/test';
import { pageAlert } from './helpers';

/**
 * The OAuth entry and landing points.
 *
 * The provider round trip itself cannot be exercised without real client credentials, and a
 * test that faked one would prove nothing. What is testable — and what was actually broken —
 * is the plumbing on either side of it: the sign-in page must only offer providers that are
 * configured, the start route must not forward an unknown provider name, and the landing
 * route must never leave a person on a raw error. The handoff exchange itself is unit-tested
 * in apps/api (oauth-handoff.spec.ts).
 */
test.describe('oauth plumbing', () => {
  test('shows a provider button only when a provider is configured', async ({ page }) => {
    await page.goto('/login');

    // The page asks the API which providers have credentials, so the answer depends on the
    // environment. The invariant that must hold in either case: the separator and the
    // buttons appear together, and a button always points at a provider the API knows.
    const separator = page.getByText('or continue with');
    const buttons = page.getByRole('link', { name: /^Continue with / });

    if (await separator.isVisible().catch(() => false)) {
      expect(await buttons.count()).toBeGreaterThan(0);
      for (const href of await buttons.evaluateAll((els) => els.map((el) => el.getAttribute('href')))) {
        expect(href).toMatch(/^\/api\/auth\/oauth\/(google|microsoft|github)$/);
      }
    } else {
      // Nothing configured here — and so no button that could only ever fail.
      await expect(buttons).toHaveCount(0);
    }
  });

  test('refuses to start a sign-in with an unknown provider', async ({ request }) => {
    const res = await request.get('/api/auth/oauth/pretend-provider', { maxRedirects: 0 });
    expect(res.status()).toBe(404);
  });

  test('a landing with no code ends on the sign-in page with a message', async ({ page }) => {
    await page.goto('/api/auth/oauth/complete');
    await expect(page).toHaveURL(/\/login\?error=/);
    await expect(pageAlert(page)).toContainText('incomplete');
  });

  test('a spent or invented code ends on the sign-in page with a message', async ({ page }) => {
    await page.goto('/api/auth/oauth/complete?code=this-code-was-never-issued-at-all');
    await expect(page).toHaveURL(/\/login\?error=/);
    await expect(pageAlert(page)).toContainText('already been used or expired');
  });
});
