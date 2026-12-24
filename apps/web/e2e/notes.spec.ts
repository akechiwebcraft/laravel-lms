import { expect, test } from '@playwright/test';
import { acceptConfirm, expectNoAxeViolations, login, logout, TEST_STUDENT } from './helpers';

/**
 * Learner notes (E9.3) end to end. An enrolled learner opens a lesson in the player, takes a
 * personal note, sees it listed, edits it, and deletes it. The enrolment gate and per-note
 * ownership are proven against RLS in apps/api/test/note.int-spec.ts; this proves the player UI
 * is wired through the BFF.
 */
test.describe('learner notes', () => {
  test('an enrolled learner takes, edits, and deletes a note on a lesson', async ({ page }) => {
    await login(page);
    const title = `Notes E2E ${Date.now()}`;

    // A published course with one lesson, and the student enrolled — all via the API.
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
      data: { title: 'Welcome', kind: 'TEXT' },
    });
    await page.request.post(`/api/courses/${course.id}/publish`);
    await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
      data: { email: TEST_STUDENT.email },
    });

    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto(`/learn/courses/${course.id}`);
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();

    // Open the lesson panel and take a note.
    await page.getByRole('button', { name: /Open lesson/ }).click();
    const notes = page.getByRole('region', { name: 'My notes' });
    await expect(notes.getByText('No notes yet.', { exact: false })).toBeVisible();

    await notes.getByLabel('Write a note').fill('The mitochondria is the powerhouse of the cell');
    await notes.getByRole('button', { name: 'Add note' }).click();
    await expect(notes.getByText('The mitochondria is the powerhouse of the cell')).toBeVisible();

    await expectNoAxeViolations(page, 'lesson notes');

    // Edit it.
    await notes.getByRole('button', { name: 'Edit note' }).click();
    await notes.getByLabel('Edit note').fill('Edited note');
    await notes.getByRole('button', { name: 'Save' }).click();
    await expect(notes.getByText('Edited note')).toBeVisible();

    // Delete it.
    await notes.getByRole('button', { name: 'Delete note' }).click();
    await acceptConfirm(page);
    await expect(notes.getByText('No notes yet.', { exact: false })).toBeVisible();
  });
});
