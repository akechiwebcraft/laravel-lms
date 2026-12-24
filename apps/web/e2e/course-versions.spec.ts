import { expect, test } from '@playwright/test';
import { acceptConfirm, expectNoAxeViolations, login } from './helpers';

/**
 * Course version history (E6) end to end. An admin publishes a course and sees a version recorded in
 * the history panel; publishing again (after an unpublish) records a second version, newest first.
 * The snapshot shaping + RLS are proven in apps/api/test/course-version.int-spec.ts; this proves the
 * panel is wired through the server-side read and reflects the real publish count.
 */
test.describe('course version history', () => {
  test('publishing a course records versions in the history panel', async ({ page }) => {
    await login(page);

    const cr = await page.request.post('/api/courses', {
      data: { title: `Versioned ${Date.now()}`, level: 'BEGINNER', priceMinor: 4900, currency: 'INR' },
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

    // Publish once → version 1.
    await page.request.post(`/api/courses/${course.id}/publish`);

    await page.goto(`/admin/courses/${course.id}`);
    const history = page.getByRole('region', { name: 'Version history' });
    await expect(history).toBeVisible();
    await expect(history.getByText('Version 1')).toBeVisible();
    await expect(history.getByText('current')).toBeVisible();
    // The counts line reads from the real snapshot: 1 module, 1 unit, 1 lesson.
    await expect(history.getByText('1 module · 1 unit · 1 lesson')).toBeVisible();

    // Unpublish + publish again → version 2 becomes the current one.
    await page.request.post(`/api/courses/${course.id}/unpublish`);
    await page.request.post(`/api/courses/${course.id}/publish`);
    await page.reload();
    await expect(history.getByText('Version 2')).toBeVisible();
    await expect(history.getByText('Version 1')).toBeVisible();

    await expectNoAxeViolations(page, 'course version history');
  });

  test('admin compares a version with the one before it', async ({ page }) => {
    await login(page);

    const cr = await page.request.post('/api/courses', {
      data: { title: `Comparable ${Date.now()}`, level: 'BEGINNER', priceMinor: 4900, currency: 'INR' },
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

    // Publish → v1, then add a lesson and republish → v2 (so v1→v2 has an added lesson).
    await page.request.post(`/api/courses/${course.id}/publish`);
    await page.request.post(`/api/courses/${course.id}/unpublish`);
    await page.request.post(`/api/structure/units/${unitId}/lessons`, {
      data: { title: 'Watch This', kind: 'VIDEO' },
    });
    await page.request.post(`/api/courses/${course.id}/publish`);

    await page.goto(`/admin/courses/${course.id}`);
    const history = page.getByRole('region', { name: 'Version history' });
    await expect(history.getByText('Version 2')).toBeVisible();

    // Compare v2 with v1: the inline diff lists the added lesson.
    await history.getByRole('button', { name: 'Compare with v1' }).click();
    await expect(history.getByText('Changes from v1 to v2')).toBeVisible();
    await expect(history.getByText(/Added/)).toBeVisible();
    await expect(history.getByText(/Lesson “Watch This”/)).toBeVisible();

    await expectNoAxeViolations(page, 'course version diff');
  });

  test('admin restores a draft course to an earlier version', async ({ page }) => {
    await login(page);

    const cr = await page.request.post('/api/courses', {
      data: { title: `Restorable ${Date.now()}`, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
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

    // Publish → version 1 (one lesson). Then add a second lesson and unpublish, so the draft diverges.
    await page.request.post(`/api/courses/${course.id}/publish`);
    await page.request.post(`/api/structure/units/${unitId}/lessons`, {
      data: { title: 'Second Reading', kind: 'TEXT' },
    });
    await page.request.post(`/api/courses/${course.id}/unpublish`);

    await page.goto(`/admin/courses/${course.id}`);
    await expect(page.getByText('Second Reading')).toBeVisible();

    // Restore version 1 from the history panel → the outline reverts to a single lesson.
    //
    // The confirm step is the app's dialog, not the browser's: this test used to open with
    // `page.on('dialog', d => d.accept())`, which has answered nothing since §14 replaced every
    // native dialog. Restoring rebuilds the draft from the snapshot, so it is exactly the kind of
    // action that should have to be confirmed — and exactly the kind whose confirmation must not be
    // suppressed by a mobile browser, which is why the native one had to go.
    const history = page.getByRole('region', { name: 'Version history' });
    await history.getByRole('button', { name: 'Restore' }).click();
    await acceptConfirm(page);

    await expect(page.getByText('Second Reading')).toHaveCount(0);
    await expect(page.getByText('First Reading')).toBeVisible();

    await expectNoAxeViolations(page, 'restored course draft');
  });
});
