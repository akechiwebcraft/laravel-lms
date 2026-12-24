import { expect, test, type Page } from '@playwright/test';
import { acceptConfirm, expectNoAxeViolations, login, logout, TEST_STUDENT } from './helpers';

/**
 * Lesson Q&A (E9.4) end to end. An enrolled learner asks a question in the player, answers it,
 * resolves it, and deletes it — all through the real UI over the allowlisted BFF proxy. The full
 * multi-actor RBAC matrix (staff answering/moderating, peer-can't-moderate, cross-tenant) is
 * proven in apps/api/test/qa.int-spec.ts; this proves the player wires the discussion up and stays
 * accessible.
 */
async function buildTextLesson(page: Page, title: string): Promise<{ courseId: string }> {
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
  await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
    data: { email: TEST_STUDENT.email },
  });
  return { courseId: course.id };
}

test.describe('lesson Q&A', () => {
  test('a learner asks, answers, resolves and deletes a question in the player', async ({ page }) => {
    await login(page); // institute admin builds and enrols
    const { courseId } = await buildTextLesson(page, `QA E2E ${Date.now()}`);

    await logout(page);
    await login(page, TEST_STUDENT);

    await page.goto(`/learn/courses/${courseId}`);
    await page.getByRole('button', { name: /Open lesson/ }).click();

    const qa = page.getByRole('region', { name: /Questions & answers/ });
    await expect(qa).toBeVisible();
    await expect(qa.getByText(/No questions yet/)).toBeVisible();

    // Ask
    await qa.getByPlaceholder(/Ask a question about this lesson/).fill('Why is the sky blue?');
    await qa.getByRole('button', { name: 'Ask' }).click();
    await expect(qa.getByText('Why is the sky blue?')).toBeVisible();

    // Answer (a learner can answer, byStaff false — no teacher needed for the UI path)
    await qa.getByPlaceholder(/Write an answer/).fill('Rayleigh scattering.');
    await qa.getByRole('button', { name: 'Answer' }).click();
    await expect(qa.getByText('Rayleigh scattering.')).toBeVisible();

    await expectNoAxeViolations(page, 'learner Q&A panel');

    // Resolve — the author may moderate their own question.
    await qa.getByRole('button', { name: /Mark resolved/ }).click();
    await expect(qa.getByText('Resolved', { exact: true })).toBeVisible();

    // Delete the question; its answers go with it and the thread is empty again.
    await qa.getByRole('button', { name: 'Delete question' }).click();
    await acceptConfirm(page);
    await expect(qa.getByText('Why is the sky blue?')).toHaveCount(0);
    await expect(qa.getByText(/No questions yet/)).toBeVisible();
  });
});
