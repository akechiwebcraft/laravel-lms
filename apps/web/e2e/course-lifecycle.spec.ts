import { expect, test } from '@playwright/test';
import { login } from './helpers';

/**
 * Course publishing workflow (E6.3) driven through the UI. Rajesh (institute-admin) holds
 * the whole `course.course.*` set, so the lifecycle bar offers each legal transition and
 * the status advances as he clicks. The buttons shown come from the same state machine the
 * API enforces, so a click never hits a server rejection.
 */
test.describe('course publishing workflow', () => {
  test('admin moves a course Draft → In review → Published', async ({ page }) => {
    await login(page);
    const created = await page.request.post('/api/courses', {
      data: { title: `Lifecycle E2E ${Date.now()}`, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    const course = (await created.json()) as { id: string };
    await page.goto(`/admin/courses/${course.id}`);

    // Starts as a draft.
    await expect(page.getByText('Draft')).toBeVisible();

    // Submit for review.
    await page.getByRole('button', { name: 'Submit for review' }).click();
    await expect(page.getByText('In review')).toBeVisible();

    // Approve & publish (admin holds course.course.approve).
    await page.getByRole('button', { name: 'Approve & publish' }).click();
    await expect(page.getByText('Published')).toBeVisible();

    // Once published, submit is no longer offered — the state machine hides it.
    await expect(page.getByRole('button', { name: 'Submit for review' })).toHaveCount(0);
  });
});
