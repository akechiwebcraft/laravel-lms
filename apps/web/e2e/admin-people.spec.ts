import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, fillWhenReady, login, pageAlert } from './helpers';

/**
 * People administration (E2).
 *
 * The directory existed as a read-only list because the write endpoints did not. Nine catalogued
 * permissions now have routes and screens: add, edit, suspend, remove, import, export, plus a
 * person's devices. These tests prove the connection and, more importantly, the two rules that
 * protect people from an administrator's mistake:
 *
 *  - You cannot suspend or remove yourself.
 *  - The email address is the account's identity across institutes and is never editable here.
 *
 * Serial, not parallel: these tests invite people and change one person's record against a single
 * seeded institute, so run concurrently the seat count and the directory shift under each other.
 * That is a property of the data, not flake to be retried away.
 */
test.describe.configure({ mode: 'serial' });

test.describe('people administration', () => {
  test('the add form invites rather than setting a password', async ({ page }) => {
    await login(page);
    await page.goto('/admin/users');

    await expect(page.getByTestId('member-list')).toBeVisible();

    // There is deliberately no password field: an admin-set password nobody must rotate is a
    // permanent shared secret, and the API has no route that would accept one.
    await expect(page.locator('#new-member-email')).toBeVisible();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);
    await expect(page.getByText(/they set their own password/i)).toBeVisible();

    const email = `e2e.invitee.${Date.now()}@example.test`;
    await fillWhenReady(page.locator('#new-member-email'), email);
    await page.getByRole('button', { name: 'Invite', exact: true }).click();

    await expect(page.getByRole('status').filter({ hasText: email })).toBeVisible();
    await expectNoAxeViolations(page, 'people administration');
  });

  test('a CSV import reports every row, and one bad line does not cost the others', async ({ page }) => {
    await login(page);
    await page.goto('/admin/users');

    const report = page.getByTestId('import-report');

    // Setting the file has to be retried until the import actually starts, for the same reason
    // `fillWhenReady` exists — and this is the version of that bug nobody had written a helper for.
    //
    // The import fires from the input's `onChange`. That handler does not exist until React
    // hydrates, and `setInputFiles` before hydration still succeeds: Playwright really does put the
    // file on the DOM node and really does dispatch `change`. There is simply no listener yet, so
    // nothing happens, nothing renders, and the failure is `import-report` never appearing — which
    // reads as a broken importer rather than a race. The server was never involved; both hops were
    // verified to return `1 invited / 1 already members / 1 rejected` on the same CSV.
    //
    // A fresh stamp per attempt is what makes the retry safe: re-sending the *same* CSV would make
    // the stamped address "already a member" on the second try and break the counts below. Each
    // attempt is a self-consistent import, so the assertions hold whichever attempt lands.
    await expect(async () => {
      const csv = [
        'email,role',
        `e2e.import.${Date.now()}@example.test,student`,
        'definitely-not-an-email,student',
        // Already a member: skipped, which is not a failure.
        'sana@sunrise.local,student',
      ].join('\n');

      await page.setInputFiles('#import-file', {
        name: 'people.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(csv, 'utf-8'),
      });

      await expect(report).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 30_000 });

    await expect(report).toContainText('1 invited');
    await expect(report).toContainText('1 already members');
    await expect(report).toContainText('1 rejected');
    // The rejected row is named by line number and reason — "3 of 400 failed" without saying
    // which three leaves the operator to re-upload and guess.
    await expect(report).toContainText('Line 3');
    await expect(report).toContainText(/not a valid email/i);
  });

  test("a person's page shows their devices and refuses self-destructive actions", async ({ page }) => {
    await login(page);
    await page.goto('/admin/users');
    await fillWhenReady(page.locator('#member-search'), 'sana');
    await page.getByRole('button', { name: 'Search' }).click();
    // Wait for the filtered URL before clicking: the list is server-rendered, and clicking the
    // first 'Manage access' too early opens whoever was first in the *unfiltered* list.
    await expect(page).toHaveURL(/\/admin\/users\?q=sana$/);

    await page.getByRole('link', { name: 'Manage access' }).first().click();
    await page.waitForURL(/\/admin\/users\/[0-9a-f-]{36}$/, { timeout: 20_000 });

    // The email is shown as text, not an input: it is the login, shared across institutes.
    await expect(page.getByText(/Signs in as sana@sunrise.local/)).toBeVisible();
    await expect(page.locator('#member-name')).toBeVisible();

    // Devices panel — institute-admin holds identity.session.view.
    await expect(page.getByRole('region', { name: 'Signed-in devices' })).toBeVisible();

    // Someone else, so both destructive controls are offered.
    await expect(page.getByRole('button', { name: 'Suspend membership' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Remove from institute' })).toBeVisible();

    await expectNoAxeViolations(page, 'one person');
  });

  test('an administrator is not offered suspend or remove on their own record', async ({ page }) => {
    await login(page);
    // Find themselves in the directory by the seeded name, then open their own page.
    await page.goto('/admin/users?q=Rajesh');
    await page.getByRole('link', { name: 'Manage access' }).first().click();
    await page.waitForURL(/\/admin\/users\/[0-9a-f-]{36}$/, { timeout: 20_000 });

    await expect(page.getByText('You cannot suspend or remove your own membership.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Suspend membership' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Remove from institute' })).toHaveCount(0);
    // Impersonating yourself is refused too, so the panel is not offered.
    await expect(page.getByRole('region', { name: 'View as this person' })).toHaveCount(0);
  });

  test('the audit log offers a CSV export to a role that holds the export permission', async ({ page }) => {
    await login(page);
    await page.goto('/admin/audit');

    // A separate permission from viewing: institute-admin holds both, so the link is present.
    const link = page.getByRole('link', { name: 'Export CSV' });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', '/api/audit-logs/export');

    // Filters travel with the export so the file matches what is on screen.
    await fillWhenReady(page.locator('#filter-entity-type'), 'User');
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect(page.getByRole('link', { name: 'Export CSV' })).toHaveAttribute(
      'href',
      '/api/audit-logs/export?entityType=User',
    );
  });

  test('the people screens are usable at 360px', async ({ page }) => {
    await login(page);
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/admin/users');
    await expect(page.locator('h1')).toBeVisible();
    await expectNoAxeViolations(page, '/admin/users (360px)');
    await expect(pageAlert(page)).toHaveCount(0);
  });
});
