import { expect, test } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout } from './helpers';

/**
 * In-app notifications (E11.1) end to end. An admin publishes a course and enrols the
 * student — the enrolment producer writes a "you were enrolled" notification in the same
 * transaction. The student then sees the topbar bell badge, opens the popover, reads the
 * notification, and "Mark all read" clears the badge. Per-user scoping and RLS are proven
 * in apps/api/test/notification.int-spec.ts; this proves the surface is wired and accessible.
 */
test('the student sees, opens and clears an enrolment notification', async ({ page }) => {
  const stamp = Date.now();
  const title = `Notify E2E ${stamp}`;

  await login(page); // admin builds + enrols
  const cr = await page.request.post('/api/courses', {
    data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
  });
  expect(cr.ok()).toBeTruthy();
  const course = (await cr.json()) as { id: string };
  await page.request.post(`/api/courses/${course.id}/publish`);
  const er = await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
    data: { email: TEST_STUDENT.email },
  });
  expect(er.ok()).toBeTruthy();
  await logout(page);

  await login(page, TEST_STUDENT);

  // The badge shows at least one unread (other tests may have produced more).
  const bell = page.getByTestId('notification-bell');
  await expect(page.getByTestId('notification-badge')).toBeVisible();

  await bell.click();
  const popover = page.getByRole('region', { name: 'Notifications' });
  await expect(popover).toBeVisible();
  await expect(popover.getByText(`You were enrolled in “${title}”`)).toBeVisible();

  await expectNoAxeViolations(page, 'notification popover');

  // Mark everything read → the badge disappears (and stays gone on refetch).
  await popover.getByRole('button', { name: 'Mark all read' }).click();
  await expect(page.getByTestId('notification-badge')).toHaveCount(0);

  // The popover stays open; clicking the notification navigates to the learner course page.
  await popover.getByText(`You were enrolled in “${title}”`).click();
  await page.waitForURL(`**/learn/courses/${course.id}`);
});
