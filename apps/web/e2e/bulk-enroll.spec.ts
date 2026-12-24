import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, login } from './helpers';

/**
 * Bulk enrolment (E8.4) end to end. An admin pastes a list of emails into the roster panel and
 * enrols them all in one call; the per-row result separates who was enrolled, who was already in,
 * and which addresses aren't members. The server-side outcome logic + RLS are proven in
 * apps/api/test/enrollment.int-spec.ts; this proves the paste form connects and reports honestly.
 */
test.describe('bulk enrolment', () => {
  test('an admin pastes emails and sees a per-row result, and the roster grows', async ({ page }) => {
    await login(page);
    const title = `Bulk E2E ${Date.now()}`;
    const cr = await page.request.post('/api/courses', {
      data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    const course = (await cr.json()) as { id: string };
    await page.request.post(`/api/courses/${course.id}/publish`);

    await page.goto(`/admin/courses/${course.id}`);
    const roster = page.getByRole('region', { name: 'Enrolled learners' });
    await expect(roster.getByText('No learners enrolled')).toBeVisible();

    // Open the disclosure and paste a real member + a well-formed non-member.
    await page.locator('summary:has-text("Enrol several at once")').click();
    const ghost = `ghost-${Date.now()}@sunrise.local`;
    await page.getByLabel('Email addresses').fill(`sana@sunrise.local\n${ghost}`);
    await page.getByRole('button', { name: 'Enrol 2' }).click();

    // The result splits the two outcomes and tallies them.
    await expect(page.getByText(/1 enrolled/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Enrolled (1)' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Not a member of this institute (1)' })).toBeVisible();
    await expect(page.getByText(ghost)).toBeVisible();

    await expectNoAxeViolations(page, 'bulk enrol result');

    // The roster itself refreshed with the new enrolment (0 → 1).
    await expect(roster.getByText('1 learner', { exact: false })).toBeVisible();
  });

  test('malformed addresses are filtered before anything is sent', async ({ page }) => {
    await login(page);
    const cr = await page.request.post('/api/courses', {
      data: { title: `Bulk skip ${Date.now()}`, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    const course = (await cr.json()) as { id: string };
    await page.request.post(`/api/courses/${course.id}/publish`);

    await page.goto(`/admin/courses/${course.id}`);
    await page.locator('summary:has-text("Enrol several at once")').click();
    await page.getByLabel('Email addresses').fill('notanemail');

    await expect(page.getByText(/1 entry skipped/)).toBeVisible();
    // Nothing valid to send → the enrol button stays disabled.
    await expect(page.getByRole('button', { name: 'Enrol all' })).toBeDisabled();
  });
});
