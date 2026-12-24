import { expect, test } from '@playwright/test';
import { TEST_STUDENT, expectNoAxeViolations, fillWhenReady, login, logout } from './helpers';

/**
 * The Phase-3 journeys that cross a module boundary (E14, E15, E16, E17, E18).
 *
 * Each module's rules are proven in its own service spec and against a real database. What these
 * prove is that the surfaces are wired to those rules in a browser: work handed in reaches a
 * marker, a mark reaches the gradebook, a certificate reaches a public verification page that
 * anyone can open, and a bill reaches the person who owes it.
 */

/** The seeded student's user id, read from their own session. */
async function learnerId(page: import('@playwright/test').Page): Promise<string> {
  await logout(page);
  await login(page, TEST_STUDENT);
  const res = await page.request.get('/api/session');
  const body = (await res.json()) as { user: { id: string } };
  await logout(page);
  await login(page);
  return body.user.id;
}

/** A published course with the seeded student enrolled, plus its id. */
const lessonOf = new Map<string, string>();

async function courseWithLearner(
  page: import('@playwright/test').Page,
  label: string,
  opts: { withLesson?: boolean } = {},
) {
  const res = await page.request.post('/api/courses', {
    data: { title: `Course ${label}`, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
  });
  const course = (await res.json()) as { id: string };

  if (opts.withLesson) {
    const mr = await page.request.post(`/api/structure/courses/${course.id}/modules`, {
      data: { title: 'Module 1' },
    });
    const moduleId = ((await mr.json()) as { data: { id: string } }).data.id;
    const ur = await page.request.post(`/api/structure/modules/${moduleId}/units`, {
      data: { title: 'Unit 1' },
    });
    const unitId = ((await ur.json()) as { data: { id: string } }).data.id;
    const lr = await page.request.post(`/api/structure/units/${unitId}/lessons`, {
      data: { title: 'Reading', kind: 'TEXT' },
    });
    lessonOf.set(course.id, ((await lr.json()) as { data: { id: string } }).data.id);
  }

  await page.request.post(`/api/courses/${course.id}/publish`);
  await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
    data: { email: TEST_STUDENT.email },
  });
  return course.id;
}

test.describe('phase 3', () => {
  test('an assignment is set, handed in, marked late, and lands in the gradebook', async ({ page }) => {
    await login(page);
    const label = `Asg ${Date.now()}`;
    const courseId = await courseWithLearner(page, label);

    // Due yesterday, penalised: the late deduction is the system's to apply, not the marker's.
    const due = new Date(Date.now() - (86_400_000 - 3_600_000)).toISOString();
    const created = await page.request.post('/api/assign/assignments', {
      data: {
        courseId,
        title: `Essay ${label}`,
        maxMarks: 10,
        dueAt: due,
        latePolicy: 'PENALISED',
        latePenaltyPercentPerDay: 10,
      },
    });
    const assignment = ((await created.json()) as { data: { id: string } }).data;
    await page.request.post(`/api/assign/assignments/${assignment.id}/publish`);

    // The learner hands in — late, and the page says so.
    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto('/learn/assignments');
    await expect(page.getByRole('heading', { name: 'My assignments', level: 1 })).toBeVisible();
    await expectNoAxeViolations(page, 'learner assignments');

    const card = page.getByRole('listitem').filter({ hasText: `Essay ${label}` });
    await fillWhenReady(card.getByLabel('Your work'), 'My late but complete essay.');
    await card.getByRole('button', { name: 'Hand in' }).click();
    await expect(card.getByText('1 day late')).toBeVisible();

    // The teacher marks it, and the penalty is applied for them.
    await logout(page);
    await login(page);
    await page.goto(`/assignments/${assignment.id}`);
    await expect(page.getByRole('heading', { name: `Essay ${label}`, level: 1 })).toBeVisible();
    const submission = page.getByRole('listitem').filter({ hasText: 'Handed in' });
    await fillWhenReady(submission.getByLabel('Mark (of 10)'), '8');
    await submission.getByRole('button', { name: 'Save mark' }).click();
    await expect(submission.getByText('counts as 7.2')).toBeVisible();
    await expectNoAxeViolations(page, 'assignment grading');

    // …and the gradebook reports the number that counts, not the raw mark.
    await page.goto(`/gradebook?course=${courseId}`);
    await expect(page.getByRole('heading', { name: 'Gradebook', level: 1 })).toBeVisible();
    await expect(page.getByRole('cell', { name: '7.2', exact: false }).first()).toBeVisible();
    await expectNoAxeViolations(page, 'gradebook');
  });

  test('a live class hands out its link only when the door is open', async ({ page }) => {
    await login(page);
    const label = `Live ${Date.now()}`;
    const courseId = await courseWithLearner(page, label);

    // Tomorrow: scheduled, and not yet joinable.
    const startsAt = new Date(Date.now() + 86_400_000).toISOString();
    const endsAt = new Date(Date.now() + 86_400_000 + 3_600_000).toISOString();
    await page.request.post('/api/live/live/sessions', {
      data: {
        courseId,
        title: `Lecture ${label}`,
        joinUrl: 'https://meet.example.test/room',
        startsAt,
        endsAt,
      },
    });

    await page.goto('/live');
    await expect(page.getByRole('heading', { name: 'Live classes', level: 1 })).toBeVisible();
    await expect(page.getByRole('listitem').filter({ hasText: `Lecture ${label}` })).toBeVisible();
    await expectNoAxeViolations(page, 'live classes');

    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto('/live');
    const row = page.getByRole('listitem').filter({ hasText: `Lecture ${label}` });
    await expect(row).toContainText('has not opened yet');
    await expect(row.getByRole('button', { name: 'Join' })).toBeDisabled();
    await expectNoAxeViolations(page, 'learner live classes');
  });

  test('a certificate is issued on completion and verifies on a page with no login', async ({
    page,
    context,
  }) => {
    await login(page);
    const label = `Cert ${Date.now()}`;
    const courseId = await courseWithLearner(page, label, { withLesson: true });
    const lessonId = lessonOf.get(courseId) ?? '';

    const templateRes = await page.request.post('/api/cert/certificate-templates', {
      data: {
        name: `Completion ${label}`,
        title: 'Certificate of Completion',
        body: 'This certifies that {{learner}} completed {{course}} on {{date}}.',
      },
    });
    const template = ((await templateRes.json()) as { data: { id: string } }).data;

    const userId = await learnerId(page);

    // The enrolment has to be COMPLETED before anything can be certified — the API says so, and
    // this course has a lesson nobody has finished yet.
    const tooEarly = await page.request.post('/api/cert/certificates', {
      data: { courseId, userId, templateId: template.id },
    });
    expect(tooEarly.ok()).toBeFalsy();

    // Complete it the way a learner does: finish the only lesson, which completes the enrolment.
    await logout(page);
    await login(page, TEST_STUDENT);
    await page.request.put(`/api/learn/learn/lessons/${lessonId}/progress`, { data: { completed: true } });
    await logout(page);
    await login(page);

    const issued = await page.request.post('/api/cert/certificates', {
      data: { courseId, userId, templateId: template.id },
    });
    expect(issued.ok()).toBeTruthy();
    const certificate = ((await issued.json()) as { data: { code: string } }).data;

    // The verification page: opened in a context with no session at all.
    const anonymous = await context.browser()?.newContext();
    const anonPage = await anonymous?.newPage();
    if (!anonPage) throw new Error('could not open an anonymous context');
    await anonPage.goto(`/verify/${certificate.code}`);
    await expect(anonPage.getByRole('heading', { name: 'Certificate check' })).toBeVisible();
    await expect(anonPage.getByText('This certificate is valid.')).toBeVisible();
    await expect(anonPage.getByText(TEST_STUDENT.name)).toBeVisible();
    // Nothing beyond what a verifier needs.
    await expect(anonPage.locator('body')).not.toContainText(TEST_STUDENT.email);
    await anonymous?.close();
  });

  test('an invoice is raised, issued, paid and seen by the learner who owes it', async ({ page }) => {
    await login(page);
    const label = `Fee ${Date.now()}`;

    const userId = await learnerId(page);

    const created = await page.request.post('/api/finance/invoices', {
      data: { userId, lines: [{ description: `Tuition ${label}`, amountMinor: 100_000, quantity: 1 }] },
    });
    const invoice = ((await created.json()) as { data: { id: string; number: string } }).data;
    await page.request.post(`/api/finance/invoices/${invoice.id}/issue`);

    await page.goto('/finance');
    await expect(page.getByRole('heading', { name: 'Finance', level: 1 })).toBeVisible();
    const row = page.getByRole('listitem').filter({ hasText: invoice.number });
    await expect(row).toContainText('Issued');
    await expectNoAxeViolations(page, 'finance ledger');

    await row.getByRole('button', { name: 'Record a payment' }).click();
    await fillWhenReady(row.getByLabel('Amount'), '400');
    await row.getByRole('button', { name: 'Record', exact: true }).click();
    // Part paid, and the outstanding figure follows the money without anyone setting a status.
    await expect(row).toContainText('Part paid');

    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto('/finance');
    await expect(page.getByRole('heading', { name: 'My fees', level: 1 })).toBeVisible();
    const mine = page.getByRole('listitem').filter({ hasText: invoice.number });
    await expect(mine).toContainText(`Tuition ${label}`);
    // No "Pay now": there is no gateway behind one yet, and the page says who to ask instead.
    await expect(page.getByRole('button', { name: 'Pay now' })).toHaveCount(0);
    await expect(page.getByText('Your institute will tell you how to pay')).toBeVisible();
    await expectNoAxeViolations(page, 'learner fees');
  });
});
