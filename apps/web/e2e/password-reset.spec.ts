import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, pageAlert } from './helpers';

/**
 * Password recovery, end to end through the BFF.
 *
 * The reason this suite exists: the login page linked to /forgot-password for weeks while
 * no such route existed, so the one recovery path in the product was a 404. The first test
 * is that link, followed.
 */
test.describe('password recovery', () => {
  test('the sign-in page links to a page that exists', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  });

  test('confirms without revealing whether the address has an account', async ({ page }) => {
    await page.goto('/forgot-password');
    // An address that certainly has no account — the confirmation must not say so.
    await page.locator('#email').fill('nobody-at-all@example.invalid');
    await page.getByRole('button', { name: 'Send reset link' }).click();

    const status = page.getByRole('status');
    await expect(status).toBeVisible();
    await expect(status).toContainText('If nobody-at-all@example.invalid has an account');
    await expect(pageAlert(page)).toHaveCount(0);
  });

  test('has no axe violations, desktop and at 360px', async ({ page }) => {
    await page.goto('/forgot-password');
    await expectNoAxeViolations(page, 'forgot-password (desktop)');

    await page.setViewportSize({ width: 360, height: 780 });
    await page.reload();
    await expect(page.locator('#email')).toBeVisible();
    await expectNoAxeViolations(page, 'forgot-password (360px)');
  });

  test('a reset link with no token says so instead of failing silently', async ({ page }) => {
    await page.goto('/reset-password');
    await expect(pageAlert(page)).toContainText('incomplete');
    await expect(page.getByRole('link', { name: 'Request a new link' })).toBeVisible();
    await expectNoAxeViolations(page, 'reset-password (no token)');
  });

  test('rejects a token the server has never issued', async ({ page }) => {
    await page.goto('/reset-password?token=not-a-real-token-but-long-enough');
    await page.locator('#password').fill('a-brand-new-password');
    await page.locator('#confirm').fill('a-brand-new-password');
    await page.getByRole('button', { name: 'Reset password' }).click();

    await expect(pageAlert(page)).toContainText('invalid or has expired');
    await expect(page).toHaveURL(/\/reset-password/);
  });

  test('catches a mismatched confirmation before calling the server', async ({ page }) => {
    await page.goto('/reset-password?token=not-a-real-token-but-long-enough');
    await page.locator('#password').fill('a-brand-new-password');
    await page.locator('#confirm').fill('a-different-password');
    await page.getByRole('button', { name: 'Reset password' }).click();

    await expect(pageAlert(page)).toContainText('do not match');
  });

  test('the whole page is usable at 360px with a token', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/reset-password?token=not-a-real-token-but-long-enough');
    await expect(page.locator('#password')).toBeVisible();
    await expect(page.locator('#confirm')).toBeVisible();
    await expectNoAxeViolations(page, 'reset-password (360px)');
  });
});
