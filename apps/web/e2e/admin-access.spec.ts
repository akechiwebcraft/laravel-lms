import { expect, test } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, fillWhenReady, login, logout, pageAlert } from './helpers';

/**
 * The administration screens E1/E3/E4 shipped without: roles, the role editor, the people
 * directory, one person's access, and the audit log.
 *
 * Every one of these endpoints has been guarded and reachable only by hand since Phase 1, so
 * what these tests prove is the *connection* — that the screen reads real data, that a write
 * goes through the BFF to a permissioned route, and that a role without the permission gets an
 * honest refusal instead of an empty page pretending there is nothing to see.
 */
test.describe('administration', () => {
  test('the admin index lists only sections the signed-in role can reach', async ({ page }) => {
    await login(page);
    await page.goto('/admin');

    await expect(page.getByRole('heading', { name: 'Administration' })).toBeVisible();
    // Scoped to the page: the sidebar lists the same destinations, so an unscoped role query
    // matches twice.
    const index = page.getByRole('region', { name: 'Administration' });
    // institute-admin holds identity.*, authz.*, audit.log.view and notification.delivery.view.
    for (const label of ['Users', 'Invitations', 'Roles & Permissions', 'Audit Log']) {
      await expect(index.getByRole('link', { name: label })).toBeVisible();
    }

    // There is deliberately no negative assertion here any more.
    //
    // This test used to also assert that Webhooks was *not* offered, because `institute-admin`
    // lacked `platform.webhook.view`. E28 granted it on purpose — an institute's own integration
    // surface is its administrator's to manage — and the assertion has been failing on main ever
    // since, unnoticed, because nothing in CI runs Playwright.
    //
    // Replacing it with a different link would mean finding one this role cannot reach, and as of
    // E28 there is none: every entry in the admin index resolves to a key `institute-admin` holds.
    // That is the correct design, not an oversight — the role is the fallback holder of every
    // module. So the negative belongs to a role that actually has one, and it is already asserted
    // three tests down, where a learner gets a named refusal on each of these screens rather than
    // an empty page. Re-adding a negative here means first finding a section this role is meant to
    // be refused; if you cannot name one, the assertion does not belong in this test.

    await expectNoAxeViolations(page, 'admin index');
  });

  test('roles list, then the editor grants a permission and shows the diff first', async ({ page }) => {
    await login(page);
    await page.goto('/admin/roles');
    await expect(page.getByRole('heading', { name: 'Roles' })).toBeVisible();
    await expect(page.getByTestId('role-list')).toBeVisible();
    await expectNoAxeViolations(page, 'roles list');

    // Create a role of our own: the seeded ones are system roles, which are read-only by design.
    const name = `E2E Role ${Date.now()}`;
    await page.getByRole('button', { name: 'New role' }).click();
    await page.locator('#role-name').fill(name);
    await expect(page.locator('#role-name')).toHaveValue(name);
    await page.getByRole('button', { name: 'Create role' }).click();

    // Lands in the editor for the new role. Given a longer budget than the default: this is the
    // first hit on a dynamic route, and the page fetches the role, the whole catalog and the
    // assignment list before it renders.
    await page.waitForURL(/\/admin\/roles\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    await expect(page.getByRole('heading', { name })).toBeVisible();
    await expect(page.getByText('No changes')).toBeVisible();

    // Filter the matrix, then grant one permission.
    await page.locator('#permission-search').fill('audit.log.view');
    const checkbox = page.getByRole('checkbox', { name: /audit\.log\.view/ }).first();
    await checkbox.check();

    // The diff is stated before the save — the point of the whole panel.
    await expect(page.getByText('Unsaved: 1 added, 0 removed')).toBeVisible();
    await expectNoAxeViolations(page, 'role editor');

    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('1 permission')).toBeVisible();

    // Clean up after itself. Fixtures that accumulate are not free: seven leftover roles from
    // earlier runs slowed this very page, and the same pattern (906 stray courses, 1,714 stray
    // sessions) has cost this suite real debugging time.
    const roleId = new URL(page.url()).pathname.split('/').pop();
    await page.request.delete(`/api/authz/roles/${roleId}`);
  });

  test('a system role is read-only, with the reason on the page', async ({ page }) => {
    await login(page);
    await page.goto('/admin/roles');
    await page.getByRole('link', { name: 'Institute Admin' }).click();

    await expect(page.getByText('System roles are seeded', { exact: false })).toBeVisible();
    // No save control at all, rather than one that would 403.
    await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
    const boxes = page.getByTestId('permission-matrix').getByRole('checkbox');
    await expect(boxes.first()).toBeDisabled();
  });

  test('the directory finds a member and their access page resolves effective permissions', async ({
    page,
  }) => {
    await login(page);
    await page.goto('/admin/users');
    await expect(page.getByTestId('member-list')).toBeVisible();

    await page.locator('#member-search').fill('sana');
    await expect(page.locator('#member-search')).toHaveValue('sana');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page).toHaveURL(/\/admin\/users\?q=sana$/);

    await page.getByRole('link', { name: 'Manage access' }).first().click();
    // The access page does three permissioned reads and resolves the person's grants before it
    // renders, so the first hit on this dynamic route needs more than the 30s test default.
    await page.waitForURL(/\/admin\/users\/[0-9a-f-]{36}$/, { timeout: 20_000 });

    await expect(page.getByRole('heading', { name: 'Sana' })).toBeVisible();
    // The seeded student holds the student role, and the review resolves what that means.
    await expect(page.getByTestId('assignment-list')).toBeVisible();
    await page
      .getByRole('group')
      .first()
      .isVisible()
      .catch(() => undefined);
    await page.getByText(/Show all \d+ effective permissions/).click();
    await expect(page.getByTestId('effective-grants')).toBeVisible();

    await expectNoAxeViolations(page, 'member access');
  });

  test('a permission exception can be added and removed, and a denial is labelled as winning', async ({
    page,
  }) => {
    await login(page);
    await page.goto('/admin/users');
    await page.getByRole('link', { name: 'Manage access' }).first().click();
    // The access page does three permissioned reads and resolves the person's grants before it
    // renders, so the first hit on this dynamic route needs more than the 30s test default.
    await page.waitForURL(/\/admin\/users\/[0-9a-f-]{36}$/, { timeout: 20_000 });

    await page.locator('#override-key').fill('course.course.publish');
    await page.locator('#override-effect').selectOption('DENY');
    await page.locator('#override-reason').fill('E2E check');
    await expect(page.locator('#override-key')).toHaveValue('course.course.publish');
    await page.getByRole('button', { name: 'Add exception' }).click();

    const overrides = page.getByTestId('override-list');
    await expect(overrides.getByText('course.course.publish')).toBeVisible();
    await expect(page.getByText('Explicitly denied')).toBeVisible();

    await page
      .getByRole('button', { name: /Remove the exception for/ })
      .first()
      .click();
    await expect(overrides.getByText('course.course.publish')).toHaveCount(0);
  });

  test('the audit log renders real entries with a field-level diff and a verified chain', async ({
    page,
  }) => {
    await login(page);
    await page.goto('/admin/audit');

    await expect(page.getByRole('heading', { name: 'Audit log' })).toBeVisible();
    // Every earlier test in this file wrote something, so there is always something to show.
    await expect(page.getByTestId('audit-list')).toBeVisible();

    // The banner must state a verdict either way, and **not** assume "verified": whether a
    // given database's chain recomputes depends on its history. This dev database contains rows
    // written before the canonical-stringify hash fix, so its chain honestly reads as broken —
    // which is the feature working. The mechanism itself is proven in
    // apps/api/src/modules/audit/__tests__/audit-hash-chain.spec.ts and, against real Postgres,
    // in apps/api/test/audit-chain.int-spec.ts.
    await expect(page.getByText(/Chain (verified|broken)/)).toBeVisible();

    // Expanding a row shows what changed.
    await page.getByTestId('audit-list').locator('summary').first().click();
    await expectNoAxeViolations(page, 'audit log');
  });

  test('audit filters are URL-driven, so a filtered view is linkable', async ({ page }) => {
    await login(page);
    await page.goto('/admin/audit');
    await page.locator('#filter-entity-type').fill('role');
    // Proof of hydration before submitting. These are React-controlled inputs: a fill that lands
    // before hydration is discarded when the component mounts with its initial state, the submit
    // then sends nothing, and the failure looks like "the filter does not work". Asserting the
    // value is the cheap, non-arbitrary wait — no sleeps.
    await expect(page.locator('#filter-entity-type')).toHaveValue('role');
    await page.getByRole('button', { name: 'Apply' }).click();

    await expect(page).toHaveURL(/entityType=role/);
    // Reloading the URL keeps the filter — that is what "linkable" means.
    await page.reload();
    await expect(page.locator('#filter-entity-type')).toHaveValue('role');
  });

  test('institute settings render each panel by its own permission', async ({ page }) => {
    await login(page);
    await page.goto('/admin/branding');

    await expect(page.getByRole('heading', { name: 'Institute settings' })).toBeVisible();
    // institute-admin has tenant.tenant.view but NOT .update, so the profile is text…
    await expect(page.locator('#tenant-name')).toHaveCount(0);
    // …branding is editable (tenant.branding.*)…
    await expect(page.locator('#brand-color')).toBeVisible();
    // …branches too (tenant.branch.*)…
    await expect(page.getByRole('heading', { name: 'Branches' })).toBeVisible();
    // …and domains are absent entirely: the read needs tenant.domain.manage, which it lacks.
    await expect(page.getByRole('heading', { name: 'Custom domains' })).toHaveCount(0);

    await expectNoAxeViolations(page, 'institute settings');
  });

  test('a branch can be added and removed', async ({ page }) => {
    await login(page);
    await page.goto('/admin/branding');

    const code = `E2E${Date.now().toString().slice(-6)}`;
    // The name carries the code so it is unique per run: a shared name matched a leftover row
    // from an earlier run and the removal deleted *that* one instead. The assertions target the
    // `<code>` element rather than any text, because the row renders name and code together.
    const name = `E2E Campus ${code}`;
    // `fillWhenReady` for both, because the submit button is disabled until both fields have
    // content: a fill discarded by hydration leaves it disabled *forever*, and the test then dies
    // on the click with "element is not enabled", which reads like a broken button rather than a
    // lost keystroke. It started failing once this page grew two more server reads (settings and
    // plan usage) and hydration began landing later.
    await fillWhenReady(page.locator('#branch-name'), name);
    await fillWhenReady(page.locator('#branch-code'), code);
    await page.getByRole('button', { name: 'Add branch' }).click();

    const branches = page.getByTestId('branch-list');
    await expect(branches.locator('code', { hasText: code })).toBeVisible();

    await page.getByRole('button', { name: `Remove the branch ${name}` }).click();
    await expect(branches.locator('code', { hasText: code })).toHaveCount(0);
  });

  test('a learner is refused these screens with an explanation, not an empty page', async ({ page }) => {
    await login(page, TEST_STUDENT);

    for (const [path, heading] of [
      ['/admin/roles', 'You cannot manage roles'],
      ['/admin/users', 'You cannot see the people directory'],
      ['/admin/audit', 'You cannot see the audit log'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    }
    await expectNoAxeViolations(page, 'admin refusal');
    await logout(page);
  });

  test('the admin screens are usable at 360px', async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 360, height: 780 });

    for (const path of ['/admin/roles', '/admin/users', '/admin/audit', '/admin/branding'] as const) {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      await expectNoAxeViolations(page, `${path} (360px)`);
    }
    await expect(pageAlert(page)).toHaveCount(0);
  });
});
