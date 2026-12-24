import { expect, test } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, fillWhenReady, login, pageAlert } from './helpers';

/**
 * The question bank (E13.1) end to end — the first Assessment surface.
 *
 * The per-type shape rules are proven in the contract's own spec and the RLS behaviour in
 * apps/api/test/question-bank.int-spec.ts. What this proves is that the authoring journey works
 * in a browser: create a bank, write an MCQ, see it with its key, and that a form which would
 * build an unanswerable question says so before it is sent.
 */

/**
 * The question field's label, tolerant of the required marker.
 *
 * `getByLabel('Question', { exact: true })` matches **nothing**, and the reason is worth writing
 * down because it will catch the next person too. `Field` renders a required marker as
 * `<span aria-hidden="true">*</span>` *inside* the `<label>` — which is correct: the asterisk is
 * decorative, `required` on the control is what carries the fact, and a screen reader computing the
 * accessible name skips `aria-hidden` content and says "Question".
 *
 * Playwright's `getByLabel` does not compute the accessible name. It matches the label's **text**,
 * and text includes hidden children, so the string it sees is `"Question*"`. Exact matching then
 * fails on every required field in the product, while the loose form is ambiguous here — three
 * labels in this dialog contain "Question".
 *
 * So: anchored, with the marker optional. Measured on the live dialog — exact 0, loose 3, this 1.
 * The product is right; the locator was describing a field that does not exist.
 */
const QUESTION_LABEL = /^Question\*?$/;

test.describe('question bank', () => {
  test('an author creates a bank, adds an MCQ and sees it listed with its answer key', async ({ page }) => {
    await login(page);
    const bankName = `Bank E2E ${Date.now()}`;

    await page.goto('/admin/question-banks');
    await expect(page.getByRole('heading', { name: 'Question banks', level: 1 })).toBeVisible();
    await expectNoAxeViolations(page, 'question banks');

    await page.getByRole('button', { name: 'New bank' }).first().click();
    // fillWhenReady, not fill: a value typed before hydration is discarded when the component
    // mounts with its initial state, and Playwright reports success either way (see helpers).
    await fillWhenReady(page.getByLabel('Name'), bankName);
    await page.getByRole('button', { name: 'Save' }).click();

    await page.getByRole('link', { name: bankName }).click();
    await expect(page.getByRole('heading', { name: bankName, level: 1 })).toBeVisible();

    await page.getByRole('button', { name: 'Add question' }).first().click();
    await fillWhenReady(page.getByLabel(QUESTION_LABEL), 'What is the capital of France?');
    await fillWhenReady(page.getByLabel('Option 1', { exact: true }), 'Lyon');
    await fillWhenReady(page.getByLabel('Option 2', { exact: true }), 'Paris');
    await page.getByLabel('Option 2 is correct').check();
    await fillWhenReady(page.getByLabel('Marks', { exact: true }), '2');
    await page.getByRole('button', { name: 'Save' }).click();

    // The dialog closing is the signal the write landed; asserting the list first would pass
    // against the dialog's own textarea, which is how this test lied the first time.
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const list = page.getByRole('listitem').filter({ hasText: 'What is the capital of France?' });
    await expect(list).toContainText('Multiple choice');
    await expect(list).toContainText('2 marks');
    await expect(list).toContainText('Paris');
    await expectNoAxeViolations(page, 'question list');
  });

  test('the editor refuses a question with no correct option, before sending it', async ({ page }) => {
    await login(page);
    const bankName = `Bank Invalid ${Date.now()}`;
    const res = await page.request.post('/api/assess/question-banks', { data: { name: bankName } });
    const bank = (await res.json()) as { data?: { id: string }; id?: string };
    const bankId = bank.data?.id ?? bank.id;

    await page.goto(`/admin/question-banks/${bankId}`);
    await page.getByRole('button', { name: 'Add question' }).first().click();
    await fillWhenReady(page.getByLabel(QUESTION_LABEL), 'Which of these is prime?');
    await fillWhenReady(page.getByLabel('Option 1', { exact: true }), '4');
    await fillWhenReady(page.getByLabel('Option 2', { exact: true }), '6');
    await page.getByRole('button', { name: 'Save' }).click();

    // The message comes from the shared contract, so it is the same sentence the API would send.
    //
    // Scoped to the Options group rather than `pageAlert`, because the editor renders that sentence
    // **twice** — once as a form-level banner and once as the field error on the options fieldset,
    // both `role="alert"`. An unscoped query resolves to two nodes and fails strict mode, which is
    // how this read as "the validation is broken" when the validation was working perfectly.
    //
    // The duplication is left alone deliberately: an error summary above the form plus inline field
    // errors is a recognised pattern, and choosing between it and inline-only is a design decision,
    // not a defect to be fixed from a test. It is filed in `docs/17` §29 — two live regions with the
    // same sentence do get announced twice.
    const options = page.getByRole('group', { name: 'Options' });
    await expect(options.getByRole('alert')).toContainText('Mark the correct answer');
  });

  test('a learner cannot reach the question bank — it carries the answer key', async ({ page }) => {
    await login(page, TEST_STUDENT);
    await page.goto('/admin/question-banks');
    await expect(page.getByRole('heading', { name: 'No question-bank access' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'New bank' })).toHaveCount(0);
  });
});
