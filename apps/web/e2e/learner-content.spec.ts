import { expect, test, type Page } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout } from './helpers';

/**
 * Learner content playback (E9.2) end to end, across two roles. An admin builds a course with a
 * lesson, attaches BOTH a hosted (uploaded) video and an external YouTube video, publishes and
 * enrols a learner. The learner then opens the course, expands the lesson content, and sees both
 * players wired to the enrolment-gated /api/learn media endpoints.
 *
 * The byte-streaming and the enrolment refusal are proven against real RLS in
 * apps/api/test/learn-media.int-spec.ts; this proves the cross-role UI journey connects.
 */
const YT_ID = 'dQw4w9WgXcQ';

async function buildCourseWithMedia(page: Page, title: string): Promise<string> {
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

  // A tiny hosted video (bytes are irrelevant to the UI; the integration test proves streaming).
  const upload = await page.request.post(`/api/media/lessons/${lesson.id}/media`, {
    multipart: { file: { name: 'clip.mp4', mimeType: 'video/mp4', buffer: Buffer.from('fake mp4 bytes') } },
  });
  expect(upload.ok()).toBeTruthy();

  // An external YouTube video on the same lesson.
  const ext = await page.request.post(`/api/media/lessons/${lesson.id}/media/external`, {
    data: { url: `https://youtu.be/${YT_ID}` },
  });
  expect(ext.ok()).toBeTruthy();

  // A direct video file link — plays through the same native element as the upload, no iframe.
  const file = await page.request.post(`/api/media/lessons/${lesson.id}/media/external`, {
    data: { url: 'https://cdn.example.com/lectures/week-1.webm' },
  });
  expect(file.ok()).toBeTruthy();

  await page.request.post(`/api/courses/${course.id}/publish`);
  await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
    data: { email: TEST_STUDENT.email },
  });
  return course.id;
}

test.describe('learner content playback', () => {
  test('an enrolled learner plays a lesson’s hosted and external video', async ({ page }) => {
    await login(page);
    const title = `Playback E2E ${Date.now()}`;
    const courseId = await buildCourseWithMedia(page, title);

    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto(`/learn/courses/${courseId}`);
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();

    // Reveal the lesson's content (lazy-loaded on expand).
    await page.getByRole('button', { name: /Open lesson/ }).click();

    // The external video renders as a titled iframe pointing at the privacy-friendly embed host.
    const iframe = page.locator(`iframe[title="YouTube video (${YT_ID})"]`);
    await expect(iframe).toBeVisible();
    await expect(iframe).toHaveAttribute('src', new RegExp(`youtube-nocookie\\.com/embed/${YT_ID}`));

    // The hosted video renders a <video> whose src is set directly. On the local-disk dev driver
    // the playback-url endpoint returns null, so the player keeps the enrolment-gated stream URL
    // (the signed-URL direct-fetch path is exercised in the API live tests against S3/Azure).
    const hostedVideo = page.locator('video[src*="/api/learn/learn/media/"]');
    await expect(hostedVideo).toBeVisible();
    await expect(hostedVideo).toHaveAttribute('src', /\/api\/learn\/learn\/media\/[0-9a-f-]{36}\/content/);

    // The direct file link plays through its own native <video> too — same element the upload
    // uses, pointed straight at the link rather than the streaming endpoint.
    const fileVideo = page.locator('video[src="https://cdn.example.com/lectures/week-1.webm"]');
    await expect(fileVideo).toBeVisible();

    // Read-only: a learner sees no authoring controls.
    await expect(page.getByRole('button', { name: 'Upload media' })).toHaveCount(0);

    // Excludes YouTube's own embed chrome — see `expectNoAxeViolations`'s doc comment.
    await expectNoAxeViolations(page, 'learner course player with content', [
      `iframe[title="YouTube video (${YT_ID})"]`,
    ]);
  });
});
