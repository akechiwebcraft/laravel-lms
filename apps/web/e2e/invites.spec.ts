import { expect, test } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout } from './helpers';

/**
 * Invite-code self-enrolment (E8.3) end to end, across two roles. An admin generates an invite
 * code for a published course; a learner redeems it on "My courses" and the course appears —
 * without the admin ever adding them by email. The validity rules (expiry, cap, revoke) are
 * proven against RLS in apps/api/test/invite.int-spec.ts; this proves the two UIs connect.
 */
test.describe('invite-code self-enrolment', () => {
  test('admin generates a code, a learner redeems it and joins the course', async ({ page }) => {
    await login(page);
    const title = `Invite E2E ${Date.now()}`;
    const cr = await page.request.post('/api/courses', {
      data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    const course = (await cr.json()) as { id: string };
    await page.request.post(`/api/courses/${course.id}/publish`);

    await page.goto(`/admin/courses/${course.id}`);
    const invites = page.getByRole('region', { name: 'Invite codes' });
    await expect(page.getByRole('heading', { name: 'Invite codes' })).toBeVisible();
    await expect(invites.getByText('No invite codes yet.', { exact: false })).toBeVisible();

    await invites.getByRole('button', { name: 'Generate code' }).click();
    const codeEl = invites.locator('code').first();
    await expect(codeEl).toBeVisible();
    const code = ((await codeEl.textContent()) ?? '').trim();
    expect(code).toMatch(/^[A-Z2-9]{8}$/);

    await expectNoAxeViolations(page, 'invite codes panel');

    // The learner signs in, redeems the code, and finds the course.
    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto('/learn');
    await page.getByLabel('Have an invite code?').fill(code);
    await page.getByRole('button', { name: 'Join course' }).click();

    await expect(page.getByRole('heading', { name: title, level: 2 })).toBeVisible();
  });

  test('a wrong code is refused with a clear message', async ({ page }) => {
    await login(page, TEST_STUDENT);
    await page.goto('/learn');
    await page.getByLabel('Have an invite code?').fill('ZZZZ9999');
    await page.getByRole('button', { name: 'Join course' }).click();
    await expect(page.getByText(/didn't work|not valid/i)).toBeVisible();
  });
});
