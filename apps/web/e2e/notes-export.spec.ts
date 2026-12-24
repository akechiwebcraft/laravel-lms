import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout } from './helpers';

/**
 * Notes export (E9.6) end to end. A learner takes a note, then downloads their notes for the course
 * as a CSV from the player — proving the download link is wired through the BFF and the file carries
 * the note. The formatting, ordering, escaping and RBAC are proven in the contract/unit/integration
 * suites; this proves the button downloads a real, correct file.
 */
async function buildEnrolLesson(page: Page, title: string): Promise<{ courseId: string; lessonId: string }> {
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
  const lr = await page.request.post(`/api/structure/units/${unit.id}/lessons`, {
    data: { title: 'Reading', kind: 'TEXT' },
  });
  const lesson = ((await lr.json()) as { data: { id: string } }).data;
  await page.request.post(`/api/courses/${course.id}/publish`);
  await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
    data: { email: TEST_STUDENT.email },
  });
  return { courseId: course.id, lessonId: lesson.id };
}

test.describe('notes export', () => {
  test('a learner downloads their course notes as a CSV', async ({ page }) => {
    await login(page); // admin builds + enrols
    const { courseId, lessonId } = await buildEnrolLesson(page, `Notes export E2E ${Date.now()}`);

    await logout(page);
    await login(page, TEST_STUDENT);

    const noteBody = `Remember Rayleigh ${Date.now()}`;
    const saved = await page.request.post(`/api/learn/learn/lessons/${lessonId}/notes`, {
      data: { body: noteBody, timestampSeconds: 30 },
    });
    expect(saved.ok()).toBeTruthy();

    await page.goto(`/learn/courses/${courseId}`);

    const csvLink = page.getByRole('link', { name: 'CSV' });
    await expect(csvLink).toBeVisible();
    await expectNoAxeViolations(page, 'course player with export links');

    const [download] = await Promise.all([page.waitForEvent('download'), csvLink.click()]);
    expect(download.suggestedFilename()).toContain('notes.csv');

    const path = await download.path();
    const content = await readFile(path, 'utf-8');
    expect(content.startsWith('Lesson,Timestamp,Note,Created')).toBeTruthy();
    expect(content).toContain(noteBody);
    expect(content).toContain('0:30'); // the anchored timestamp, formatted
  });
});
