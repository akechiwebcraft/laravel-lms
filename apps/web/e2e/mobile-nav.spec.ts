import { expect, test } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login } from './helpers';

/**
 * Can a phone user navigate at all?
 *
 * This suite exists because the answer was **no** for the whole of P1–P5 and every existing
 * test passed anyway. The sidebar was wrapped in `hidden md:block` and the topbar hamburger
 * only toggled the desktop rail's width, so below 768px pressing it changed nothing: there
 * was no drawer, and the command palette was the entire navigable surface. Courses, Learn,
 * Grades, Certificates and Fees were unreachable on a phone.
 *
 * The 360px axe scans did not catch it and could not have. axe evaluates what is rendered,
 * and an element that is `display: none` is simply not there to be judged — "the navigation
 * is missing" is not a rule any automated scanner has. Reachability has to be asserted by
 * *doing the thing a user would do*, which is what these tests are.
 *
 * CLAUDE.md rule 18 says verify at 360px before calling anything done. That verification is
 * this file, not a scan.
 */
const PHONE = { width: 360, height: 780 };

test.describe('mobile navigation', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize(PHONE);
  });

  test('the hamburger opens a drawer that reaches the real nav', async ({ page }) => {
    // Signed in as the **learner**, because that is who this test is about.
    //
    // It used to sign in as the default admin and then assert on "My Learning", which the admin's
    // drawer does not contain and should not: the nav is permission-filtered, and an institute
    // administrator has no learner surfaces. That assertion could never have passed — it was hidden
    // behind the `'Courses'` locator failing first on a strict-mode violation, so fixing the first
    // problem is what exposed the second.
    await login(page, TEST_STUDENT);
    await page.goto('/dashboard');

    // The rail itself must not be on screen at this width — if it were, the drawer would be
    // a second copy of it and this test would pass for the wrong reason.
    const drawer = page.getByRole('dialog', { name: /main navigation/i });
    await expect(drawer).toBeHidden();

    await page.getByRole('button', { name: /menu/i }).click();
    await expect(drawer).toBeVisible();

    // The destinations a learner actually needs, not just "some link exists".
    //
    // `exact` matters and did not used to. `getByRole` matches an accessible name by
    // case-insensitive substring, so when this was written and the nav had one "Courses" it was
    // unambiguous — and it stopped being so as the nav grew: `/courses` ("Courses"),
    // `/admin/courses` ("Manage Courses") and E28's `/marketplace` ("Shared courses") all match
    // the substring now. Three matches is a strict-mode violation, so the test failed claiming the
    // link was not visible when the truth was that three of them were. Nobody saw it, because
    // nothing in CI ran Playwright.
    await expect(drawer.getByRole('link', { name: 'Courses', exact: true })).toBeVisible();
    await expect(drawer.getByRole('link', { name: 'My Learning', exact: true })).toBeVisible();
  });

  test('a link in the drawer navigates and closes it', async ({ page }) => {
    await login(page);
    await page.goto('/dashboard');
    // Wait for the shell before opening the drawer — see the retry note below.
    await page.locator('#main').waitFor({ state: 'visible' });

    const drawer = page.getByRole('dialog', { name: /main navigation/i });

    // Retried, because a click on a freshly-opened drawer can close it without navigating.
    //
    // Measured rather than assumed: clicking the moment the drawer becomes visible, the admin's
    // drawer closes and the URL does not change; waiting ~1.5s first, the same click navigates 3
    // times out of 3. The learner's 14-link drawer survives the immediate click where the admin's
    // 40-link one does not, which is what identifies it — the drawer's subtree is still becoming
    // interactive, and the cost of that scales with how much nav the role can see.
    //
    // Same family as `fillWhenReady` and the CSV import: the action reports success and the effect
    // never happens. A real person is unlikely to tap inside 100ms of the drawer appearing, so this
    // is a test-robustness fix rather than a product one — but it is worth knowing that the window
    // exists and that it grows with the size of the navigation.
    await expect(async () => {
      if (!(await drawer.isVisible())) {
        await page.getByRole('button', { name: /menu/i }).click();
        await expect(drawer).toBeVisible({ timeout: 5_000 });
      }
      // Exact, for the reason in the test above — and here it also decides *where* the click goes:
      // without it the first substring match wins, which is a different destination.
      await drawer.getByRole('link', { name: 'Courses', exact: true }).click();
      await expect(page).toHaveURL(/\/courses$/, { timeout: 5_000 });
    }).toPass({ timeout: 40_000 });

    // A drawer still covering the page you just navigated to is the classic mobile-nav bug.
    await expect(drawer).toBeHidden();
  });

  test('Escape closes the drawer and returns focus to the trigger', async ({ page }) => {
    await login(page);
    await page.goto('/dashboard');

    const trigger = page.getByRole('button', { name: /menu/i });
    await trigger.click();
    await expect(page.getByRole('dialog', { name: /main navigation/i })).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: /main navigation/i })).toBeHidden();
    // Without this the keyboard user is dropped at the top of the document and has to tab back in.
    await expect(trigger).toBeFocused();
  });

  test('the drawer is reachable and operable by keyboard alone', async ({ page }) => {
    await login(page);
    await page.goto('/dashboard');

    // No mouse anywhere in this test: tab until the menu button has focus, then press it.
    const trigger = page.getByRole('button', { name: /menu/i });
    for (let i = 0; i < 15 && !(await trigger.evaluate((el) => el === document.activeElement)); i++) {
      await page.keyboard.press('Tab');
    }
    await expect(trigger).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: /main navigation/i })).toBeVisible();
    // Focus is moved into the drawer, so the next Tab walks the nav rather than the page behind it.
    const focusedInDrawer = await page.evaluate(
      () => document.activeElement?.closest('[role="dialog"]') !== null,
    );
    expect(focusedInDrawer).toBe(true);
  });

  test('the open drawer has no axe violations', async ({ page }) => {
    await login(page);
    await page.goto('/dashboard');
    await page.getByRole('button', { name: /menu/i }).click();
    await expect(page.getByRole('dialog', { name: /main navigation/i })).toBeVisible();
    await expectNoAxeViolations(page, 'mobile nav drawer (360px)');
  });
});
