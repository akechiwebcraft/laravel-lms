import { expect, test } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout, pageAlert } from './helpers';

/**
 * The invitation admin screen — the other half of a flow whose redemption page shipped first.
 * Together with `invitation.spec.ts` this closes the loop entirely in the browser: an admin
 * sends one here, the invitee redeems it there, and nobody touches an API client.
 */
test.describe('invitation administration', () => {
  test('an admin sends an invitation and sees it pending, with a copyable link', async ({ page }) => {
    await login(page);
    await page.goto('/admin/invitations');

    await expect(page.getByRole('heading', { name: 'Invitations' })).toBeVisible();

    const email = `admin-invite-${Date.now()}@example.test`;
    await page.locator('#invite-email').fill(email);
    await expect(page.locator('#invite-email')).toHaveValue(email);
    await page.locator('#invite-role').selectOption({ label: 'Student' });
    await page.getByRole('button', { name: 'Send invitation' }).click();

    // The link is shown once so it can be passed on when mail is not configured.
    const link = page.getByTestId('invitation-link');
    await expect(link).toContainText(email);
    await expect(link.locator('code')).toContainText('/invite/');

    await expect(page.getByTestId('invitation-list').getByText(email)).toBeVisible();
    await expectNoAxeViolations(page, 'invitations');
  });

  test('a pending invitation can be withdrawn', async ({ page }) => {
    await login(page);
    await page.goto('/admin/invitations');

    const email = `admin-revoke-${Date.now()}@example.test`;
    await page.locator('#invite-email').fill(email);
    await expect(page.locator('#invite-email')).toHaveValue(email);
    await page.getByRole('button', { name: 'Send invitation' }).click();

    const list = page.getByTestId('invitation-list');
    await expect(list.getByText(email)).toBeVisible();

    await page.getByRole('button', { name: `Withdraw the invitation to ${email}` }).click();
    await expect(list.getByText(email)).toHaveCount(0);
  });

  test('inviting an address that is already a member is refused with a reason', async ({ page }) => {
    await login(page);
    await page.goto('/admin/invitations');

    // The seeded student is already in this institute.
    await page.locator('#invite-email').fill(TEST_STUDENT.email);
    await page.getByRole('button', { name: 'Send invitation' }).click();

    await expect(pageAlert(page)).toContainText('already a member');
  });

  test('a learner cannot reach the screen', async ({ page }) => {
    await login(page, TEST_STUDENT);
    await page.goto('/admin/invitations');
    await expect(page.getByRole('heading', { name: 'You cannot see invitations' })).toBeVisible();
    await logout(page);
  });

  test('the screen works at 360px', async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/admin/invitations');
    await expect(page.locator('#invite-email')).toBeVisible();
    await expectNoAxeViolations(page, 'invitations (360px)');
  });
});
