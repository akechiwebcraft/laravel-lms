import { expect, test } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout } from './helpers';

/**
 * Admin email delivery log (E11.6). An admin enrols the student — the producer writes an
 * EMAIL outbox row — then opens /admin/deliveries and sees that row with its status pill
 * and recipient. A student has no `notification.delivery.view` grant and gets the honest
 * no-access state (the API's 403, not a blank page). Retry semantics are proven in
 * apps/api/test/notification.int-spec.ts; this proves the admin surface is wired + accessible.
 */
test('the admin sees the outbox row in the delivery log; a student is denied', async ({ page }) => {
  const stamp = Date.now();
  const title = `Delivery E2E ${stamp}`;

  await login(page); // admin builds + enrols → an EMAIL delivery row for the student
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

  // The delivery log shows the row the enrolment just queued, newest first.
  await page.goto('/admin/deliveries');
  await expect(page.getByRole('heading', { name: 'Email Deliveries' })).toBeVisible();
  const row = page
    .getByTestId('delivery-row')
    .filter({ hasText: `You were enrolled in “${title}”` })
    .first();
  await expect(row).toBeVisible();
  await expect(row).toContainText(TEST_STUDENT.email);
  await expect(row.getByTestId('delivery-status')).toBeVisible();

  await expectNoAxeViolations(page, 'delivery log');

  // The status filter is URL-driven and keeps the page honest for empty filters.
  await page.goto('/admin/deliveries?status=FAILED');
  await expect(page.getByRole('heading', { name: 'Email Deliveries' })).toBeVisible();

  await logout(page);

  // A student holds no notification.delivery.view → the honest no-access state.
  await login(page, TEST_STUDENT);
  await page.goto('/admin/deliveries');
  await expect(page.getByText("You don't have access to the delivery log")).toBeVisible();
});
