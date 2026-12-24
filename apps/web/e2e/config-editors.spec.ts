import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, fillWhenReady, login } from './helpers';

/**
 * The two write surfaces that had a permission, an endpoint and a BFF route but no screen —
 * certificate templates (E17) and fee plans (E18).
 *
 * The certificate one was a genuine dead end rather than a missing convenience: with no template
 * the "Issue a certificate" button is disabled, so on a fresh institute the whole module was
 * unreachable through the product. This test starts from that state and gets out of it.
 */
test.describe('configuration a permission promised but no screen delivered', () => {
  test('an administrator writes a certificate template and can then issue from it', async ({ page }) => {
    await login(page);
    await page.goto('/certificates');

    const templates = page.getByRole('region', { name: 'Templates' });
    await templates.getByRole('button', { name: 'New template' }).click();

    const name = `E2E template ${Date.now()}`;
    await fillWhenReady(page.getByLabel('Template name'), name);
    await fillWhenReady(page.getByLabel('Heading'), 'Certificate of Completion');
    await fillWhenReady(
      page.getByLabel('Wording'),
      'This is to certify that {{learner}} completed {{course}} on {{date}}.',
    );
    await fillWhenReady(page.getByLabel('Signed by'), 'Rajesh Kumar');

    // The preview runs the same renderer the issued certificate does, so the placeholder is
    // already resolved on screen before anything is saved.
    const preview = page.getByRole('region', { name: 'Preview' });
    await expect(preview.getByText(/Priya Sharma completed Introduction to Algebra/)).toBeVisible();

    await expectNoAxeViolations(page, '/certificates template editor');

    await page.getByRole('button', { name: 'Create template' }).click();
    await expect(templates.getByText(name)).toBeVisible();

    // The point of the fix: issuing is now reachable. Scoped to the header, because the
    // empty state's CTA carries the same label — two buttons with one accessible name is fine
    // for a reader (they do the same thing) and ambiguous for a locator.
    await expect(
      page.getByRole('region', { name: 'Certificates' }).locator('> header').getByRole('button', {
        name: 'Issue a certificate',
      }),
    ).toBeEnabled();

    // Clean up so repeat runs do not accumulate templates.
    const row = page.getByRole('listitem').filter({ hasText: name });
    await row.getByRole('button', { name: 'Delete' }).click();
    await expect(templates.getByText(name)).toHaveCount(0);
  });

  test('an administrator writes a fee plan, and the amount survives as minor units', async ({ page }) => {
    await login(page);
    await page.goto('/finance');

    const plans = page.getByRole('region', { name: 'Fee plans' });
    await plans.getByRole('button', { name: 'New fee plan' }).click();

    const name = `E2E plan ${Date.now()}`;
    await fillWhenReady(page.getByLabel('Plan name'), name);
    // 1250.50 is the case that catches a float bug: it must come back as ₹1,250.50, not ₹12.51.
    await fillWhenReady(page.getByLabel(/^Amount/), '1250.50');
    await page.getByLabel('Instalments').fill('3');

    await page.getByRole('button', { name: 'Create plan' }).click();

    const row = page.getByRole('listitem').filter({ hasText: name });
    await expect(row).toBeVisible();
    await expect(row.getByText(/1,250\.50/)).toBeVisible();
    await expect(row.getByText(/3 instalments/i)).toBeVisible();

    await expectNoAxeViolations(page, '/finance with fee plans');

    await row.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByRole('listitem').filter({ hasText: name })).toHaveCount(0);
  });
});
