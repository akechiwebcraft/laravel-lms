import { expect, test, type Page } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout } from './helpers';

/**
 * Batch timetable (E8.5) end to end. An admin adds a weekly class to a batch from the batches
 * panel; the enrolled, batched learner then sees it on their course player. The RBAC + rules
 * (staff-update-only, enrolment/membership gate, cross-tenant) are proven in
 * apps/api/test/timetable.int-spec.ts; this proves both UIs are wired through the BFF.
 */
async function buildBatchedCourse(page: Page, title: string): Promise<{ courseId: string }> {
  const cr = await page.request.post('/api/courses', {
    data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
  });
  const course = (await cr.json()) as { id: string };
  const mr = await page.request.post(`/api/structure/courses/${course.id}/modules`, {
    data: { title: 'Module 1' },
  });
  const module = ((await mr.json()) as { data: { id: string } }).data;
  const ur = await page.request.post(`/api/structure/modules/${module.id}/units`, {
    data: { title: 'Unit 1' },
  });
  const unit = ((await ur.json()) as { data: { id: string } }).data;
  await page.request.post(`/api/structure/units/${unit.id}/lessons`, {
    data: { title: 'Reading', kind: 'TEXT' },
  });
  await page.request.post(`/api/courses/${course.id}/publish`);
  const er = await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
    data: { email: TEST_STUDENT.email },
  });
  const enrollment = ((await er.json()) as { data: { id: string } }).data;
  const br = await page.request.post(`/api/batches/courses/${course.id}/batches`, {
    data: { name: 'Morning batch' },
  });
  const batch = ((await br.json()) as { data: { id: string } }).data;
  await page.request.post(`/api/batches/batches/${batch.id}/members`, {
    data: { enrollmentId: enrollment.id },
  });
  return { courseId: course.id };
}

test.describe('batch timetable', () => {
  test('an admin schedules a class and the batched learner sees it', async ({ page }) => {
    await login(page);
    const className = `Algebra ${Date.now()}`;
    const { courseId } = await buildBatchedCourse(page, `Timetable E2E ${Date.now()}`);

    // Admin adds a weekly slot from the batches panel.
    await page.goto(`/admin/courses/${courseId}`);
    const region = page.getByRole('region', { name: 'Batches' });
    await expect(region.getByText('Morning batch')).toBeVisible();

    await region.getByLabel('Class').fill(className);
    await region.getByLabel('Day').selectOption({ value: 'TUE' });
    await region.getByLabel('Start').fill('09:00');
    await region.getByLabel('End').fill('10:30');
    await region.getByRole('button', { name: 'Add class' }).click();

    await expect(region.getByText(className)).toBeVisible();
    await expect(region.getByText('09:00–10:30')).toBeVisible();
    await expectNoAxeViolations(page, 'batches panel with timetable');

    // The batched learner sees the same slot on their course player.
    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto(`/learn/courses/${courseId}`);

    const schedule = page.getByRole('region', { name: 'My schedule' });
    await expect(schedule).toBeVisible();
    await expect(schedule.getByText(className)).toBeVisible();
    await expect(schedule.getByText('Tue')).toBeVisible();
    await expect(schedule.getByText('09:00–10:30')).toBeVisible();
    await expectNoAxeViolations(page, 'learner schedule');
  });
});
