import { expect, test } from '@playwright/test';
import { API_URL, apiToken, expectNoAxeViolations, login, logout, pageAlert } from './helpers';
import { TEST_USER } from './helpers';

/**
 * Account security on /settings: password, second factor, devices.
 *
 * All three endpoints shipped in E2 with nothing calling them, so a user could not change their
 * own password or turn on the MFA the sign-in flow already supported.
 *
 * The password change is exercised against a throwaway account created through an invitation —
 * changing a seeded user's password would break every other spec in the suite.
 */
test.describe('account security', () => {
  test('the panel shows this device and the MFA state', async ({ page }) => {
    await login(page);
    await page.goto('/settings');

    await expect(page.getByRole('heading', { name: 'Security' })).toBeVisible();
    await expect(page.getByTestId('session-list')).toBeVisible();
    await expect(page.getByText('This device')).toBeVisible();
    // The seeded admin has no second factor, and the copy says what that means.
    await expect(page.getByText('Anyone with your password can sign in as you.')).toBeVisible();

    await expectNoAxeViolations(page, 'settings security');
  });

  test('enrolling in two-step verification returns a secret and recovery codes', async ({ page }) => {
    await login(page);
    await page.goto('/settings');

    await page.getByRole('button', { name: 'Turn on' }).click();

    // The secret is shown to type into an authenticator; the recovery codes appear once.
    await expect(page.getByTestId('mfa-secret')).toBeVisible();
    const codes = page.getByTestId('recovery-codes').getByRole('listitem');
    await expect(codes).toHaveCount(8);

    // A wrong code must not enable anything.
    await page.locator('#mfa-code').fill('000000');
    await page.getByRole('button', { name: 'Confirm' }).click();
    await expect(pageAlert(page)).toBeVisible();

    await expectNoAxeViolations(page, 'mfa enrolment');
  });

  test('a mismatched confirmation is caught before the request', async ({ page }) => {
    await login(page);
    await page.goto('/settings');

    await page.locator('#current-password').fill(TEST_USER.password);
    await page.locator('#new-password').fill('a-brand-new-password');
    await page.locator('#confirm-new-password').fill('a-different-password');
    await expect(page.locator('#confirm-new-password')).toHaveValue('a-different-password');
    await page.getByRole('button', { name: 'Change password' }).click();

    await expect(page.getByText('Those passwords do not match')).toBeVisible();
  });

  test('a wrong current password is refused with the API’s own message', async ({ page }) => {
    await login(page);
    await page.goto('/settings');

    await page.locator('#current-password').fill('definitely-not-my-password');
    await page.locator('#new-password').fill('a-brand-new-password');
    await page.locator('#confirm-new-password').fill('a-brand-new-password');
    await page.getByRole('button', { name: 'Change password' }).click();

    // Not "Unauthorized": the BFF passes problem+json's `title` through.
    await expect(page.getByText('Current password is incorrect')).toBeVisible();
  });

  test('a new member changes their own password and can sign in again with it', async ({ page, request }) => {
    // Throwaway account, so no other spec's credentials are touched.
    const token = await apiToken(request);
    const email = `security-${Date.now()}@example.test`;
    const first = 'FirstPassword!2026';
    const second = 'SecondPassword!2026';

    const created = await request.post(`${API_URL}/v1/invitations`, {
      headers: { authorization: `Bearer ${token}` },
      data: { email, roleKey: 'student' },
    });
    const { data } = (await created.json()) as { data: { token: string } };

    await page.goto(`/invite/${data.token}`);
    await page.locator('#name').fill('Security Probe');
    await page.locator('#password').fill(first);
    await page.locator('#confirm').fill(first);
    await page.getByRole('button', { name: 'Accept invitation' }).click();
    await page.waitForURL('**/dashboard');

    await page.goto('/settings');
    await page.locator('#current-password').fill(first);
    await page.locator('#new-password').fill(second);
    await page.locator('#confirm-new-password').fill(second);
    await page.getByRole('button', { name: 'Change password' }).click();
    await expect(page.getByText('Password changed')).toBeVisible();

    // This session survives the change — that is the fix to what the service used to do.
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/dashboard$/);

    // And the new password is the one that works.
    await logout(page);
    await page.goto('/login');
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(first);
    await page.locator('button[type="submit"]').click();
    await expect(pageAlert(page)).toBeVisible();

    await page.locator('#password').fill(second);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL('**/dashboard');
  });
});
