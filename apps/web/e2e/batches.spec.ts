import { expect, test } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, login } from './helpers';

/**
 * Batches (E8.2) end to end. An admin publishes a course, enrols a learner, creates a section,
 * and places the learner in it — the staff-side surface for organising cohorts. The service
 * rules (same-course-only, one section per learner, capacity) are proven against RLS in
 * apps/api/test/batch.int-spec.ts; this proves the admin UI is wired through the BFF.
 */
test.describe('course batches', () => {
  test('admin creates a batch and assigns an enrolled learner', async ({ page }) => {
    await login(page);
    const title = `Batch E2E ${Date.now()}`;

    const cr = await page.request.post('/api/courses', {
      data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    const course = (await cr.json()) as { id: string };
    await page.request.post(`/api/courses/${course.id}/publish`);
    await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
      data: { email: TEST_STUDENT.email },
    });

    await page.goto(`/admin/courses/${course.id}`);
    const region = page.getByRole('region', { name: 'Batches' });
    await expect(page.getByRole('heading', { name: 'Batches' })).toBeVisible();
    await expect(region.getByText('No batches yet.', { exact: false })).toBeVisible();

    // Create a section.
    await page.getByLabel('Batch name').fill('Section A');
    await page.getByRole('button', { name: 'Create batch' }).click();
    await expect(region.getByText('Section A')).toBeVisible();
    await expect(region.getByText('No learners in this batch yet.')).toBeVisible();

    // Place the enrolled learner (the only real option) into the section.
    await region.getByLabel('Add learner').selectOption({ index: 1 });
    await region.getByRole('button', { name: 'Add learner' }).click();

    // The learner now shows in the section, and the picker reports everyone is assigned.
    await expect(region.getByText(TEST_STUDENT.email)).toBeVisible();
    await expect(region.getByText('Every enrolled learner is already in a batch.')).toBeVisible();

    await expectNoAxeViolations(page, 'batches panel');
  });

  test('admin moves a learner from one section to another', async ({ page }) => {
    await login(page);
    const title = `Transfer E2E ${Date.now()}`;

    const cr = await page.request.post('/api/courses', {
      data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    const course = (await cr.json()) as { id: string };
    await page.request.post(`/api/courses/${course.id}/publish`);
    await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
      data: { email: TEST_STUDENT.email },
    });

    await page.goto(`/admin/courses/${course.id}`);
    const region = page.getByRole('region', { name: 'Batches' });

    // Two sections to move between.
    await page.getByLabel('Batch name').fill('Section A');
    await page.getByRole('button', { name: 'Create batch' }).click();
    await expect(region.getByText('Section A')).toBeVisible();
    await page.getByLabel('Batch name').fill('Section B');
    await page.getByRole('button', { name: 'Create batch' }).click();
    await expect(region.getByText('Section B')).toBeVisible();

    // Place the learner in Section A (its card is the only one naming "Section A" while empty).
    const cardA = region.locator('> ul > li').filter({ hasText: 'Section A' });
    await cardA.getByLabel('Add learner').selectOption({ index: 1 });
    await cardA.getByRole('button', { name: 'Add learner' }).click();
    await expect(cardA.getByText(TEST_STUDENT.email)).toBeVisible();

    // There is exactly one member on the page, so exactly one move control — move them to Section B.
    await region.getByLabel(/to another batch$/).selectOption({ label: 'Section B' });
    await region.getByRole('button', { name: /^Move / }).click();

    // The learner is now in Section B and nowhere else (moved, not copied).
    const memberCard = region.locator('> ul > li').filter({ hasText: TEST_STUDENT.email });
    await expect(memberCard).toContainText('Section B');
    await expect(region.getByText(TEST_STUDENT.email)).toHaveCount(1);

    await expectNoAxeViolations(page, 'batches panel after transfer');
  });

  test('admin waitlists a learner in a full batch and promotes them when a seat frees', async ({ page }) => {
    const parentEmail = 'vikram@sunrise.local';
    await login(page);
    const title = `Waitlist E2E ${Date.now()}`;

    const cr = await page.request.post('/api/courses', {
      data: { title, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    const course = (await cr.json()) as { id: string };
    await page.request.post(`/api/courses/${course.id}/publish`);
    await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
      data: { email: TEST_STUDENT.email },
    });

    await page.goto(`/admin/courses/${course.id}`);
    const region = page.getByRole('region', { name: 'Batches' });

    // A section with a single seat.
    await page.getByLabel('Batch name').fill('Section A');
    await page.getByLabel('Capacity').fill('1');
    await page.getByRole('button', { name: 'Create batch' }).click();
    await expect(region.getByText('Section A')).toBeVisible();

    // Fill the only seat with the student — the batch is now full.
    await region.getByLabel('Add learner').selectOption({ index: 1 });
    await region.getByRole('button', { name: 'Add learner' }).click();
    await expect(region.getByText(TEST_STUDENT.email)).toBeVisible();
    await expect(region.getByText('This batch is full', { exact: false })).toBeVisible();

    // Enrol a second learner and reload so the waitlist picker offers them.
    await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
      data: { email: parentEmail },
    });
    await page.reload();

    // Queue the second learner on the waitlist.
    await region.getByLabel('Add to waitlist').selectOption({ index: 1 });
    await region.getByRole('button', { name: 'Add to waitlist' }).click();
    await expect(region.getByText(parentEmail)).toBeVisible();
    // Promotion is offered but disabled while the batch is full.
    await expect(region.getByRole('button', { name: 'Promote' })).toBeDisabled();

    // Free the seat by removing the member; promotion then becomes available.
    await region.getByRole('button', { name: /^Remove from batch/ }).click();
    await expect(region.getByRole('button', { name: 'Promote' })).toBeEnabled();
    await region.getByRole('button', { name: 'Promote' }).click();

    // The waitlisted learner is now the seated member and the queue is empty.
    await expect(region.getByText(parentEmail)).toBeVisible();
    await expect(region.getByText('No one is waiting for a seat.')).toBeVisible();

    await expectNoAxeViolations(page, 'batches panel with waitlist');
  });
});
