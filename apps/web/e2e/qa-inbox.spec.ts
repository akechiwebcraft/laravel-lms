import { expect, test, type Page } from '@playwright/test';
import { TEST_STUDENT, TEST_TEACHER, expectNoAxeViolations, login, logout } from './helpers';

/**
 * Staff Q&A inbox (E9.5) end to end. A learner asks a question; a teacher who is NOT enrolled opens
 * the Q&A Inbox, sees it with its course/lesson context, answers it, and resolves it — proving the
 * staff answering surface E9.4 left as API-only. The RBAC (staff-only access, cross-tenant scoping)
 * is proven in apps/api/test/qa.int-spec.ts; this proves the page is wired and accessible.
 */
async function buildAndAsk(page: Page, courseTitle: string, questionBody: string): Promise<void> {
  await login(page); // institute admin builds + enrols
  const cr = await page.request.post('/api/courses', {
    data: { title: courseTitle, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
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
  const lr = await page.request.post(`/api/structure/units/${unit.id}/lessons`, {
    data: { title: 'Reading', kind: 'TEXT' },
  });
  const lesson = ((await lr.json()) as { data: { id: string } }).data;
  await page.request.post(`/api/courses/${course.id}/publish`);
  await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
    data: { email: TEST_STUDENT.email },
  });

  // The learner asks through the enrolment-gated BFF.
  await logout(page);
  await login(page, TEST_STUDENT);
  const asked = await page.request.post(`/api/learn/learn/lessons/${lesson.id}/questions`, {
    data: { body: questionBody },
  });
  expect(asked.ok()).toBeTruthy();
  await logout(page);
}

test.describe('staff Q&A inbox', () => {
  test('a teacher answers and resolves a learner question from the inbox', async ({ page }) => {
    const stamp = Date.now();
    const questionBody = `Inbox E2E question ${stamp}?`;
    await buildAndAsk(page, `Inbox E2E ${stamp}`, questionBody);

    await login(page, TEST_TEACHER);
    await page.goto('/qa');

    // The question is in the inbox; scope the interactions to its card.
    const card = page.locator('li', { hasText: questionBody });
    await expect(card).toBeVisible();
    await expect(card.getByText(`Inbox E2E ${stamp}`)).toBeVisible(); // course/lesson context line

    // Answer it — the teacher is not enrolled, yet can answer via the moderator path.
    await card.getByPlaceholder(/Write an answer/).fill('Answered from the inbox.');
    await card.getByRole('button', { name: 'Answer' }).click();
    await expect(card.getByText('Answered from the inbox.')).toBeVisible();

    await expectNoAxeViolations(page, 'staff Q&A inbox');

    // Resolve it — on the default Open filter it leaves the list.
    await card.getByRole('button', { name: 'Mark resolved' }).click();
    await expect(page.getByText(questionBody)).toHaveCount(0);
  });
});
