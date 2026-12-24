import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, login } from './helpers';

/**
 * Course outline authoring (E6.2) through the real BFF → API → DB.
 *
 * Builds a module → unit → lesson tree on a fresh course entirely through the keyboard-
 * accessible editor (no drag-and-drop), and checks the page is axe-clean. The course is
 * created via the API to keep the test focused on the structure surface.
 */
test.describe('course structure editor', () => {
  test('admin builds a module → unit → lesson outline', async ({ page }) => {
    await login(page);

    const title = `Structure E2E ${Date.now()}`;
    const created = await page.request.post('/api/courses', {
      data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    expect(created.ok()).toBeTruthy();
    const course = (await created.json()) as { id: string };

    await page.goto(`/admin/courses/${course.id}`);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();

    // Add a module (empty state → inline adder).
    await page.getByRole('button', { name: 'Add module' }).click();
    await page.getByLabel('Add module').fill('Getting Started');
    await page.getByRole('button', { name: 'Add module' }).click();
    await expect(page.getByRole('heading', { name: 'Getting Started' })).toBeVisible();

    // Add a unit under the module.
    await page.getByRole('button', { name: 'Add unit' }).click();
    await page.getByLabel('Add unit').fill('Week 1');
    await page.getByRole('button', { name: 'Add unit' }).click();
    await expect(page.getByRole('heading', { name: 'Week 1' })).toBeVisible();

    // Add a lesson under the unit (with a kind).
    await page.getByRole('button', { name: 'Add lesson' }).click();
    await page.getByLabel('Add lesson').fill('Welcome video');
    await page.getByRole('button', { name: 'Add lesson' }).click();
    await expect(page.getByText('Welcome video')).toBeVisible();
  });

  test('outline page has no axe violations (desktop + 360px)', async ({ page }) => {
    await login(page);
    const created = await page.request.post('/api/courses', {
      data: { title: `Axe Outline ${Date.now()}`, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    const course = (await created.json()) as { id: string };

    await page.goto(`/admin/courses/${course.id}`);
    await expect(
      page.getByRole('heading', { name: 'Course outline' }).or(page.getByText('Course outline')),
    ).toBeVisible();
    await expectNoAxeViolations(page, 'course outline (desktop)');

    await page.setViewportSize({ width: 360, height: 780 });
    await page.reload();
    await expectNoAxeViolations(page, 'course outline (360px)');
  });
});
