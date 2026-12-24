import { expect, test, type Page } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout } from './helpers';

/**
 * Playback resume (E7.5) end to end. A learner's saved position on a hosted video is offered back
 * as a "Resume from …" button next time they open the lesson. The per-enrolment scoping + upsert
 * are proven over RLS in apps/api/test/learn-media.int-spec.ts; this proves the player surfaces a
 * saved position and seeks to it.
 */
async function buildVideoLesson(page: Page, title: string): Promise<{ courseId: string; mediaId: string }> {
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
  const up = await page.request.post(`/api/media/lessons/${lesson.id}/media`, {
    multipart: { file: { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('fake mp4 bytes') } },
  });
  const asset = ((await up.json()) as { data: { id: string } }).data;
  await page.request.post(`/api/courses/${course.id}/publish`);
  await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
    data: { email: TEST_STUDENT.email },
  });
  return { courseId: course.id, mediaId: asset.id };
}

test.describe('playback resume', () => {
  test('a saved position is offered back to the learner as a resume point', async ({ page }) => {
    await login(page);
    const { courseId, mediaId } = await buildVideoLesson(page, `Resume E2E ${Date.now()}`);

    await logout(page);
    await login(page, TEST_STUDENT);

    // Simulate having watched to 0:42 (the player saves this from timeupdate/pause in a real
    // browser; here we set it directly through the enrolment-gated BFF endpoint).
    const saved = await page.request.put(`/api/learn/learn/media/${mediaId}/position`, {
      data: { positionSeconds: 42 },
    });
    expect(saved.ok()).toBeTruthy();

    await page.goto(`/learn/courses/${courseId}`);
    await page.getByRole('button', { name: /Open lesson/ }).click();

    // The player offers a resume button at the saved timecode.
    const resume = page.getByRole('button', { name: /Resume from 0:42/ });
    await expect(resume).toBeVisible();
    await expectNoAxeViolations(page, 'learner player with resume');

    await resume.click(); // seeks the video; must not error, and the button clears
    await expect(resume).toHaveCount(0);
  });
});
