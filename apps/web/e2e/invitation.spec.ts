import { expect, test } from '@playwright/test';
import { API_URL, apiToken, expectNoAxeViolations } from './helpers';

/**
 * User-invitation redemption, end to end.
 *
 * The API could mint invitations long before this landed, but there was no page to redeem
 * them on — the token in the email led nowhere. This proves the round trip: an admin
 * creates an invitation, the invitee opens the link, sets a password, and lands in the app
 * signed in, with no administrator touching the account again.
 */
test.describe('invitation acceptance', () => {
  test('a new person accepts, signs up and lands in the app', async ({ page, request }) => {
    const token = await apiToken(request);
    const email = `invitee-${Date.now()}@example.test`;

    const created = await request.post(`${API_URL}/v1/invitations`, {
      headers: { authorization: `Bearer ${token}` },
      data: { email, roleKey: 'student' },
    });
    expect(created.ok(), `invitation create failed: ${created.status()}`).toBe(true);
    const { data } = (await created.json()) as { data: { token: string } };

    await page.goto(`/invite/${data.token}`);

    // The page names the institute and the address being joined — an unlabelled password
    // form is not something anyone should be asked to trust.
    await expect(page.getByRole('heading', { name: /Join / })).toBeVisible();
    await expect(page.getByText(email, { exact: false })).toBeVisible();
    await expectNoAxeViolations(page, 'invitation acceptance');

    await page.locator('#name').fill('Invited Person');
    await page.locator('#password').fill('Akechi!2026-new');
    await page.locator('#confirm').fill('Akechi!2026-new');
    await page.getByRole('button', { name: 'Accept invitation' }).click();

    await page.waitForURL('**/dashboard');
    // Signed in as the invitee, not as the admin who sent it.
    await expect(page.getByRole('button', { name: /Invited Person/ })).toBeVisible();
  });

  test('a spent invitation cannot be replayed', async ({ page, request }) => {
    const token = await apiToken(request);
    const email = `invitee-replay-${Date.now()}@example.test`;

    const created = await request.post(`${API_URL}/v1/invitations`, {
      headers: { authorization: `Bearer ${token}` },
      data: { email, roleKey: 'student' },
    });
    const { data } = (await created.json()) as { data: { token: string } };

    await page.goto(`/invite/${data.token}`);
    await page.locator('#name').fill('Replay Person');
    await page.locator('#password').fill('Akechi!2026-new');
    await page.locator('#confirm').fill('Akechi!2026-new');
    await page.getByRole('button', { name: 'Accept invitation' }).click();
    await page.waitForURL('**/dashboard');

    // Same link, second time: the invitation is spent and the page must not offer the form.
    await page.goto(`/invite/${data.token}`);
    await expect(page.getByRole('heading', { name: 'This invitation is no longer valid' })).toBeVisible();
    await expect(page.locator('#password')).toHaveCount(0);
  });

  test('an invented token gets the dead end, not a form', async ({ page }) => {
    await page.goto('/invite/this-token-was-never-issued-anywhere');
    await expect(page.getByRole('heading', { name: 'This invitation is no longer valid' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to sign in' })).toBeVisible();
    await expectNoAxeViolations(page, 'invitation (invalid token)');
  });

  test('the acceptance form works at 360px', async ({ page, request }) => {
    const token = await apiToken(request);
    const created = await request.post(`${API_URL}/v1/invitations`, {
      headers: { authorization: `Bearer ${token}` },
      data: { email: `invitee-mobile-${Date.now()}@example.test`, roleKey: 'student' },
    });
    const { data } = (await created.json()) as { data: { token: string } };

    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto(`/invite/${data.token}`);
    await expect(page.locator('#name')).toBeVisible();
    await expectNoAxeViolations(page, 'invitation acceptance (360px)');
  });
});
