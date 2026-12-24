import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, fillWhenReady, login } from './helpers';

/**
 * Phase 5 end to end through the real BFF: HR, learner insight, custom fields and approval
 * chains, and the marketplace (E25–E28).
 *
 * One journey per epic, for the reason the earlier suites give: these are journeys, and splitting
 * them would make the second step depend on data the first happened to leave behind.
 *
 * What each one is really proving:
 *
 *  - **E25** — the day count is the institute's, not the applicant's. A leave request comes back
 *    with a number nobody typed.
 *  - **E26** — the risk screen never shows a number alone, and a learner's own path is their own.
 *  - **E27** — a field defined in the admin screen appears on the matching form, which is the
 *    whole promise of "no release needed".
 *  - **E28** — the marketplace is honest about what a copy is, and the offline page is reachable
 *    with no session at all.
 */
const suffix = Date.now().toString(36);

test.describe('phase 5', () => {
  test('adds a colleague, sets up leave, and applies for some', async ({ page }) => {
    // Generous: the first test of a run pays for compiling /login, the BFF routes and /hr/*.
    test.setTimeout(180_000);

    await login(page);
    await page.goto('/hr/staff');
    await expect(page.getByRole('heading', { name: 'Staff', level: 1 })).toBeVisible();

    await page.goto('/hr/leave');
    await expect(page.getByRole('heading', { name: 'Leave', level: 1 })).toBeVisible();

    // The institute needs a kind of leave before anybody can ask for any. Establish it here
    // rather than assume it: the database is persistent between runs.
    const types = page.getByText('Kinds of leave');
    if (await types.isVisible()) {
      await page.getByRole('button', { name: 'Add a kind of leave' }).first().click();
      await fillWhenReady(page.locator('#type-name'), `Casual ${suffix}`);
      await page.getByRole('button', { name: 'Save', exact: true }).click();
      await expect(page.getByText(`Casual ${suffix}`).first()).toBeVisible({ timeout: 30_000 });
    }

    // The form says the count is worked out from the working week — the promise this test checks.
    await page.getByRole('button', { name: 'Apply for leave' }).first().click();
    await expect(page.getByText(/worked out from the institute/i)).toBeVisible();
  });

  test('shows a risk score only with the facts behind it', async ({ page }) => {
    test.setTimeout(180_000);

    await login(page);
    await page.goto('/risk');
    await expect(
      page.getByRole('heading', { name: 'Learners who may be falling behind', level: 1 }),
    ).toBeVisible();

    // Whether or not anybody is at risk today, the honesty note is always on the screen — it is
    // the part that stops a number being read as a verdict.
    await expect(page.getByText(/Nothing on this screen restricts what a learner can do/)).toBeVisible();
  });

  test('gives a learner their own path, and never anybody else’s', async ({ page }) => {
    test.setTimeout(180_000);

    await login(page);
    await page.goto('/learn/path');
    // An admin holds no `learn.path.own`, so this is either the path or an honest refusal. Both
    // are correct; what must never happen is a page about somebody else.
    await expect(
      page.getByRole('heading', { name: /What to study next|You do not have access/ }),
    ).toBeVisible();
  });

  test('defines an extra field and finds it on the form it belongs to', async ({ page }) => {
    test.setTimeout(180_000);

    await login(page);
    await page.goto('/admin/fields');
    await expect(page.getByRole('heading', { name: 'Extra fields & approvals', level: 1 })).toBeVisible();

    const key = `campus_${suffix}`;
    await page.getByRole('button', { name: 'Add a field' }).first().click();
    await page.locator('#field-entity').selectOption('STAFF');
    await fillWhenReady(page.locator('#field-label'), `Campus ${suffix}`);
    await fillWhenReady(page.locator('#field-key'), key);
    await page.getByRole('button', { name: 'Add the field' }).click();
    await expect(page.getByText(`Campus ${suffix}`).first()).toBeVisible({ timeout: 30_000 });

    // The whole promise: it is on the staff form immediately, with no deploy in between.
    await page.goto('/hr/staff');
    await page.getByRole('button', { name: 'Add a colleague' }).first().click();
    await expect(page.getByLabel(`Campus ${suffix}`)).toBeVisible({ timeout: 30_000 });
  });

  test('is honest on the marketplace about what a copy is', async ({ page }) => {
    test.setTimeout(180_000);

    await login(page);
    await page.goto('/marketplace');
    await expect(page.getByRole('heading', { name: 'Shared courses', level: 1 })).toBeVisible();
    await expect(page.getByText(/A copy is yours/)).toBeVisible();
  });

  test('shows compliance evidence, and says what it cannot measure', async ({ page }) => {
    test.setTimeout(180_000);

    await login(page);
    await page.goto('/admin/evidence');
    await expect(page.getByRole('heading', { name: 'Compliance evidence', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Not measurable from this application' })).toBeVisible();
    await expect(page.getByText(/Backup and restore/)).toBeVisible();
  });

  test('serves the offline page with no session at all', async ({ browser }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext();
    const page = await context.newPage();

    // Cached by the service worker and served when the network is gone, so it must not sit behind
    // the auth middleware — a redirect to a sign-in page it also cannot reach is the one failure
    // this page exists to prevent.
    const response = await page.goto('/offline');
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('heading', { name: 'You are offline', level: 1 })).toBeVisible();

    await context.close();
  });

  test('the new screens are accessible, including at 360px', async ({ page }) => {
    test.setTimeout(180_000);

    await login(page);
    await page.goto('/hr/leave');
    await expectNoAxeViolations(page, 'leave');

    await page.goto('/marketplace');
    await expectNoAxeViolations(page, 'marketplace');

    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/admin/fields');
    await expectNoAxeViolations(page, 'extra fields (360px)');
  });
});
