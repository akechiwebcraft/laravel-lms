import { expect, test } from '@playwright/test';
import { acceptConfirm, expectNoAxeViolations, login, logout, TEST_STUDENT } from './helpers';

/**
 * Sitting a paper (E13.3) end to end.
 *
 * The rules — eligibility, the snapshot, the server-authoritative clock — are proven in the
 * service spec and against a real database in apps/api/test/attempt.int-spec.ts. What this proves
 * is the journey: a teacher publishes a paper, the learner it was set for sits it, answers a
 * question, submits, and is told what they answered rather than a score that does not exist yet.
 */
test.describe('attempts', () => {
  test('a learner starts a published paper, answers it, and submits', async ({ page }) => {
    await login(page);
    const label = `Attempt E2E ${Date.now()}`;

    // A published course the learner is enrolled in.
    const cr = await page.request.post('/api/courses', {
      data: { title: `Course ${label}`, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    const course = (await cr.json()) as { id: string };
    await page.request.post(`/api/courses/${course.id}/publish`);
    await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
      data: { email: TEST_STUDENT.email },
    });

    // A bank with one MCQ.
    const br = await page.request.post('/api/assess/question-banks', { data: { name: `Bank ${label}` } });
    const bankId = ((await br.json()) as { data: { id: string } }).data.id;
    const qr = await page.request.post(`/api/assess/question-banks/${bankId}/questions`, {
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
    const questionId = ((await qr.json()) as { data: { id: string } }).data.id;

    // A paper over it, published. No targeting: a paper set for nobody in particular is open to
    // everyone enrolled, which is the rule the API applies and the one this journey relies on.
    const ar = await page.request.post('/api/assess/assessments', {
      data: { courseId: course.id, title: `Paper ${label}`, type: 'GRADED' },
    });
    const paperId = ((await ar.json()) as { data: { id: string } }).data.id;
    const sr = await page.request.post(`/api/assess/assessments/${paperId}/sections`, {
      data: { title: 'Section A' },
    });
    const sectionId = ((await sr.json()) as { data: { id: string } }).data.id;
    await page.request.post(`/api/assess/assessment-sections/${sectionId}/questions`, {
      data: { questionId },
    });
    const pr = await page.request.post(`/api/assess/assessments/${paperId}/publish`);
    expect(pr.ok()).toBeTruthy();

    // The learner's side.
    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto('/learn/assessments');
    await expect(page.getByRole('heading', { name: 'My assessments', level: 1 })).toBeVisible();
    await expectNoAxeViolations(page, 'learner assessments');

    const row = page.getByRole('listitem').filter({ hasText: `Paper ${label}` });
    await expect(row).toContainText('2 marks');
    await row.getByRole('button', { name: 'Start' }).click();

    await expect(page.getByRole('heading', { name: `Paper ${label}`, level: 1 })).toBeVisible();
    await expect(page.getByText(`Capital of France? ${label}`)).toBeVisible();
    // The key is never on the wire: the option is shown, its correctness is not.
    await expect(page.locator('body')).not.toContainText('isCorrect');
    await expectNoAxeViolations(page, 'attempt runtime');

    await page.getByRole('radio', { name: 'Paris' }).check();
    // The palette is the progress display, and it turns over as soon as an answer lands.
    await expect(page.getByRole('button', { name: /Question 1, answered/ })).toBeVisible();

    await page.getByRole('button', { name: 'Submit', exact: true }).click();
    await acceptConfirm(page);

    await expect(page.getByRole('heading', { name: 'Attempt submitted', level: 1 })).toBeVisible();
    await expect(page.getByText('You answered 1 of 1 questions.')).toBeVisible();
    // No score anywhere: marking is E13.4 and a number here would be invented.
    await expect(page.getByText('once this paper has been marked')).toBeVisible();
    await expectNoAxeViolations(page, 'attempt submitted');
  });

  test('a paper set for another batch offers no way in, and says why', async ({ page }) => {
    await login(page);
    const label = `Targeted E2E ${Date.now()}`;

    const cr = await page.request.post('/api/courses', {
      data: { title: `Course ${label}`, level: 'BEGINNER', priceMinor: 0, currency: 'INR' },
    });
    const course = (await cr.json()) as { id: string };
    await page.request.post(`/api/courses/${course.id}/publish`);
    await page.request.post(`/api/enrollments/courses/${course.id}/enrollments`, {
      data: { email: TEST_STUDENT.email },
    });
    // A batch the learner is deliberately not put into.
    const bar = await page.request.post(`/api/batches/courses/${course.id}/batches`, {
      data: { name: 'Someone else’s batch' },
    });
    const batchId = ((await bar.json()) as { data: { id: string } }).data.id;

    const br = await page.request.post('/api/assess/question-banks', { data: { name: `Bank ${label}` } });
    const bankId = ((await br.json()) as { data: { id: string } }).data.id;
    const qr = await page.request.post(`/api/assess/question-banks/${bankId}/questions`, {
      data: {
        type: 'TRUE_FALSE',
        stem: `Is this targeted? ${label}`,
        marks: 1,
        negativeMarks: 0,
        difficulty: 'EASY',
        tags: [],
        options: [
          { text: 'True', isCorrect: true },
          { text: 'False', isCorrect: false },
        ],
        acceptedAnswers: [],
      },
    });
    const questionId = ((await qr.json()) as { data: { id: string } }).data.id;

    const ar = await page.request.post('/api/assess/assessments', {
      data: { courseId: course.id, title: `Paper ${label}`, type: 'GRADED' },
    });
    const paperId = ((await ar.json()) as { data: { id: string } }).data.id;
    const sr = await page.request.post(`/api/assess/assessments/${paperId}/sections`, {
      data: { title: 'Section A' },
    });
    const sectionId = ((await sr.json()) as { data: { id: string } }).data.id;
    await page.request.post(`/api/assess/assessment-sections/${sectionId}/questions`, {
      data: { questionId },
    });
    await page.request.put(`/api/assess/assessments/${paperId}/targets`, { data: { batchIds: [batchId] } });
    await page.request.post(`/api/assess/assessments/${paperId}/publish`);

    await logout(page);
    await login(page, TEST_STUDENT);
    await page.goto('/learn/assessments');

    const row = page.getByRole('listitem').filter({ hasText: `Paper ${label}` });
    await expect(row).toContainText('has not been set for your batch');
    await expect(row.getByRole('button', { name: 'Start' })).toBeDisabled();
  });
});
