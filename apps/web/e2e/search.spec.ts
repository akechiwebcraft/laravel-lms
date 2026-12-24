import { expect, test } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout } from './helpers';

/**
 * Global search in the command palette (E10) end to end. An admin creates a draft course and
 * opens ⌘K: typing its title surfaces it as a live search result (drafts are staff-visible,
 * labelled) and Enter navigates to the admin course page. A student searching the same term
 * sees no such result — the permission trim is the API's, not the UI's. The full trim matrix
 * (learner enrolment scoping, RLS) is proven in apps/api/test/search.int-spec.ts.
 */
test.describe('global search (⌘K)', () => {
  test('an admin finds a draft course from the palette and opens it', async ({ page }) => {
    const stamp = Date.now();
    const title = `Search E2E ${stamp}`;
    await login(page);
    const cr = await page.request.post('/api/courses', {
      data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    expect(cr.ok()).toBeTruthy();
    const course = (await cr.json()) as { id: string };

    await page.getByRole('button', { name: 'Open command palette' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Command palette' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('combobox').fill(`Search E2E ${stamp}`);

    const result = dialog.getByRole('option', { name: new RegExp(title) });
    await expect(result).toBeVisible();
    await expect(result.getByText('Draft')).toBeVisible(); // status badge, staff scope

    await expectNoAxeViolations(page, 'command palette with search results');

    await result.click();
    await page.waitForURL(`**/admin/courses/${course.id}`);
  });

  test('a student searching the same term gets no draft leak', async ({ page }) => {
    const stamp = Date.now();
    const title = `Search Leak E2E ${stamp}`;
    await login(page);
    const cr = await page.request.post('/api/courses', {
      data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    expect(cr.ok()).toBeTruthy();
    await logout(page);

    await login(page, TEST_STUDENT);
    await page.getByRole('button', { name: 'Open command palette' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Command palette' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('combobox').fill(`Search Leak E2E ${stamp}`);

    // The API answers with the learner trim: the un-enrolled draft never appears.
    await expect(dialog.getByText('No results')).toBeVisible();
    await expect(dialog.getByRole('option', { name: new RegExp(title) })).toHaveCount(0);
  });
});
