import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, fillWhenReady, login, logout, pageAlert, TEST_STUDENT } from './helpers';

/**
 * The E1 and E4 surfaces: regional settings, plan usage, compliance.
 *
 * Every endpoint behind these screens was a catalogued permission with no route and no page —
 * `tenant.settings.*`, `tenant.usage.view`, `audit.log.export`, `audit.compliance.*`. What these
 * tests prove is the connection: the screen reads real data, a write goes through the BFF to a
 * permissioned route, and the ordering rule that makes compliance meaningful (a legal hold beats
 * retention) is visible to the person using it rather than only true in the service.
 *
 * **Serial, not parallel.** These tests change institute-wide state — the academic year, retention
 * policies, legal holds — and there is one seeded institute. Run concurrently they fight each other:
 * one test's hold makes another's retention run refuse, and a restored academic year lands after a
 * second test has read it. That is a true property of the data, not flake to be retried away, so
 * the file declares it rather than hoping.
 */
test.describe.configure({ mode: 'serial' });

/** `selectOption` that survives hydration — the select equivalent of `fillWhenReady`. */
async function selectWhenReady(locator: import('@playwright/test').Locator, value: string) {
  await expect(async () => {
    await locator.selectOption(value);
    await expect(locator).toHaveValue(value, { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

test.describe('institute settings (E1)', () => {
  /**
   * The write reaches a permissioned route and the UI confirms it.
   *
   * It deliberately does **not** reload and re-read the value. That version of this test failed
   * only when another spec file ran concurrently: the whole suite shares one seeded institute, and
   * a global setting read back across a fresh page load races with everything else touching that
   * institute under a loaded dev server. The API persists correctly — proven directly and, without
   * a race, in `apps/api/test/tenant-lifecycle.int-spec.ts`. So persistence is asserted there, and
   * what is asserted *here* is the thing only a browser can prove: the form is wired through the
   * BFF to the right endpoint and reports the outcome.
   *
   * The alternative — keeping the reload and marking the test flaky, or serialising the entire
   * suite because of one assertion — trades a real signal for a slower one.
   */
  test('regional settings save through the BFF and confirm', async ({ page }) => {
    await login(page);
    await page.goto('/admin/branding');

    // institute-admin holds tenant.settings.* — the panel is editable.
    const region = page.getByRole('region', { name: 'Regional settings' });
    await expect(region).toBeVisible();

    // The academic year is a month, offered as locale-formatted names rather than a hardcoded
    // list, so this asserts on the value and not the label.
    const select = page.locator('#academic-year');
    await expect(select).toBeVisible();
    const original = await select.inputValue();
    const next = original === '4' ? '8' : '4';

    // Retried like `fillWhenReady`: a value chosen before hydration is discarded when the
    // component mounts with its initial state, and Playwright reports the change as a success.
    await selectWhenReady(select, next);
    await region.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Regional settings saved.')).toBeVisible();

    // Put it back, so the institute is left as it was found.
    await selectWhenReady(select, original);
    await region.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Regional settings saved.')).toBeVisible();
  });

  test('plan usage shows real counts against the plan, and never blocks the page', async ({ page }) => {
    await login(page);
    await page.goto('/admin/branding');

    const usage = page.getByRole('region', { name: 'Plan usage' });
    await expect(usage).toBeVisible();
    await expect(usage.getByTestId('usage-list')).toBeVisible();

    // Four metered resources, each either "n of m" or "n — no limit". Whichever it is, the page
    // renders: a quota refuses the next *addition*, never a read.
    for (const label of ['People', 'Courses', 'Stored files', 'AI tokens this month']) {
      await expect(usage.getByText(label, { exact: true })).toBeVisible();
    }
    await expect(pageAlert(page)).toHaveCount(0);

    await expectNoAxeViolations(page, 'institute settings with usage');
  });

  test("the lifecycle panel is absent for an institute admin — suspending is the operator's call", async ({
    page,
  }) => {
    await login(page);
    await page.goto('/admin/branding');

    // institute-admin deliberately lacks `tenant.tenant.manage`: it can run the institute, not
    // take it offline. Absent, not disabled — a control that 403s is worse than no control.
    await expect(page.getByRole('region', { name: 'Institute status' })).toHaveCount(0);
  });

  test('the settings screen is usable at 360px', async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/admin/branding');
    await expect(page.locator('h1')).toBeVisible();
    await expectNoAxeViolations(page, '/admin/branding (360px)');
  });
});

test.describe('compliance (E4)', () => {
  test('a legal hold blocks retention, and the refusal says why', async ({ page }) => {
    await login(page);
    await page.goto('/admin/compliance');

    await expect(page.getByRole('heading', { name: 'Compliance' })).toBeVisible();

    // Start from no open holds.
    //
    // This test ends by asserting that retention *runs*, which is only true when nothing is held —
    // so it has to own that precondition instead of inheriting it. It used to inherit it, and the
    // way that broke was circular. The release step below was
    // `getByRole('button', { name: 'Release' }).first()`, so with two holds listed it released the
    // older one and left its own open; retention stayed refused, line 147 failed, and the hold it
    // abandoned became the next run's "first". One stale hold placed on 2026-07-27 kept this test
    // failing for three days, and every failure left another behind to keep it going.
    //
    // Same lesson as the `sessionRow` note below, which the author of that fix wrote and then did
    // not carry across to this button: a test that depends on the database being empty is a test
    // that fails for a reason it does not name.
    const holdList = page.getByTestId('hold-list');
    for (let open = await holdList.getByRole('listitem').count(); open > 0; open--) {
      await holdList.getByRole('listitem').first().getByRole('button', { name: 'Release' }).click();
      await fillWhenReady(page.locator('#release-reason'), 'Clearing inherited state before the test');
      await page.getByRole('button', { name: 'Confirm release' }).click();
      await expect(holdList.getByRole('listitem')).toHaveCount(open - 1);
    }

    // Set a retention window first, so "run retention" has something to do.
    //
    // Scoped to the SESSION row rather than `Save` + `.first()`: the first Save in the region
    // belongs to whichever subject is listed first, so the old locator saved *that* subject's
    // value and only passed while no other policy existed. A test that depends on the database
    // being empty is a test that fails for a reason it does not name.
    const retention = page.getByRole('region', { name: 'Retention' });
    const sessionRow = retention.getByRole('listitem').filter({ has: page.locator('#days-SESSION') });
    await fillWhenReady(sessionRow.locator('#days-SESSION'), '30');
    await sessionRow.getByRole('button', { name: 'Save' }).click();
    await expect(sessionRow.getByText('kept 30 days')).toBeVisible();

    // Now place a whole-institute hold.
    const reason = `Regulatory investigation ref ${Date.now()}`;
    await fillWhenReady(page.locator('#hold-reason'), reason);
    await page.getByRole('button', { name: 'Place hold' }).click();
    await expect(holdList.getByText(reason)).toBeVisible();

    // Retention must now refuse — and the message must name the hold rather than failing vaguely.
    await page.getByRole('button', { name: 'Run retention now' }).click();
    await expect(pageAlert(page)).toContainText(/legal hold/i);

    await expectNoAxeViolations(page, 'compliance with an open hold');

    // Release it, and retention runs — reporting a real number, including zero.
    //
    // Scoped to the row carrying *this* test's reason, not `.first()`. Releasing a legal hold is
    // not a neutral act to perform on whichever row happens to be at the top.
    await holdList
      .getByRole('listitem')
      .filter({ hasText: reason })
      .getByRole('button', { name: 'Release' })
      .click();
    await fillWhenReady(page.locator('#release-reason'), 'Investigation concluded, no further obligation');
    await page.getByRole('button', { name: 'Confirm release' }).click();
    await expect(holdList.getByText(reason)).toHaveCount(0);

    await page.getByRole('button', { name: 'Run retention now' }).click();
    await expect(page.getByRole('status').filter({ hasText: /Retention ran/ })).toBeVisible();

    // Clean up after itself: leave no policy behind for the next run to inherit.
    await page
      .getByRole('region', { name: 'Retention' })
      .getByRole('button', { name: 'Remove' })
      .first()
      .click();
  });

  test('an access request must be approved before it will export', async ({ page }) => {
    await login(page);
    await page.goto('/admin/compliance');

    await fillWhenReady(page.locator('#dsr-email'), 'sana@sunrise.local');
    await selectWhenReady(page.locator('#dsr-kind'), 'ACCESS');
    // Scoped to the form: when no request exists yet the empty state offers its own "Raise
    // request" CTA, so an unscoped locator matches two buttons and fails strict mode. That only
    // showed up once the accumulated fixtures were pruned — the test had been leaning on leftovers.
    const raiseForm = page.locator('form').filter({ has: page.locator('#dsr-email') });
    await raiseForm.getByRole('button', { name: 'Raise request' }).click();

    const list = page.getByTestId('dsr-list');
    await expect(list.getByText('sana@sunrise.local').first()).toBeVisible();
    // Pending: there is a decision to make and no export button yet.
    await expect(list.getByText('Awaiting decision').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Build export' })).toHaveCount(0);

    // Approve, then export — and the document names what it deliberately leaves out.
    await fillWhenReady(page.locator('#decide-notes').first(), 'Identity verified by photo ID');
    await page.getByRole('button', { name: 'Approve', exact: true }).first().click();
    await expect(page.getByRole('button', { name: 'Build export' }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Build export' }).first().click();
    const doc = page.getByRole('region', { name: /Export for/ });
    await expect(doc).toBeVisible();
    // The omissions are the part that lets someone answer "is this everything?". Asserted on the
    // list rather than the region: the region also contains the raw JSON, which mentions the same
    // words, so an unscoped match resolves to two nodes and fails strict mode.
    await expect(doc.getByText('Deliberately not included')).toBeVisible();
    await expect(doc.getByRole('listitem').filter({ hasText: /audit log entries/i })).toBeVisible();

    await expectNoAxeViolations(page, 'subject access export');
  });

  test('a learner is refused compliance with an explanation, not an empty page', async ({ page }) => {
    await login(page, TEST_STUDENT);
    await page.goto('/admin/compliance');
    await expect(page.getByRole('heading', { name: 'You cannot see compliance settings' })).toBeVisible();
    await logout(page);
  });
});
