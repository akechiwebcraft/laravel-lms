import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, login } from './helpers';

/**
 * AI outline suggestion (E12.2) end to end.
 *
 * Two things are worth proving in a browser, and neither depends on a provider being
 * configured:
 *
 *  1. **The apply path** — a reviewed outline becomes real modules, units and lessons through
 *     the ordinary permission-gated structure API, appended after existing content. This is
 *     the only way generated content ever reaches a course, so it is tested directly rather
 *     than through a model whose output would differ run to run.
 *  2. **Honest absence** — the panel exists *iff* `GET /ai/status` says AI is available. With
 *     the default `AI_PROVIDER=disabled` there is no affordance at all: no teaser, no disabled
 *     button that would 503 (docs/13 rule 6). The assertion is driven by the live status so it
 *     holds in both configurations instead of pinning one.
 */
test.describe('AI outline suggestion', () => {
  test('an applied outline becomes real course structure, appended after existing modules', async ({
    page,
  }) => {
    await login(page);

    const cr = await page.request.post('/api/courses', {
      data: { title: `Outline apply ${Date.now()}`, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    const course = (await cr.json()) as { id: string };

    // Something already authored by hand — the apply must not disturb it.
    await page.request.post(`/api/structure/courses/${course.id}/modules`, {
      data: { title: 'Hand written module' },
    });

    const applied = await page.request.post(`/api/structure/courses/${course.id}/structure/apply`, {
      data: {
        outline: {
          modules: [
            {
              title: 'Suggested module',
              units: [{ title: 'Suggested unit', lessons: [{ title: 'Suggested lesson', kind: 'VIDEO' }] }],
            },
          ],
        },
      },
    });
    expect(applied.ok()).toBe(true);
    expect(((await applied.json()) as { data: unknown }).data).toEqual({ modules: 1, units: 1, lessons: 1 });

    await page.goto(`/admin/courses/${course.id}`);
    await expect(page.getByText('Hand written module')).toBeVisible();
    await expect(page.getByText('Suggested module')).toBeVisible();
    await expect(page.getByText('Suggested unit')).toBeVisible();
    await expect(page.getByText('Suggested lesson')).toBeVisible();

    await expectNoAxeViolations(page, 'course outline after applying a suggestion');
  });

  test('the suggestion panel is shown only when AI is actually available', async ({ page }) => {
    await login(page);

    const statusRes = await page.request.get('/api/ai/status');
    expect(statusRes.ok()).toBe(true);
    const { available } = (await statusRes.json()) as { available: boolean };

    const title = `Outline status ${Date.now()}`;
    const cr = await page.request.post('/api/courses', {
      data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    const course = (await cr.json()) as { id: string };

    await page.goto(`/admin/courses/${course.id}`);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();

    const panel = page.getByRole('heading', { name: 'Suggest an outline' });
    if (available) {
      await expect(panel).toBeVisible();
      // The form is usable and honest about what pressing the button does.
      await expect(page.getByLabel('What is the course about?')).toBeVisible();
      await expect(page.getByText('A suggestion only — nothing is saved to the course.')).toBeVisible();
    } else {
      // No provider (or no budget): the feature is simply absent — not a broken button.
      await expect(panel).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Suggest an outline' })).toHaveCount(0);
    }
  });

  /**
   * The full teacher journey, exercised only where a provider is actually configured. It is
   * skipped rather than mocked on a disabled deployment (the default, and CI): faking a
   * provider response here would test the mock, and the honest-absence case above already
   * covers what a teacher sees without one.
   */
  test('a teacher generates a suggestion, reviews it, and adds it to the course', async ({ page }) => {
    await login(page);

    const status = (await (await page.request.get('/api/ai/status')).json()) as { available: boolean };
    test.skip(!status.available, 'No AI provider configured for this deployment');

    const title = `Outline journey ${Date.now()}`;
    const cr = await page.request.post('/api/courses', {
      data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    const course = (await cr.json()) as { id: string };

    await page.goto(`/admin/courses/${course.id}`);
    await page.getByLabel('What is the course about?').fill('Class 10 Trigonometry');
    await page.getByLabel('Hours').fill('12');
    await page.getByRole('button', { name: 'Suggest an outline' }).click();

    // A suggestion is a preview with visible provenance — and nothing has been saved yet.
    const preview = page.getByText(/^Suggested: \d+ modules/);
    await expect(preview).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/anthropic · .* · prompt course-outline@/)).toBeVisible();

    const firstLesson = (
      await page.locator('section[aria-labelledby="ai-outline-heading"] li li li').first().innerText()
    ).split('\n')[0]!;
    expect(firstLesson.length).toBeGreaterThan(0);

    await page.getByRole('button', { name: 'Add to this course' }).click();
    await expect(page.getByRole('status')).toContainText('Added');

    // It is now real structure in the outline editor above, not a preview.
    await page.reload();
    await expect(
      page
        .locator('section[aria-labelledby="outline-heading"]')
        .getByText(firstLesson, { exact: false })
        .first(),
    ).toBeVisible();

    await expectNoAxeViolations(page, 'course outline after an AI-suggested apply');
  });
});
