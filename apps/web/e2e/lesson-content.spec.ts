import { expect, test } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login, logout } from './helpers';

/**
 * Lesson written content (E9.7) end to end: a teacher writes the reading, an enrolled learner
 * reads it in the player. Until this slice a TEXT lesson had no body at all — the panel showed
 * an empty box — so this is the round trip that makes a text lesson a lesson.
 *
 * The last assertion is the one that matters most: Markdown is rendered from stored **source**
 * by a parser that never emits HTML, so a lesson containing `<script>` shows those characters
 * to the reader instead of running anything. That property is unit-tested in
 * `packages/ui/src/components/markdown.spec.ts`; here it is checked in a real browser, where a
 * regression would actually execute.
 */
const READING = [
  '# Newton’s first law',
  '',
  'An object in motion **stays in motion** unless acted on by a force.',
  '',
  '- Inertia is resistance to change',
  '- Force changes motion',
  '',
  '<script>window.__pwned = true</script>',
].join('\n');

test.describe('lesson content', () => {
  test('a teacher writes a reading and an enrolled learner reads it', async ({ page }) => {
    await login(page);

    // Author a published course with one TEXT lesson.
    const cr = await page.request.post('/api/courses', {
      data: { title: `Reading course ${Date.now()}`, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    const course = (await cr.json()) as { id: string };
    const mr = await page.request.post(`/api/structure/courses/${course.id}/modules`, {
      data: { title: 'Mechanics' },
    });
    const moduleId = ((await mr.json()) as { data: { id: string } }).data.id;
    const ur = await page.request.post(`/api/structure/modules/${moduleId}/units`, {
      data: { title: 'Laws of motion' },
    });
    const unitId = ((await ur.json()) as { data: { id: string } }).data.id;
    await page.request.post(`/api/structure/units/${unitId}/lessons`, {
      data: { title: 'First law', kind: 'TEXT' },
    });

    // Write the reading through the authoring UI, not the API — that is the surface under test.
    await page.goto(`/admin/courses/${course.id}`);
    await page.getByRole('button', { name: /Lesson content/ }).click();
    const editor = page.getByLabel('Lesson content: First law');
    await expect(editor).toBeVisible();
    await editor.fill(READING);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    // Exact: "Unsaved changes" would otherwise satisfy a substring match for "Saved".
    await expect(page.getByText('Saved', { exact: true })).toBeVisible();
    await expect(page.getByText('Unsaved changes')).toHaveCount(0);

    // Preview renders the same component the learner will see.
    await page.getByRole('button', { name: 'Preview' }).click();
    await expect(page.getByRole('heading', { name: 'Newton’s first law' })).toBeVisible();

    await expectNoAxeViolations(page, 'lesson content editor');

    // Publish and enrol the seeded student.
    await page.request.post(`/api/courses/${course.id}/publish`);
    const enrolled = await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
      data: { email: TEST_STUDENT.email },
    });
    expect(enrolled.ok()).toBe(true);

    // The learner opens the lesson and reads it.
    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto(`/learn/courses/${course.id}`);
    await page.getByRole('button', { name: 'Open lesson: First law' }).click();

    await expect(page.getByRole('heading', { name: 'Newton’s first law' })).toBeVisible();
    await expect(page.getByText('stays in motion')).toBeVisible();
    await expect(page.getByText('Inertia is resistance to change')).toBeVisible();

    // The script tag is text on the page, and it did not run.
    await expect(page.getByText('<script>window.__pwned = true</script>')).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __pwned?: boolean }).__pwned)).toBeUndefined();

    await expectNoAxeViolations(page, 'learner reading a lesson');
  });
});
