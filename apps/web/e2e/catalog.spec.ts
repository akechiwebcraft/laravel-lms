import { expect, test } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout } from './helpers';

/**
 * The course catalog (E8.8) end to end, across two roles: staff publish a course and open it for
 * self-enrolment; a learner finds it in the catalog and joins it with one button — no invite code
 * and nobody enrolling them by email, which until now were the only two doors.
 *
 * The rules that decide *which* courses are listed and joinable are proven against a real
 * database in apps/api/test/catalog.int-spec.ts. What this proves is that the two UIs connect and
 * that the closed case is honest rather than a button that 400s.
 */
test.describe('course catalog', () => {
  test('a learner browses the catalog and joins an open course', async ({ page }) => {
    await login(page);
    const stamp = Date.now();
    const open = `Catalog Open ${stamp}`;
    const closed = `Catalog Closed ${stamp}`;

    for (const [title, selfEnrolment] of [
      [open, true],
      [closed, false],
    ] as const) {
      const res = await page.request.post('/api/courses', {
        data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR', selfEnrolment },
      });
      const course = (await res.json()) as { id: string };
      await page.request.post(`/api/courses/${course.id}/publish`);
    }

    await logout(page);
    await login(page, TEST_STUDENT);

    // Search rather than paging: the demo institute accumulates courses, and a catalog test that
    // depends on being on page 1 fails later for a reason that has nothing to do with the catalog.
    await page.goto(`/courses?q=Catalog+Open+${stamp}`);
    await expect(page.getByRole('heading', { name: 'Course catalog' })).toBeVisible();
    await expectNoAxeViolations(page, 'course catalog');

    await page.getByRole('link', { name: new RegExp(open) }).click();
    await expect(page.getByRole('heading', { name: open, level: 1 })).toBeVisible();
    await expectNoAxeViolations(page, 'catalog course page');

    await page.getByRole('button', { name: 'Join this course' }).click();

    // Joining lands the learner in the player, not back on the catalog page.
    await expect(page).toHaveURL(/\/learn\/courses\//);
    await expect(page.getByRole('heading', { name: open })).toBeVisible();

    // …and the course now shows as enrolled rather than joinable.
    await page.goto(`/courses?q=Catalog+Open+${stamp}`);
    await expect(page.getByText('Enrolled').first()).toBeVisible();
  });

  test('a published course that is not open says so instead of offering a dead button', async ({ page }) => {
    await login(page);
    const title = `Catalog Closed Only ${Date.now()}`;
    const res = await page.request.post('/api/courses', {
      data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR', selfEnrolment: false },
    });
    const course = (await res.json()) as { id: string };
    await page.request.post(`/api/courses/${course.id}/publish`);

    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto(`/courses/${course.id}`);

    await expect(page.getByText(/not open to join/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Join this course' })).toHaveCount(0);
  });

  test('the catalog is filterable from the URL and says so when nothing matches', async ({ page }) => {
    await login(page, TEST_STUDENT);
    await page.goto(`/courses?q=zzz-no-such-course-${Date.now()}`);
    await expect(page.getByText('No course matches those filters.')).toBeVisible();
    await page.getByRole('link', { name: 'Clear filters' }).click();
    await expect(page).toHaveURL(/\/courses$/);
  });
});
