import { expect, test } from '@playwright/test';
import { acceptConfirm, expectNoAxeViolations, login } from './helpers';

/**
 * Course management journey (E6, first Core-LMS slice), through the real BFF → API → DB.
 *
 * Rajesh (institute-admin) holds course.course.* so he sees the "Manage Courses" surface,
 * can create through the dialog, sees the row appear, and can delete it. The page is
 * axe-clean at desktop and 360px. Permission enforcement itself is proven server-side
 * (unit + integration + the live 401/403 matrix); here we prove the surface works and is
 * accessible.
 */
test.describe('course management', () => {
  test('admin can create and delete a course', async ({ page }) => {
    await login(page);
    await page.goto('/admin/courses');
    await expect(page.getByRole('heading', { name: 'Courses', level: 1 })).toBeVisible();

    // A title unique to this run so parallel workers / reruns don't collide.
    const title = `E2E Course ${Date.now()}`;

    await page.getByRole('button', { name: /new course/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Title').fill(title);
    await dialog.getByLabel('Price (major units)').fill('499');
    await dialog.getByRole('button', { name: /save/i }).click();

    // The dialog closes and the new course appears in the table.
    await expect(dialog).toBeHidden();
    const row = page.getByRole('row', { name: new RegExp(title) });
    await expect(row).toBeVisible();

    // Delete it, confirming the browser dialog, and it disappears.
    await row.getByRole('button', { name: /^Delete:/ }).click();
    await acceptConfirm(page);
    await expect(page.getByRole('row', { name: new RegExp(title) })).toHaveCount(0);
  });

  test('courses page has no axe violations (desktop + 360px)', async ({ page }) => {
    await login(page);
    await page.goto('/admin/courses');
    await expect(page.getByRole('heading', { name: 'Courses', level: 1 })).toBeVisible();
    await expectNoAxeViolations(page, 'courses (desktop)');

    await page.setViewportSize({ width: 360, height: 780 });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Courses', level: 1 })).toBeVisible();
    await expectNoAxeViolations(page, 'courses (360px)');
  });
});
