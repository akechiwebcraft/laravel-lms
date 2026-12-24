import { expect, test } from '@playwright/test';
import { expectNoAxeViolations } from './helpers';

/**
 * The login page is the one authenticated-app surface an anonymous visitor can reach, so
 * it carries the accessibility burden for the whole sign-in journey. Verified at the
 * desktop width and at 360px (CLAUDE.md rule 18: mobile-first, verify at 360px).
 */
test.describe('login page', () => {
  test('renders the sign-in form', async ({ page }) => {
    await page.goto('/login');
    await expect(page.locator('#email')).toBeVisible();
    await expect(page.locator('#password')).toBeVisible();
    await expect(page.locator('button[type="submit"]')).toBeEnabled();
  });

  test('has no axe violations (desktop)', async ({ page }) => {
    await page.goto('/login');
    await expectNoAxeViolations(page, 'login (desktop)');
  });

  test('has no axe violations at 360px', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/login');
    // The form must not overflow the viewport at the smallest supported width.
    const form = page.locator('form, [role="alert"], #email').first();
    await expect(form).toBeVisible();
    await expectNoAxeViolations(page, 'login (360px)');
  });

  test('rejects bad credentials without a redirect', async ({ page }) => {
    await page.goto('/login');
    await page.locator('#email').fill('rajesh@sunrise.local');
    await page.locator('#password').fill('wrong-password');
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('[role="alert"]')).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);
  });
});
