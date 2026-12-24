import { expect, test, type Page } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout } from './helpers';

/**
 * Video chapters (E7.4) end to end, across two roles. An admin uploads a hosted video, adds a
 * chapter marker in the media panel, then a learner opens the course and sees the chapter in the
 * player. The "hosted video only" rule + tenant isolation are proven over RLS in
 * apps/api/test/learn-media.int-spec.ts; this proves both UIs connect.
 */
async function buildVideoLesson(page: Page, title: string): Promise<string> {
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
    data: { title: 'Intro video', kind: 'VIDEO' },
  });
  const lesson = ((await lr.json()) as { data: { id: string } }).data;
  const upload = await page.request.post(`/api/media/lessons/${lesson.id}/media`, {
    multipart: { file: { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('fake mp4 bytes') } },
  });
  expect(upload.ok()).toBeTruthy();
  return course.id;
}

test.describe('video chapters', () => {
  test('an admin adds a chapter to a hosted video, and a learner sees it in the player', async ({ page }) => {
    await login(page);
    const title = `Chapters E2E ${Date.now()}`;
    const courseId = await buildVideoLesson(page, title);

    // Author: open the lesson's media panel, preview the video, add a chapter.
    await page.goto(`/admin/courses/${courseId}`);
    await page.getByRole('button', { name: /^Media/ }).click();
    await expect(page.getByRole('link', { name: 'clip.mp4' })).toBeVisible();
    await page.getByRole('button', { name: 'Preview' }).click();

    await expect(page.getByText('No chapters yet.', { exact: false })).toBeVisible();
    await page.getByLabel('Start time').fill('0:05');
    await page.getByLabel('Chapter title').fill('Introduction');
    await page.getByRole('button', { name: 'Add chapter' }).click();

    // The chapter is listed with its timecode.
    await expect(page.getByText('Introduction')).toBeVisible();
    await expect(page.getByText('0:05', { exact: false }).first()).toBeVisible();

    // Publish + enrol the learner (API), then check the learner's player.
    await page.request.post(`/api/courses/${courseId}/publish`);
    await page.request.post(`/api/enrollments/courses/${courseId}/enrollments`, {
      data: { email: TEST_STUDENT.email },
    });

    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto(`/learn/courses/${courseId}`);
    await page.getByRole('button', { name: /Open lesson/ }).click();

    // The chapter shows in the player's chapter list and is a real button (seek control).
    await expect(page.getByText('Chapters', { exact: true })).toBeVisible();
    const chapter = page.getByRole('button', { name: /Introduction/ });
    await expect(chapter).toBeVisible();
    await chapter.click(); // seeks the video; must not error

    await expectNoAxeViolations(page, 'learner player with chapters');
  });
});
