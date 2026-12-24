import { expect, test, type Page } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, fixture, login, logout } from './helpers';

/**
 * Enrolment (E8.1) end to end, across two roles: an admin publishes a course and enrols a
 * learner by email, then that learner signs in and finds the course on "My courses".
 *
 * This is the first test that proves a student-facing surface exists at all.
 */
async function createPublishedCourse(page: Page, title: string): Promise<string> {
  // Both calls go through `fixture`, and the *create* is the one that matters.
  //
  // The publish was already asserted; the create was not, and the asymmetry is what made a whole
  // afternoon confusing. When the tenant reached its 250-course plan limit the create started
  // returning 403, `course.id` became `undefined`, and every spec in this file failed somewhere
  // further downstream — one of them on "Could not load this course", which is a true statement
  // about a course that was never made and says nothing about enrolment. See `fixture` in helpers.
  const course = await fixture<{ id: string }>(
    await page.request.post('/api/courses', {
      data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    }),
    `create course "${title}"`,
  );
  // Draft → publish, so the course is enrollable (the API refuses otherwise).
  await fixture(await page.request.post(`/api/courses/${course.id}/publish`), 'publish course');
  return course.id;
}

test.describe('course enrolment', () => {
  test('admin enrols a learner, who then sees the course under My courses', async ({ page }) => {
    await login(page);
    const title = `Enrol E2E ${Date.now()}`;
    const courseId = await createPublishedCourse(page, title);

    await page.goto(`/admin/courses/${courseId}`);
    await expect(page.getByRole('heading', { name: 'Enrolled learners' })).toBeVisible();
    await expect(page.getByText('No learners enrolled')).toBeVisible();

    // Enrol the seeded student by email.
    await page.getByLabel('Learner email address').fill(TEST_STUDENT.email);
    await page.getByRole('button', { name: 'Enrol' }).click();
    await expect(page.getByRole('cell', { name: TEST_STUDENT.email })).toBeVisible();

    // The learner signs in and finds the course.
    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto('/learn');
    await expect(page.getByRole('heading', { name: 'My courses', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: title, level: 2 })).toBeVisible();
  });

  test('enrolling an unknown email is refused with a clear message', async ({ page }) => {
    await login(page);
    const courseId = await createPublishedCourse(page, `Enrol Reject ${Date.now()}`);

    await page.goto(`/admin/courses/${courseId}`);
    await page.getByLabel('Learner email address').fill(`nobody-${Date.now()}@elsewhere.test`);
    await page.getByRole('button', { name: 'Enrol' }).click();

    // Scope to the roster region: Next renders its own always-present role="alert"
    // route announcer, which an unscoped getByRole('alert') would match first.
    const roster = page.getByRole('region', { name: 'Enrolled learners' });
    await expect(roster.getByRole('alert')).toContainText(/no active member/i);
  });

  test('a learner opens an enrolled course and completes a lesson (E9.1)', async ({ page }) => {
    await login(page);
    const title = `Player E2E ${Date.now()}`;

    // Build a course with one lesson, publish it, and enrol the student — all via the API.
    // Every step through `fixture`, so a refusal names itself instead of surfacing as a missing
    // heading five lines down.
    const course = await fixture<{ id: string }>(
      await page.request.post('/api/courses', {
        data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
      }),
      'create course',
    );
    const courseModule = (
      await fixture<{ data: { id: string } }>(
        await page.request.post(`/api/structure/courses/${course.id}/modules`, {
          data: { title: 'Module 1' },
        }),
        'add module',
      )
    ).data;
    const unit = (
      await fixture<{ data: { id: string } }>(
        await page.request.post(`/api/structure/modules/${courseModule.id}/units`, {
          data: { title: 'Unit 1' },
        }),
        'add unit',
      )
    ).data;
    await fixture(
      await page.request.post(`/api/structure/units/${unit.id}/lessons`, {
        data: { title: 'Welcome', kind: 'TEXT' },
      }),
      'add lesson',
    );
    await fixture(await page.request.post(`/api/courses/${course.id}/publish`), 'publish course');
    await fixture(
      await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
        data: { email: TEST_STUDENT.email },
      }),
      'enrol the learner',
    );

    // The learner signs in, opens the course, and completes the lesson.
    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto('/learn');
    await page.getByRole('link', { name: new RegExp(title) }).click();

    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    const bar = page.getByRole('progressbar', { name: 'Course progress' });
    await expect(bar).toHaveAttribute('aria-valuenow', '0');

    await page.getByRole('button', { name: 'Mark complete' }).click();
    await expect(page.getByRole('button', { name: 'Completed' })).toBeVisible();
    await expect(bar).toHaveAttribute('aria-valuenow', '100');
  });

  test('finishing every lesson marks the enrolment complete for learner and staff (E8)', async ({ page }) => {
    await login(page);
    const title = `Complete E2E ${Date.now()}`;

    // A one-lesson course, published, with the student enrolled — all via the API.
    const course = await fixture<{ id: string }>(
      await page.request.post('/api/courses', {
        data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
      }),
      'create course',
    );
    const courseModule = (
      await fixture<{ data: { id: string } }>(
        await page.request.post(`/api/structure/courses/${course.id}/modules`, {
          data: { title: 'Module 1' },
        }),
        'add module',
      )
    ).data;
    const unit = (
      await fixture<{ data: { id: string } }>(
        await page.request.post(`/api/structure/modules/${courseModule.id}/units`, {
          data: { title: 'Unit 1' },
        }),
        'add unit',
      )
    ).data;
    await fixture(
      await page.request.post(`/api/structure/units/${unit.id}/lessons`, {
        data: { title: 'Only lesson', kind: 'TEXT' },
      }),
      'add lesson',
    );
    await fixture(await page.request.post(`/api/courses/${course.id}/publish`), 'publish course');
    await fixture(
      await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
        data: { email: TEST_STUDENT.email },
      }),
      'enrol the learner',
    );

    // The learner completes the only lesson → the course view shows the completion banner.
    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto(`/learn/courses/${course.id}`);
    await page.getByRole('button', { name: 'Mark complete' }).click();
    await expect(page.getByText(/Course complete/i)).toBeVisible();
    await expectNoAxeViolations(page, 'completed course view');

    // My courses shows a Completed badge for that course.
    await page.goto('/learn');
    const card = page.getByRole('listitem').filter({ hasText: title });
    await expect(card.getByText('Completed', { exact: false })).toBeVisible();

    // And the staff roster reports the learner as Completed (derived, not set by hand).
    await logout(page);
    await login(page);
    await page.goto(`/admin/courses/${course.id}`);
    const roster = page.getByRole('region', { name: 'Enrolled learners' });
    await expect(roster.getByRole('cell', { name: 'Completed' })).toBeVisible();
  });

  test('a non-enrolled learner is refused the course view', async ({ page }) => {
    // Create + publish a course but do NOT enrol the student.
    await login(page);
    // This is the test the unasserted create hurt most: with no course, the learner opened
    // `/learn/courses/undefined` and got "Could not load this course", which reads as a broken
    // player rather than a refused fixture.
    const course = await fixture<{ id: string }>(
      await page.request.post('/api/courses', {
        data: { title: `NoEnrol ${Date.now()}`, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
      }),
      'create course',
    );
    await fixture(await page.request.post(`/api/courses/${course.id}/publish`), 'publish course');

    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto(`/learn/courses/${course.id}`);
    await expect(page.getByText('You are not enrolled in this course')).toBeVisible();
  });

  test('My courses is axe-clean for a learner (desktop + 360px)', async ({ page }) => {
    await login(page, TEST_STUDENT);
    await page.goto('/learn');
    await expect(page.getByRole('heading', { name: 'My courses', level: 1 })).toBeVisible();
    await expectNoAxeViolations(page, 'my courses (desktop)');

    await page.setViewportSize({ width: 360, height: 780 });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'My courses', level: 1 })).toBeVisible();
    await expectNoAxeViolations(page, 'my courses (360px)');
  });
});
