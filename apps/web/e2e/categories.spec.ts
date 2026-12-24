import { expect, test } from '@playwright/test';
import { acceptConfirm, expectNoAxeViolations, login } from './helpers';

/**
 * Category (taxonomy) management + course categorisation (E6.4) through the real BFF.
 */
test.describe('course categories', () => {
  test('admin creates and deletes a category', async ({ page }) => {
    await login(page);
    await page.goto('/admin/categories');
    await expect(page.getByRole('heading', { name: 'Categories', level: 1 })).toBeVisible();

    const name = `E2E Category ${Date.now()}`;
    await page.getByRole('button', { name: 'New category' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Name').fill(name);
    await dialog.getByRole('button', { name: /save/i }).click();

    await expect(dialog).toBeHidden();
    const row = page.getByRole('row', { name: new RegExp(name) });
    await expect(row).toBeVisible();

    await row.getByRole('button', { name: /^Delete:/ }).click();
    await acceptConfirm(page);
    await expect(page.getByRole('row', { name: new RegExp(name) })).toHaveCount(0);
  });

  test('a course shows its category in the list', async ({ page }) => {
    await login(page);
    const catName = `Cat ${Date.now()}`;
    const catRes = await page.request.post('/api/categories', { data: { name: catName } });
    const category = (await catRes.json()) as { id: string };
    await page.request.post('/api/courses', {
      data: { title: `Categorised ${Date.now()}`, categoryId: category.id, priceMinor: 0, currency: 'INR' },
    });

    await page.goto(`/admin/courses?categoryId=${category.id}`);
    // The filtered list shows the course with its category name.
    await expect(page.getByRole('cell', { name: catName }).first()).toBeVisible();
  });

  test('categories page has no axe violations (desktop + 360px)', async ({ page }) => {
    await login(page);
    await page.goto('/admin/categories');
    await expect(page.getByRole('heading', { name: 'Categories', level: 1 })).toBeVisible();
    await expectNoAxeViolations(page, 'categories (desktop)');

    await page.setViewportSize({ width: 360, height: 780 });
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Categories', level: 1 })).toBeVisible();
    await expectNoAxeViolations(page, 'categories (360px)');
  });
});
