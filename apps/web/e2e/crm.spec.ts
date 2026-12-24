import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, fillWhenReady, login, pageAlert } from './helpers';

/**
 * Admissions, end to end through the real BFF (E19).
 *
 * The path this proves is the one FR-CRM-1/2/5 describe together: capture an enquiry, work it
 * across the board, and read the history the system wrote about it. Two things are asserted
 * deliberately:
 *
 *  - **the board moves from a keyboard**. There is no drag-and-drop, by design; a card carries a
 *    `<select>`. A test that only clicked would not notice if that ever changed;
 *  - **a lost enquiry cannot be closed without a reason**. That is the API's rule, and the UI is
 *    supposed to ask rather than let the save fail.
 *
 * Capture, move and read are ONE test rather than three. They are one journey, and splitting them
 * would make the second depend on data the first happened to leave behind — which is exactly how
 * a suite starts failing in a different order than it was written in.
 */
const suffix = Date.now().toString(36);
const NAME = `E2E Enquiry ${suffix}`;
const EMAIL = `e2e-${suffix}@example.test`;

test.describe('admissions', () => {
  test('captures an enquiry, moves it from a keyboard, and records why it was lost', async ({ page }) => {
    // Generous: against `next dev` with a cold `.next`, the first test of a run pays for compiling
    // /login, the BFF route, /dashboard and /crm before it does anything (see helpers.ts).
    test.setTimeout(180_000);

    await login(page);
    await page.goto('/crm');
    await expect(page.getByRole('heading', { name: 'Admissions', level: 1 })).toBeVisible();

    // --- capture ---
    await page.getByRole('button', { name: 'Add an enquiry' }).click();
    await fillWhenReady(page.locator('#lead-name'), NAME);
    await fillWhenReady(page.locator('#lead-email'), EMAIL);
    await page.getByRole('button', { name: 'Save', exact: true }).click();

    await expect(page.getByRole('link', { name: NAME }).first()).toBeVisible({ timeout: 30_000 });

    // --- move: the card's control is a <select>, not a drag handle ---
    const move = page.getByLabel(`Move ${NAME} to another stage`);
    await expect(move).toBeVisible();
    const options = await move.locator('option').allTextContents();
    const lost = options.find((option) => option.toLowerCase().includes('not proceeding'));
    expect(lost, 'the default pipeline should have a lost stage').toBeTruthy();

    // Choosing a lost stage asks for the reason rather than saving and failing.
    await move.selectOption({ label: lost as string });
    const reason = page.getByLabel('Why is this not proceeding?');
    await expect(reason).toBeVisible();
    await fillWhenReady(reason, 'Chose another institute');
    await page.getByRole('button', { name: 'Save', exact: true }).first().click();
    await expect(reason).toBeHidden({ timeout: 30_000 });

    // --- the enquiry's own page: the move was logged by the system, not typed by anybody ---
    await page.goto('/crm?view=list');
    await page.getByRole('link', { name: NAME }).first().click();
    await expect(page.getByRole('heading', { name: NAME, level: 1 })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Moved from', { exact: false })).toBeVisible();
    await expect(page.getByText('Chose another institute').first()).toBeVisible();
    await expect(pageAlert(page)).toHaveCount(0);
  });

  test('the follow-up inbox and the applications list are reachable and honest', async ({ page }) => {
    test.setTimeout(90_000);
    await login(page);

    await page.goto('/crm?view=tasks');
    await expect(page.getByRole('heading', { name: 'Admissions', level: 1 })).toBeVisible();

    await page.goto('/crm/applications');
    await expect(page.getByRole('heading', { name: 'Applications', level: 1 })).toBeVisible();
  });

  test('the board is accessible, including at 360px', async ({ page }) => {
    test.setTimeout(90_000);
    await login(page);
    await page.goto('/crm');
    await expectNoAxeViolations(page, 'admissions board');

    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/crm?view=list');
    await expectNoAxeViolations(page, 'admissions list (360px)');
  });
});
