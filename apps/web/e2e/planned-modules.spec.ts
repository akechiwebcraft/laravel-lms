import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, login } from './helpers';
import { PLANNED_MODULES } from '../src/config/planned-modules';

/**
 * Nav destinations for modules that are not built.
 *
 * The navigation registry has always listed the whole product, and permission gating is not the
 * same as existence: an institute admin holds `identity.user.view`, so "Students" and "Teachers"
 * were visible and led to a 404. Rule 16's answer is `<ModuleStub />` — this asserts every
 * registered path renders one, so the next unbuilt nav entry cannot quietly ship as a 404.
 */
test.describe('planned modules', () => {
  const paths = Object.keys(PLANNED_MODULES);

  // One test per path rather than a loop inside one: fourteen navigations against a dev server
  // that compiles each route on first hit does not fit in a single 30s timeout, and a failure
  // then names the wrong thing.
  for (const path of paths) {
    test(`${path} renders an honest stub, not a 404`, async ({ page }) => {
      await login(page);
      const response = await page.goto(path);
      expect(response?.status(), `${path} should not be a 404`).toBeLessThan(400);
      // The stub says what it is and names the phase it is planned for.
      await expect(page.getByText('Planned:', { exact: false })).toBeVisible();
    });
  }

  test('the batches entry signposts the course page instead of claiming to be unbuilt', async ({ page }) => {
    await login(page);
    await page.goto('/batches');

    // Batches DO exist (E8.2) — per course. A ModuleStub here would be a lie.
    await expect(page.getByRole('heading', { name: 'Batches live on the course' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Go to courses' })).toBeVisible();
    await expectNoAxeViolations(page, 'batches signpost');
  });

  test('a stub page is accessible at 360px', async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/assessments');
    await expectNoAxeViolations(page, 'planned module (360px)');
  });
});
