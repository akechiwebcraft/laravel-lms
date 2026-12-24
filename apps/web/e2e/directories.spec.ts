import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, login } from './helpers';

/**
 * The learner and teacher directories — the two nav destinations that used to be `<ModuleStub />`s.
 *
 * The point of the suite is the pair of claims the stub page used to make: that the link is real
 * and that what it leads to is a screen, not a 404. Both are asserted here at desktop and at
 * 360px, with an axe scan, because a table is exactly the kind of thing that passes review and
 * fails a screen reader.
 */
test.describe('people directories', () => {
  test('students lists learners with their progress', async ({ page }) => {
    await login(page);
    await page.goto('/students');

    await expect(page.getByRole('heading', { name: 'Students', level: 1 })).toBeVisible();
    // The seed enrols demo learners, so the table renders rather than the empty state.
    await expect(page.getByRole('table')).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Student' })).toBeVisible();
    // An institute admin holds `learn.enrollment.view`, so the teaching columns come with it.
    await expect(page.getByRole('columnheader', { name: 'Overall progress' })).toBeVisible();

    await expectNoAxeViolations(page, 'student directory');
  });

  test('the search is URL-driven, so a filtered list is linkable', async ({ page }) => {
    await login(page);
    await page.goto('/students?q=zzzznobody');

    await expect(page.getByRole('heading', { name: 'Nobody matches that search' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Clear the search' })).toBeVisible();
  });

  test('teachers lists who teaches and what they authored', async ({ page }) => {
    await login(page);
    await page.goto('/teachers');

    await expect(page.getByRole('heading', { name: 'Teachers', level: 1 })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Courses authored' })).toBeVisible();
    // Employment records live in HR; this screen signposts rather than duplicating them.
    await expect(page.getByRole('link', { name: /Employment records/ })).toBeVisible();

    await expectNoAxeViolations(page, 'teacher directory');
  });

  test('both directories are usable at 360px', async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 360, height: 780 });

    await page.goto('/students');
    await expect(page.getByRole('heading', { name: 'Students', level: 1 })).toBeVisible();
    await expectNoAxeViolations(page, 'student directory (360px)');

    await page.goto('/teachers');
    await expect(page.getByRole('heading', { name: 'Teachers', level: 1 })).toBeVisible();
    await expectNoAxeViolations(page, 'teacher directory (360px)');
  });
});
