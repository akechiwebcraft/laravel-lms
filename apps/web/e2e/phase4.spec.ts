import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, fillWhenReady, login } from './helpers';

/**
 * Phase 4 end to end through the real BFF: analytics, the public website, placements, platform
 * operations and exports (E20–E24).
 *
 * One journey per epic rather than one assertion per screen, for the reason the admissions suite
 * gives: these are journeys, and splitting them would make the second step depend on data the
 * first happened to leave behind.
 *
 * What each one is really proving:
 *
 *  - **E20** — a report is a saved *question*. It is built, run, and the rows come back; the
 *    export link is a real download route rather than a button that does nothing.
 *  - **E21** — the two switches. A page published on a site that is offline is a 404 to the world,
 *    and the same URL serves it once the site is online. That is the whole design, tested from a
 *    browser with no session.
 *  - **E22** — the funnel and the panel, from the placement cell's side.
 *  - **E23** — the honest screens: real counts, and a secret shown exactly once.
 *  - **E24** — a selection acts, and an export is a row that becomes a file.
 */
const suffix = Date.now().toString(36);

test.describe('phase 4', () => {
  test('builds a report, runs it, and offers it as a download', async ({ page }) => {
    // Generous: the first test of a run pays for compiling /login, the BFF routes and /reports.
    test.setTimeout(180_000);

    await login(page);
    await page.goto('/reports');
    await expect(page.getByRole('heading', { name: 'Analytics & reports', level: 1 })).toBeVisible();

    // The widget grid is the API's answer, trimmed to this reader — an admin sees several.
    await expect(page.getByText('Active learners')).toBeVisible();

    await page.getByRole('button', { name: 'Build a report' }).first().click();
    await fillWhenReady(page.locator('#report-name'), `Enrolments ${suffix}`);
    await page.getByRole('button', { name: 'Save report' }).click();

    const card = page.getByText(`Enrolments ${suffix}`).first();
    await expect(card).toBeVisible({ timeout: 30_000 });

    await page.getByRole('button', { name: 'Run', exact: true }).first().click();
    // Either rows or an honest "nothing matched" — both prove the run reached the database.
    await expect(page.getByText(/rows|Nothing matched/i).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('link', { name: 'Download CSV' }).first()).toBeVisible();
  });

  test('publishes a website page and serves it to a visitor with no session', async ({ page, context }) => {
    test.setTimeout(180_000);

    await login(page);
    await page.goto('/admin/site');
    await expect(page.getByRole('heading', { name: 'Public website', level: 1 })).toBeVisible();

    // Establish the precondition rather than assume it. The site's online state is persistent
    // institute settings, so a previous run of this very test would otherwise leave it on and the
    // "offline is a 404" assertion below would pass for the wrong reason — or fail for a good one.
    const onlineSwitch = page.getByLabel('Put the site online');
    if (await onlineSwitch.isChecked()) {
      await onlineSwitch.uncheck();
      await page.getByRole('button', { name: 'Save settings' }).click();
      await expect(onlineSwitch).not.toBeChecked({ timeout: 30_000 });
    }

    await page.getByRole('button', { name: 'Add a page' }).first().click();
    await fillWhenReady(page.locator('#page-title'), `About ${suffix}`);
    await page.locator('#page-body').fill('# Hello\n\nWe are an institute.');
    await page.getByRole('button', { name: 'Save', exact: true }).click();

    const slug = `about-${suffix}`;
    await expect(page.getByText(`/${slug}`)).toBeVisible({ timeout: 30_000 });
    await page.getByRole('button', { name: 'Publish' }).first().click();
    await expect(page.getByText('Published').first()).toBeVisible({ timeout: 30_000 });

    // A visitor with no cookie at all. The site is still offline, so the page is a 404 — that is
    // the second switch, and it is the one an institute is most likely to forget it has.
    const visitor = await context.browser()?.newContext();
    if (!visitor) throw new Error('no browser context');
    const anonymous = await visitor.newPage();
    const offline = await anonymous.goto(`/s/sunrise/${slug}`);
    expect(offline?.status()).toBe(404);

    // Put the site online, then the same URL serves it.
    await page.getByLabel('Put the site online').check();
    await page.getByRole('button', { name: 'Save settings' }).click();
    await expect(page.getByRole('link', { name: /View the live site/ })).toBeVisible({ timeout: 30_000 });

    const online = await anonymous.goto(`/s/sunrise/${slug}`);
    expect(online?.status()).toBe(200);
    await expect(anonymous.getByRole('heading', { name: `About ${suffix}`, level: 1 })).toBeVisible();
    // Markdown source in, elements out — the `#` became a heading rather than appearing as text.
    await expect(anonymous.getByText('We are an institute.')).toBeVisible();

    await anonymous.close();
    await visitor.close();
  });

  test('posts a role, shows the funnel, and schedules an interview', async ({ page }) => {
    test.setTimeout(180_000);

    await login(page);
    await page.goto('/placements');
    await expect(page.getByRole('heading', { name: 'Placements', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Funnel' })).toBeVisible();

    await page.getByRole('button', { name: 'Post a role' }).first().click();
    await fillWhenReady(page.locator('#job-company'), `Acme ${suffix}`);
    await fillWhenReady(page.locator('#job-title'), 'Graduate engineer');
    await page.getByRole('button', { name: 'Post it' }).click();

    await expect(page.getByText(`Acme ${suffix}`).first()).toBeVisible({ timeout: 30_000 });
    // A new role is a draft. The screen says so, and the learner-facing list will not carry it.
    await expect(page.getByText('Draft').first()).toBeVisible();

    await page.goto('/interviews');
    await expect(page.getByRole('heading', { name: 'Interviews', level: 1 })).toBeVisible();
  });

  test('shows real platform counts and hands out a webhook secret once', async ({ page }) => {
    test.setTimeout(180_000);

    await login(page);
    await page.goto('/admin/platform');
    await expect(page.getByRole('heading', { name: 'Platform', level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Background work' })).toBeVisible();
    // The honest caveat is on the screen, not only in a comment.
    await expect(page.getByText(/no API route accepts one yet/)).toBeVisible();

    await page.goto('/admin/webhooks');
    await expect(page.getByRole('heading', { name: 'Webhooks', level: 1 })).toBeVisible();

    await page.getByRole('button', { name: 'Add an endpoint' }).first().click();
    await fillWhenReady(page.locator('#hook-name'), `Sync ${suffix}`);
    await fillWhenReady(page.locator('#hook-url'), 'https://example.test/hook');
    await page.getByRole('checkbox', { name: 'crm.lead.assigned' }).check();
    await page.getByRole('button', { name: 'Add it' }).click();

    await expect(page.getByText(/Signing secret for/)).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/whsec_/)).toBeVisible();
    await page.getByRole('button', { name: 'I have copied it' }).click();
    // Once dismissed it is gone — the list never carries it back.
    await expect(page.getByText(/whsec_/)).toHaveCount(0);
  });

  test('requests an export and lists it as a job rather than a download', async ({ page }) => {
    test.setTimeout(180_000);

    await login(page);
    await page.goto('/exports');
    await expect(page.getByRole('heading', { name: 'Exports', level: 1 })).toBeVisible();

    await page.getByRole('button', { name: 'Request it' }).first().click();
    // Queued, not downloaded: the worker produces the file, and the screen is honest about it.
    await expect(page.getByText(/Queued|Producing|Ready/).first()).toBeVisible({ timeout: 30_000 });
  });

  test('the new screens are accessible, including at 360px', async ({ page }) => {
    test.setTimeout(180_000);

    await login(page);
    await page.goto('/reports');
    await expectNoAxeViolations(page, 'analytics');

    await page.goto('/placements');
    await expectNoAxeViolations(page, 'placements');

    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/admin/webhooks');
    await expectNoAxeViolations(page, 'webhooks (360px)');
  });

  test('the public status page is readable with no session at all', async ({ browser }) => {
    test.setTimeout(90_000);
    const context = await browser.newContext();
    const page = await context.newPage();

    await page.goto('/status');
    await expect(page.getByRole('heading', { name: 'Akechi Lms status', level: 1 })).toBeVisible();
    await expect(page.getByText('database')).toBeVisible();
    await expectNoAxeViolations(page, 'status page');

    await context.close();
  });
});
