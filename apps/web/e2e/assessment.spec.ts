import { expect, test } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, fillWhenReady, login } from './helpers';

/**
 * Assessments (E13.2) end to end.
 *
 * The rules are proven in the service spec and against a real database in
 * apps/api/test/assessment.int-spec.ts. What this proves is the authoring journey in a browser:
 * build a paper from a bank question, publish it, and see the editor go read-only — the freeze
 * is the invariant the whole module exists to protect, so it is worth watching a person hit it.
 */

/** Create a bank with one MCQ through the BFF, and return the ids. */
async function seedBank(page: import('@playwright/test').Page, label: string) {
  const bankRes = await page.request.post('/api/assess/question-banks', { data: { name: `Bank ${label}` } });
  const bankBody = (await bankRes.json()) as { data?: { id: string }; id?: string };
  const bankId = bankBody.data?.id ?? bankBody.id;

  await page.request.post(`/api/assess/question-banks/${bankId}/questions`, {
    data: {
      type: 'MCQ',
      stem: `Capital of France? ${label}`,
      marks: 2,
      negativeMarks: 0,
      difficulty: 'MEDIUM',
      tags: [],
      options: [
        { text: 'Lyon', isCorrect: false },
        { text: 'Paris', isCorrect: true },
      ],
      acceptedAnswers: [],
    },
  });
  return bankId;
}

test.describe('assessments', () => {
  test('an author builds a paper from the bank, publishes it, and the paper freezes', async ({ page }) => {
    await login(page);
    const label = `E2E ${Date.now()}`;
    await seedBank(page, label);

    await page.goto('/assessments');
    await expect(page.getByRole('heading', { name: 'Assessments', level: 1 })).toBeVisible();
    await expectNoAxeViolations(page, 'assessments list');

    await page.getByRole('button', { name: 'New assessment' }).first().click();
    await fillWhenReady(page.getByLabel('Title'), `Paper ${label}`);
    await page.getByRole('button', { name: 'Save' }).click();

    // Creating navigates into the editor — a paper with no sections is not a paper yet.
    await expect(page.getByRole('heading', { name: `Paper ${label}`, level: 1 })).toBeVisible();
    await expect(page.getByText('No sections yet')).toBeVisible();

    // The section name comes from the app's own prompt dialog, not the browser's.
    //
    // This used to be `page.once('dialog', d => d.accept('Section A'))`. §14 replaced every native
    // `prompt`/`confirm` with accessible in-app dialogs — `usePrompt()` — and no native dialog is
    // ever raised now, so the handler never fired and the test sat waiting for a section that was
    // never named. It had been failing on main ever since, because nothing in CI ran Playwright.
    await page.getByRole('button', { name: 'Add section' }).first().click();
    const namePrompt = page.getByRole('dialog');
    await fillWhenReady(namePrompt.getByLabel('Name this section'), 'Section A');
    await namePrompt.getByRole('button', { name: 'Add section' }).click();
    await expect(page.getByRole('heading', { name: 'Section A', level: 3 })).toBeVisible();

    await page.getByRole('button', { name: 'Add question', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Search' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Add', exact: true }).first().click();

    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('listitem').filter({ hasText: 'Capital of France?' }).first()).toBeVisible();
    await expectNoAxeViolations(page, 'paper editor');

    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(page.getByText('Published', { exact: true }).first()).toBeVisible();
    // The freeze is what the reader is told, and the section controls are gone with it.
    await expect(page.getByText('an attempt is scored against the paper it was sat on')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add section' })).toHaveCount(0);
  });

  test('a draft paper cannot be published while it is empty', async ({ page }) => {
    await login(page);
    const label = `Empty ${Date.now()}`;

    await page.goto('/assessments');
    await page.getByRole('button', { name: 'New assessment' }).first().click();
    await fillWhenReady(page.getByLabel('Title'), `Paper ${label}`);
    await page.getByRole('button', { name: 'Save' }).click();

    await expect(page.getByRole('heading', { name: `Paper ${label}`, level: 1 })).toBeVisible();
    // The reason is the shared `publishBlockers` sentence, not a generic "invalid".
    await expect(page.getByText('Add at least one section')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publish' })).toBeDisabled();
  });

  test('a learner cannot reach the authoring surface', async ({ page }) => {
    await login(page, TEST_STUDENT);
    await page.goto('/assessments');
    await expect(page.getByRole('heading', { name: 'No assessment access' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New assessment' })).toHaveCount(0);
  });
});
