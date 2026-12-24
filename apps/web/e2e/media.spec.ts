import { expect, test, type Page } from '@playwright/test';
import { acceptConfirm, expectNoAxeViolations, login } from './helpers';

/**
 * Lesson media (E7.1) through the real BFF → API → storage adapter.
 *
 * Builds a course → module → unit → lesson via the API, then uploads a file to the lesson
 * through the keyboard-accessible media panel, confirms it lists, and deletes it. The whole
 * round-trip exercises the multipart BFF proxy and the local-disk storage driver.
 */
async function createLesson(page: Page): Promise<string> {
  const cr = await page.request.post('/api/courses', {
    data: { title: `Media E2E ${Date.now()}`, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
  });
  const course = (await cr.json()) as { id: string };
  const mr = await page.request.post(`/api/structure/courses/${course.id}/modules`, {
    data: { title: 'M1' },
  });
  const module = ((await mr.json()) as { data: { id: string } }).data;
  const ur = await page.request.post(`/api/structure/modules/${module.id}/units`, { data: { title: 'U1' } });
  const unit = ((await ur.json()) as { data: { id: string } }).data;
  await page.request.post(`/api/structure/units/${unit.id}/lessons`, {
    data: { title: 'Lesson One', kind: 'FILE' },
  });
  return course.id;
}

test.describe('lesson media', () => {
  test('admin uploads media to a lesson, sees it listed, then deletes it', async ({ page }) => {
    await login(page);
    const courseId = await createLesson(page);

    await page.goto(`/admin/courses/${courseId}`);
    await expect(page.getByText('Lesson One')).toBeVisible();

    // Open the lesson's media panel, then upload a small PDF through the hidden file input.
    await page.getByRole('button', { name: /^Media/ }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'syllabus.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from('%PDF-1.4 a tiny test document'),
    });

    // The stored file appears as a link that streams from the API.
    const link = page.getByRole('link', { name: 'syllabus.pdf' });
    await expect(link).toBeVisible();
    expect(await link.getAttribute('href')).toMatch(/^\/api\/media\/media\/[0-9a-f-]{36}\/content$/);

    // Delete it (confirm dialog) and see it disappear.
    await page.getByRole('button', { name: 'Remove media: syllabus.pdf' }).click();
    await acceptConfirm(page);
    await expect(page.getByRole('link', { name: 'syllabus.pdf' })).toHaveCount(0);
  });

  test('admin uploads a Word document and a plain-text file as lesson material', async ({ page }) => {
    await login(page);
    const courseId = await createLesson(page);

    await page.goto(`/admin/courses/${courseId}`);
    await expect(page.getByText('Lesson One')).toBeVisible();
    await page.getByRole('button', { name: /^Media/ }).click();

    await page.locator('input[type="file"]').setInputFiles({
      name: 'handout.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: Buffer.from('a tiny fake docx for the upload round-trip'),
    });
    const docLink = page.getByRole('link', { name: 'handout.docx' });
    await expect(docLink).toBeVisible();
    expect(await docLink.getAttribute('href')).toMatch(/^\/api\/media\/media\/[0-9a-f-]{36}\/content$/);

    await page.locator('input[type="file"]').setInputFiles({
      name: 'reading.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('Plain-text reading material for the lesson.'),
    });
    await expect(page.getByRole('link', { name: 'reading.txt' })).toBeVisible();
  });

  test('admin attaches an external YouTube video and previews it', async ({ page }) => {
    await login(page);
    const courseId = await createLesson(page);

    await page.goto(`/admin/courses/${courseId}`);
    await page.getByRole('button', { name: /^Media/ }).click();

    // Add a video by URL.
    await page.getByRole('button', { name: 'Add video link' }).click();
    await page.getByLabel('Video URL').fill('https://youtu.be/dQw4w9WgXcQ');
    await page.getByRole('button', { name: 'Add video link' }).click();

    // The external video lists as a link with a VIDEO badge.
    const link = page.getByRole('link', { name: /YouTube video/ });
    await expect(link).toBeVisible();
    expect(await link.getAttribute('href')).toBe('https://youtu.be/dQw4w9WgXcQ');

    // Preview reveals a titled iframe player pointed at the normalized embed URL.
    await page.getByRole('button', { name: 'Preview' }).click();
    const frame = page.locator('iframe[title*="YouTube video"]');
    await expect(frame).toBeVisible();
    expect(await frame.getAttribute('src')).toContain('youtube-nocookie.com/embed/dQw4w9WgXcQ');
  });

  test('admin attaches a direct video file link and previews it as a native player', async ({ page }) => {
    await login(page);
    const courseId = await createLesson(page);

    await page.goto(`/admin/courses/${courseId}`);
    await page.getByRole('button', { name: /^Media/ }).click();

    await page.getByRole('button', { name: 'Add video link' }).click();
    await page.getByLabel('Video URL').fill('https://cdn.example.com/lectures/week-1.mp4');
    await page.getByRole('button', { name: 'Add video link' }).click();

    // No iframe: a direct file link plays through the same native <video> an upload does.
    const link = page.getByRole('link', { name: 'week-1.mp4' });
    await expect(link).toBeVisible();
    expect(await link.getAttribute('href')).toBe('https://cdn.example.com/lectures/week-1.mp4');

    await page.getByRole('button', { name: 'Preview' }).click();
    const video = page.locator('video');
    await expect(video).toBeVisible();
    // The teacher preview renders a <source> child (so it can also carry a `type` for the
    // caption uploader beneath it), not a `src` on <video> itself — unlike the learner player.
    await expect(video.locator('source')).toHaveAttribute('src', 'https://cdn.example.com/lectures/week-1.mp4');
    await expect(video.locator('source')).toHaveAttribute('type', 'video/mp4');
    await expect(page.locator('iframe')).toHaveCount(0);
  });

  test('admin uploads a video, plays it inline and adds a caption track', async ({ page }) => {
    await login(page);
    const courseId = await createLesson(page);

    await page.goto(`/admin/courses/${courseId}`);
    await page.getByRole('button', { name: /^Media/ }).click();

    // Upload a video, then open the inline player.
    await page.locator('input[type="file"]').setInputFiles({
      name: 'lecture.mp4',
      mimeType: 'video/mp4',
      buffer: Buffer.from('fake mp4 bytes for the player element'),
    });
    await expect(page.getByRole('link', { name: 'lecture.mp4' })).toBeVisible();
    await page.getByRole('button', { name: 'Preview' }).click();

    const video = page.locator('video');
    await expect(video).toBeVisible();
    await expect(page.getByText('No captions yet.', { exact: false })).toBeVisible();

    // Add a WebVTT caption track.
    await page.getByRole('button', { name: 'Add captions' }).click();
    await page.getByLabel('Caption language code').fill('en');
    await page.getByLabel('Caption label').fill('English');
    await page.locator('input[accept="text/vtt,.vtt"]').setInputFiles({
      name: 'en.vtt',
      mimeType: 'text/vtt',
      buffer: Buffer.from('WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHello learner'),
    });

    // The track is listed and rendered as a real <track> on the player.
    await expect(page.getByText('English', { exact: false }).first()).toBeVisible();
    const track = video.locator('track');
    await expect(track).toHaveAttribute('srclang', 'en');
    await expect(track).toHaveAttribute('label', 'English');
  });

  test('media panel is axe-clean (desktop + 360px)', async ({ page }) => {
    await login(page);
    const courseId = await createLesson(page);

    await page.goto(`/admin/courses/${courseId}`);
    await page.getByRole('button', { name: /^Media/ }).click();
    await expect(page.locator('input[type="file"]')).toBeAttached();
    await expectNoAxeViolations(page, 'lesson media (desktop)');

    await page.setViewportSize({ width: 360, height: 780 });
    await page.reload();
    await page.getByRole('button', { name: /^Media/ }).click();
    await expect(page.locator('input[type="file"]')).toBeAttached();
    await expectNoAxeViolations(page, 'lesson media (360px)');
  });
});
