import { expect, test } from '@playwright/test';
import { expectNoAxeViolations, login } from './helpers';

/**
 * Course duplication (E6) end to end. An admin builds and publishes a course, then duplicates it
 * from the lifecycle bar and lands on a new **draft** whose outline mirrors the original. The
 * deep-copy independence + RBAC are proven in apps/api/test/course-duplication.int-spec.ts; this
 * proves the button is wired through the BFF and produces a usable new draft.
 */
test.describe('course duplication', () => {
  test('admin duplicates a published course into a new draft', async ({ page }) => {
    await login(page);

    const cr = await page.request.post('/api/courses', {
      data: { title: `Origin ${Date.now()}`, level: 'BEGINNER', priceMinor: 4900, currency: 'INR' },
    });
    const course = (await cr.json()) as { id: string };
    const mr = await page.request.post(`/api/structure/courses/${course.id}/modules`, {
      data: { title: 'Module One' },
    });
    const moduleId = ((await mr.json()) as { data: { id: string } }).data.id;
    const ur = await page.request.post(`/api/structure/modules/${moduleId}/units`, {
      data: { title: 'Unit One' },
    });
    const unitId = ((await ur.json()) as { data: { id: string } }).data.id;
    await page.request.post(`/api/structure/units/${unitId}/lessons`, {
      data: { title: 'First Reading', kind: 'TEXT' },
    });
    await page.request.post(`/api/courses/${course.id}/publish`);

    await page.goto(`/admin/courses/${course.id}`);
    await expect(page.getByText('First Reading')).toBeVisible();

    // Duplicate → lands on a different course id.
    await page.getByRole('button', { name: 'Duplicate' }).click();
    await page.waitForURL(
      (url) => /\/admin\/courses\/[0-9a-fA-F-]{36}$/.test(url.pathname) && !url.pathname.endsWith(course.id),
    );

    // The copy is a DRAFT and its outline mirrors the source.
    await expect(page.getByText('Draft')).toBeVisible();
    await expect(page.getByText('Module One')).toBeVisible();
    await expect(page.getByText('Unit One')).toBeVisible();
    await expect(page.getByText('First Reading')).toBeVisible();

    await expectNoAxeViolations(page, 'duplicated course draft');
  });
});
