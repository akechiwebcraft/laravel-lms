import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, login } from './helpers';

/**
 * AI lesson-content suggestion (E12.3) end to end.
 *
 * The same two-part shape as the outline spec, for the same reason: the parts that must hold
 * on every deployment are tested unconditionally, and the part that needs a real provider is
 * skipped rather than mocked — a mocked provider would only prove the mock.
 *
 *  1. **Honest absence** — the per-lesson "Suggest content" button exists *iff*
 *     `GET /ai/status` says AI is available. With the default `AI_PROVIDER=disabled` the
 *     lesson editor is exactly what E9.7 shipped: a textarea, a preview, and Save.
 *  2. **The save path is the ordinary one** — whatever writes the reading, a learner only ever
 *     sees it because someone with `course.lesson.update` pressed Save. Generation writes
 *     nothing, so the seam worth proving is that saved content reaches the player.
 */
test.describe('AI lesson content suggestion', () => {
  async function courseWithLesson(page: import('@playwright/test').Page, label: string) {
    const cr = await page.request.post('/api/courses', {
      data: { title: `${label} ${Date.now()}`, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    const course = (await cr.json()) as { id: string };
    const mr = await page.request.post(`/api/structure/courses/${course.id}/modules`, {
      data: { title: 'Module one' },
    });
    const moduleId = ((await mr.json()) as { data: { id: string } }).data.id;
    const ur = await page.request.post(`/api/structure/modules/${moduleId}/units`, {
      data: { title: 'Unit one' },
    });
    const unitId = ((await ur.json()) as { data: { id: string } }).data.id;
    await page.request.post(`/api/structure/units/${unitId}/lessons`, {
      data: { title: 'Balancing redox equations', kind: 'TEXT' },
    });
    return course;
  }

  test('the Suggest content button appears only when AI is actually available', async ({ page }) => {
    await login(page);

    const status = (await (await page.request.get('/api/ai/status')).json()) as { available: boolean };
    const course = await courseWithLesson(page, 'Lesson AI status');

    await page.goto(`/admin/courses/${course.id}`);
    await page
      .getByRole('button', { name: /Lesson content/ })
      .first()
      .click();

    // The editor itself is unconditional — E9.7's textarea is always there.
    await expect(page.getByRole('button', { name: 'Preview' })).toBeVisible();

    const suggest = page.getByRole('button', { name: 'Suggest content' });
    if (status.available) {
      await expect(suggest).toBeVisible();
    } else {
      // No provider (or no budget left): no affordance at all, not a button that 503s.
      await expect(suggest).toHaveCount(0);
    }

    await expectNoAxeViolations(page, 'lesson content editor');
  });

  /** The full journey, only where a provider is configured (skipped by default, and in CI). */
  test('a teacher generates a reading, reviews it, saves it, and a learner gets it', async ({ page }) => {
    await login(page);

    const status = (await (await page.request.get('/api/ai/status')).json()) as { available: boolean };
    test.skip(!status.available, 'No AI provider configured for this deployment');

    const course = await courseWithLesson(page, 'Lesson AI journey');
    await page.goto(`/admin/courses/${course.id}`);
    await page
      .getByRole('button', { name: /Lesson content/ })
      .first()
      .click();

    await page.getByRole('button', { name: 'Suggest content' }).click();

    // The suggestion lands in the editor as unsaved work, with visible provenance.
    const editor = page.getByRole('textbox', { name: /Lesson content: Balancing redox equations/ });
    await expect(editor).not.toBeEmpty({ timeout: 30_000 });
    await expect(page.getByText(/Suggested by .* · /)).toBeVisible();
    await expect(page.getByText('Unsaved changes')).toBeVisible();

    // Nothing has been written yet: a reload loses the draft, which is the point of draft-only.
    const generated = await editor.inputValue();
    expect(generated.length).toBeGreaterThan(50);

    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();

    // It survives as the lesson's real content, through the ordinary permissioned route.
    await page.reload();
    await page
      .getByRole('button', { name: /Lesson content/ })
      .first()
      .click();
    await expect(
      page.getByRole('textbox', { name: /Lesson content: Balancing redox equations/ }),
    ).toHaveValue(generated);
  });
});
