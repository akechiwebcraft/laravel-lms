import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, pageAlert } from './helpers';

/**
 * The sign-up page (FR-IDN-1, ADR 0016) is the second anonymous-visitor surface, alongside
 * login. Verified at desktop and at 360px (CLAUDE.md rule 18).
 */
test.describe('signup page', () => {
  test('renders the sign-up form', async ({ page }) => {
    await page.goto('/signup');
    await expect(page.locator('#name')).toBeVisible();
    await expect(page.locator('#email')).toBeVisible();
    await expect(page.locator('#password')).toBeVisible();
    await expect(page.locator('#confirm')).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeVisible();
  });

  test('has no axe violations (desktop)', async ({ page }) => {
    await page.goto('/signup');
    await expectNoAxeViolations(page, 'signup (desktop)');
  });

  test('has no axe violations at 360px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/signup');
    const form = page.locator('form, [role="status"], #name').first();
    await expect(form).toBeVisible();
    await expectNoAxeViolations(page, 'signup (360px)');
  });

  test('rejects a mismatched password confirmation before any request', async ({ page }) => {
    await page.goto('/signup');
    await page.locator('#name').fill('New Learner');
    await page.locator('#email').fill(`mismatch-${Date.now()}@example.com`);
    await page.locator('#password').fill('correcthorsebattery');
    await page.locator('#confirm').fill('doesnotmatch');
    await page.locator('button[type="submit"]').click();
    await expect(pageAlert(page)).toBeVisible();
    await expect(page).toHaveURL(/\/signup$/);
  });

  test('links back to sign-in, and sign-in links to sign-up', async ({ page }) => {
    await page.goto('/signup');
    await page.getByRole('link', { name: /sign in/i }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.getByRole('link', { name: /sign up/i }).click();
    await expect(page).toHaveURL(/\/signup$/);
  });

  /**
   * A fresh email, submitted once. Not asserted against one specific outcome: the seeded demo
   * tenant's plan has a finite seat quota that other suites (invitations, invites) also spend,
   * so a hard "lands on /dashboard" expectation would flake once the plan fills up. Success has
   * two legitimate shapes — an immediate session (navigates to `/dashboard`) or "account
   * created, sign in to continue" (stays on `/signup`, renders its own `role="status"` panel) —
   * so the wait accepts either, and only a lingering `role="alert"` counts as a failure.
   */
  test('a valid submission signs in or asks to sign in — never a server-side error', async ({ page }) => {
    await page.goto('/signup');
    await page.locator('#name').fill('New Learner');
    await page.locator('#email').fill(`signup-${Date.now()}@example.com`);
    await page.locator('#password').fill('correcthorsebattery');
    await page.locator('#confirm').fill('correcthorsebattery');
    await page.locator('button[type="submit"]').click();

    await page.waitForFunction(
      () => window.location.pathname !== '/signup' || document.querySelector('[role="status"]') !== null,
      undefined,
      { timeout: 10_000 },
    );

    await expect(pageAlert(page)).toHaveCount(0);
  });
});
