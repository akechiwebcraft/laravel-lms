import { expect, test } from '@playwright/test';
import { TEST_STUDENT, fixture, login } from './helpers';

/**
 * Live badge updates (E11.9, ADR 0012).
 *
 * The one thing worth proving in a browser: the badge changes **without a reload and
 * without a minute of waiting**. Everything about how that happens — the held request, the
 * 2-second checks, the bounded deadline — is unit-tested in
 * `apps/api/src/modules/notification/__tests__/notification.service.spec.ts`; here the
 * assertion is deliberately about behaviour a user would notice.
 *
 * The student's page is never reloaded after the enrolment: if the badge moves, it moved
 * because the long-poll delivered it.
 */
test('the badge updates while the student is looking at the page', async ({ page, browser }) => {
  await login(page, TEST_STUDENT);
  await page.goto('/dashboard');

  // Read the count from the bell's accessible name, not the badge.
  //
  // The badge is `aria-hidden` and caps its text at `99+` once the count passes 99, so
  // `Number(badgeText)` becomes `NaN` and the comparison below silently stops meaning anything —
  // which is exactly how this failed: `expect(NaN).toBeGreaterThan(0)`, three attempts, on a
  // student whose unread count had grown past 99 across accumulated runs. The cap is correct
  // product behaviour; reading a decorative, deliberately-truncated string as a number was not.
  //
  // `bellLabelUnread` is "Notifications, {count} unread" and carries the real number, so this also
  // asserts the thing a screen-reader user is actually told.
  const bell = page.getByRole('button', { name: /Notifications/ });
  const unreadCount = async (): Promise<number> => {
    const label = (await bell.getAttribute('aria-label')) ?? '';
    const match = /(\d+)/.exec(label);
    return match ? Number(match[1]) : 0;
  };
  const before = await unreadCount();

  // A second browser context acts as the admin, so the student's page is untouched.
  const adminContext = await browser.newContext();
  const adminPage = await adminContext.newPage();
  await login(adminPage);
  const title = `Live Badge E2E ${Date.now()}`;
  const course = await fixture<{ id: string }>(
    await adminPage.request.post('/api/courses', {
      data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    }),
    'create course',
  );
  await fixture(await adminPage.request.post(`/api/courses/${course.id}/publish`), 'publish course');
  await fixture(
    await adminPage.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
      data: { email: TEST_STUDENT.email },
    }),
    'enrol the learner (this is what raises the notification)',
  );
  await adminContext.close();

  // No reload, no click: the count arrives on its own. The timeout is generous against the
  // ~2s check interval but far under the 60s the old poll would have taken.
  await expect.poll(unreadCount, { timeout: 20_000 }).toBeGreaterThan(before);
});
