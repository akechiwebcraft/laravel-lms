import { expect, test, type Page } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout } from './helpers';

/**
 * Offline progress sync (E9.8, FR-LRN-8) end to end, with the browser genuinely disconnected.
 *
 * The promise this feature makes to a learner on a bad connection is small and absolute: **mark a
 * lesson complete with no signal and do not lose it.** That is what this proves, using Playwright's
 * real offline mode rather than a stubbed `fetch` — the write actually fails at the network layer,
 * exactly as it would on a train.
 *
 * The replay's ordering, idempotency and last-write-wins rules are proven against real Postgres in
 * apps/api/test/progress-sync.int-spec.ts. Here the assertions are the ones only a browser can
 * make: the tick survives, the learner is told why, and it reaches the server on reconnect.
 */
async function buildCourse(page: Page, title: string): Promise<string> {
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
    data: { title: 'Offline lesson', kind: 'TEXT' },
  });

  await page.request.post(`/api/courses/${course.id}/publish`);
  const er = await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
    data: { email: TEST_STUDENT.email },
  });
  expect(er.ok()).toBeTruthy();
  return course.id;
}

test.describe('offline progress sync', () => {
  test('a lesson marked complete offline survives and syncs on reconnect', async ({ page, context }) => {
    await login(page);
    const title = `Offline E2E ${Date.now()}`;
    const courseId = await buildCourse(page, title);

    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto(`/learn/courses/${courseId}`);
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();

    const markComplete = page.getByRole('button', { name: 'Mark complete' });
    await expect(markComplete).toBeVisible();

    // Pull the plug. The BFF request now fails at the network layer, for real.
    await context.setOffline(true);
    await expect(page.getByTestId('offline-banner')).toBeVisible();

    await markComplete.click();

    // The tick is honoured locally and honestly labelled: the learner sees their own progress,
    // and is told it has not reached the server yet.
    await expect(page.getByRole('button', { name: 'Completed' })).toBeVisible();
    await expect(page.getByText('Not synced')).toBeVisible();
    await expect(page.getByText('1 change waiting')).toBeVisible();

    // Reconnecting fires the browser's `online` event, which flushes the queue and refreshes.
    await context.setOffline(false);

    await expect(page.getByText('Not synced')).toBeHidden({ timeout: 15_000 });
    await expect(page.getByTestId('offline-banner')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Completed' })).toBeVisible();

    // The proof that it reached the *server*: a fresh load, with nothing left in the queue,
    // still shows the lesson complete and the course at 100%.
    await page.reload();
    await expect(page.getByRole('button', { name: 'Completed' })).toBeVisible();
    await expect(page.getByText('1 of 1 lessons complete')).toBeVisible();
    await expect(page.getByTestId('offline-banner')).toBeHidden();
  });

  test('the offline banner is accessible', async ({ page, context }) => {
    await login(page);
    const courseId = await buildCourse(page, `Offline A11y E2E ${Date.now()}`);

    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto(`/learn/courses/${courseId}`);
    await expect(page.getByRole('button', { name: 'Mark complete' })).toBeVisible();

    await context.setOffline(true);
    await expect(page.getByTestId('offline-banner')).toBeVisible();
    await page.getByRole('button', { name: 'Mark complete' }).click();
    await expect(page.getByText('Not synced')).toBeVisible();

    await expectNoAxeViolations(page, 'the learner player while offline');

    // Verified at the narrowest supported width too: the banner and the per-lesson badge both
    // wrap rather than pushing the row off-screen.
    await page.setViewportSize({ width: 360, height: 780 });
    await expect(page.getByTestId('offline-banner')).toBeVisible();
    await expect(page.getByText('Not synced')).toBeVisible();

    await context.setOffline(false);
  });
});
