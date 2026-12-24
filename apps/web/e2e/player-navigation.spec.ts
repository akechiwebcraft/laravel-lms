import { expect, test, type Page } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout } from './helpers';

/**
 * Sequential lesson navigation and auto-completion in the course player, added alongside the
 * video-lessons work. Previous/Next move between lessons in outline order (distinct from "Up
 * next", which jumps to the first *incomplete* lesson); finishing the lesson's video marks it
 * complete without the learner reaching for the manual button.
 */
async function buildTwoLessonCourse(page: Page, title: string): Promise<{ courseId: string; lesson1Id: string }> {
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

  const l1 = await page.request.post(`/api/structure/units/${unit.id}/lessons`, {
    data: { title: 'Lesson One', kind: 'VIDEO' },
  });
  const lesson1 = ((await l1.json()) as { data: { id: string } }).data;
  const up = await page.request.post(`/api/media/lessons/${lesson1.id}/media`, {
    multipart: { file: { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('fake mp4 bytes') } },
  });
  expect(up.ok()).toBeTruthy();

  await page.request.post(`/api/structure/units/${unit.id}/lessons`, {
    data: { title: 'Lesson Two', kind: 'VIDEO' },
  });

  await page.request.post(`/api/courses/${course.id}/publish`);
  await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
    data: { email: TEST_STUDENT.email },
  });
  return { courseId: course.id, lesson1Id: lesson1.id };
}

test.describe('player navigation and auto-completion', () => {
  test('Previous/Next move between lessons in outline order', async ({ page }) => {
    await login(page);
    const title = `Nav E2E ${Date.now()}`;
    const { courseId } = await buildTwoLessonCourse(page, title);

    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto(`/learn/courses/${courseId}`);

    await page.getByRole('button', { name: 'Open lesson: Lesson One' }).click();

    // First lesson: a Next control, no Previous.
    await expect(page.getByRole('button', { name: /^Next: Lesson Two/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Previous:/ })).toHaveCount(0);

    await page.getByRole('button', { name: /^Next: Lesson Two/ }).click();

    // Lesson Two's panel is now open (and Lesson One's closed — one open at a time).
    await expect(page.getByRole('button', { name: 'Close lesson: Lesson Two' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open lesson: Lesson One' })).toBeVisible();

    // Last lesson: a Previous control, no Next.
    await expect(page.getByRole('button', { name: /^Previous: Lesson One/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Next:/ })).toHaveCount(0);

    await expectNoAxeViolations(page, 'course player with prev/next open');
  });

  test('finishing the video marks the lesson complete automatically', async ({ page }) => {
    await login(page);
    const title = `AutoComplete E2E ${Date.now()}`;
    const { courseId, lesson1Id } = await buildTwoLessonCourse(page, title);

    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto(`/learn/courses/${courseId}`);

    // Scoped to Lesson One's own row by its stable DOM id: both lessons show their own Mark
    // complete button in the outline regardless of which panel is open, and it sits inside a
    // module `<li>` that also contains Lesson One's title text — an unscoped or text-filtered
    // lookup would be ambiguous between the two.
    const lessonOneRow = page.locator(`#lesson-${lesson1Id}`);
    await lessonOneRow.getByRole('button', { name: 'Open lesson: Lesson One' }).click();
    const markComplete = lessonOneRow.getByRole('button', { name: 'Mark complete' });
    await expect(markComplete).toBeVisible();

    // The player has no real video bytes to play to the end in a headless run; dispatching the
    // same `ended` event a real playback fires is what proves the handler, not the codec.
    await page.locator('video').first().dispatchEvent('ended');

    await expect(lessonOneRow.getByRole('button', { name: 'Completed' })).toBeVisible();
    await expect(markComplete).toHaveCount(0);
  });
});
