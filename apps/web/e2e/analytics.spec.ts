import { expect, test } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout } from './helpers';

/**
 * Course progress analytics (E7) end to end. An admin builds a one-lesson course and enrols a
 * learner; the learner completes the lesson; the admin's course page then shows the analytics panel
 * reflecting that real completion. The RBAC (staff-only `learn.progress.view`) and aggregation are
 * proven in apps/api/test/analytics.int-spec.ts; this proves the staff panel is wired to live data.
 */
test.describe('course progress analytics', () => {
  test('a learner completing a lesson shows up in the staff analytics panel', async ({ page }) => {
    await login(page);

    // Build a one-lesson published course and enrol the student.
    const cr = await page.request.post('/api/courses', {
      data: { title: `Analytics E2E ${Date.now()}`, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    const course = (await cr.json()) as { id: string };
    const mr = await page.request.post(`/api/structure/courses/${course.id}/modules`, {
      data: { title: 'Module 1' },
    });
    const moduleId = ((await mr.json()) as { data: { id: string } }).data.id;
    const ur = await page.request.post(`/api/structure/modules/${moduleId}/units`, {
      data: { title: 'Unit 1' },
    });
    const unitId = ((await ur.json()) as { data: { id: string } }).data.id;
    const lr = await page.request.post(`/api/structure/units/${unitId}/lessons`, {
      data: { title: 'Reading', kind: 'TEXT' },
    });
    const lessonId = ((await lr.json()) as { data: { id: string } }).data.id;
    await page.request.post(`/api/courses/${course.id}/publish`);
    await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
      data: { email: TEST_STUDENT.email },
    });

    // The learner completes the lesson (through the learner BFF, double-prefixed).
    await logout(page);
    await login(page, TEST_STUDENT);
    const pr = await page.request.put(`/api/learn/learn/lessons/${lessonId}/progress`, {
      data: { completed: true },
    });
    expect(pr.ok()).toBeTruthy();

    // Back as staff: the analytics panel reflects the real completion.
    await logout(page);
    await login(page);
    await page.goto(`/admin/courses/${course.id}`);

    const region = page.getByRole('region', { name: 'Progress analytics' });
    await expect(region.getByRole('heading', { name: 'Progress analytics' })).toBeVisible();
    await expect(region.getByText('Reading')).toBeVisible();
    await expect(region.getByText('1 of 1', { exact: false })).toBeVisible();
    await expect(region.getByText('100%', { exact: false }).first()).toBeVisible();

    await expectNoAxeViolations(page, 'course progress analytics');
  });
});
