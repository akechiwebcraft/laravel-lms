import { expect, test, type Page } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout } from './helpers';

/**
 * YouTube/Vimeo embeds driven by the provider's own player SDK, not a plain `<iframe src>` —
 * added so an embedded video gets the same resume-on-return and (elsewhere, unit-tested) auto-
 * completion an upload gets. Real network calls to youtube.com/player.vimeo.com: this is
 * deliberately not mocked, since the thing worth proving is that the SDK script actually loads
 * and constructs a real player against this environment's CSP and sandboxing, not that our own
 * code calls a stubbed function correctly.
 */
const YT_ID = 'dQw4w9WgXcQ';
// Big Buck Bunny (Blender Foundation, Creative Commons) — a permanent public demo video, unlike
// an arbitrary uploader's clip, which is why it is safe to depend on staying embeddable.
const VIMEO_ID = '1084537';

async function buildEmbedLesson(page: Page, title: string, url: string): Promise<{ courseId: string; mediaId: string }> {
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
  const ext = await page.request.post(`/api/media/lessons/${lesson.id}/media/external`, { data: { url } });
  expect(ext.ok()).toBeTruthy();
  const asset = ((await ext.json()) as { data: { id: string } }).data;

  await page.request.post(`/api/courses/${course.id}/publish`);
  await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
    data: { email: TEST_STUDENT.email },
  });
  return { courseId: course.id, mediaId: asset.id };
}

test.describe('embedded video players', () => {
  test('a YouTube video renders through the real IFrame Player API', async ({ page }) => {
    await login(page);
    const title = `YT Embed E2E ${Date.now()}`;
    const { courseId } = await buildEmbedLesson(page, title, `https://youtu.be/${YT_ID}`);

    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto(`/learn/courses/${courseId}`);
    await page.getByRole('button', { name: /Open lesson/ }).click();

    // The SDK replaces the container with its own iframe pointed at the real video id — proof
    // the script loaded and `new YT.Player(...)` actually ran, not just that a container div sits
    // there inert. `youtube-nocookie.com` (not `youtube.com`) is deliberate — the SDK's `host`
    // option, so the privacy-enhanced domain survives the SDK migration rather than only applying
    // to the plain-iframe fallback.
    const frame = page.locator(`iframe[src*="youtube-nocookie.com/embed/${YT_ID}"]`);
    await expect(frame).toBeVisible({ timeout: 15_000 });
    // The SDK constructs its own iframe with no accessible name of its own — `onReady` sets one,
    // or this is a WCAG 4.1.2 regression waiting to happen the moment the SDK's default changes.
    await expect(frame).toHaveAttribute('title', `YouTube video (${YT_ID})`);

    // Excludes YouTube's own embed chrome — see `expectNoAxeViolations`'s doc comment: our
    // contract is the frame's accessible name (asserted above), not the provider's internal markup.
    await expectNoAxeViolations(page, 'learner player with YouTube SDK embed', [
      `iframe[title="YouTube video (${YT_ID})"]`,
    ]);
  });

  test('a Vimeo video renders through the real Player.js SDK', async ({ page }) => {
    await login(page);
    const title = `Vimeo Embed E2E ${Date.now()}`;
    const { courseId } = await buildEmbedLesson(page, title, `https://vimeo.com/${VIMEO_ID}`);

    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto(`/learn/courses/${courseId}`);
    await page.getByRole('button', { name: /Open lesson/ }).click();

    const frame = page.locator(`iframe[src*="player.vimeo.com/video/${VIMEO_ID}"]`);
    await expect(frame).toBeVisible({ timeout: 15_000 });
    // Unlike YouTube's IFrame API, Player.js sets its own accessible title from the video's real
    // oEmbed metadata (asynchronously, so it wins over the synchronous fallback `VimeoEmbedPlayer`
    // sets) — a real "Big Buck Bunny" is a better accessible name than a synthetic one, so this
    // only pins that *some* non-empty title exists, not which one.
    await expect(frame).not.toHaveAttribute('title', '');
  });

  test('a saved position on an embedded video is offered back as a resume point', async ({ page }) => {
    await login(page);
    const title = `YT Resume E2E ${Date.now()}`;
    const { courseId, mediaId } = await buildEmbedLesson(page, title, `https://youtu.be/${YT_ID}`);

    await logout(page);
    await login(page, TEST_STUDENT);

    const saved = await page.request.put(`/api/learn/learn/media/${mediaId}/position`, {
      data: { positionSeconds: 37 },
    });
    expect(saved.ok()).toBeTruthy();

    await page.goto(`/learn/courses/${courseId}`);
    await page.getByRole('button', { name: /Open lesson/ }).click();

    // Same resume affordance an uploaded video offers — proves the embed player's position sync
    // reads back from the same enrolment-gated endpoint, not a parallel mechanism.
    const resume = page.getByRole('button', { name: /Resume from 0:37/ });
    await expect(resume).toBeVisible({ timeout: 15_000 });

    await resume.click(); // drives the real SDK's seekTo/play; must not throw
    await expect(resume).toHaveCount(0);
  });
});
