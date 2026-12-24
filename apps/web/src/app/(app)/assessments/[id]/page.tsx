import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { PaperClient } from './paper-client';

/**
 * One assessment: its rules, its sections and the batches it is set for (E13.2).
 *
 * Everything the editor needs is loaded here rather than fetched from the browser — the question
 * banks to pick from and the course's batches to target. Both are ordinary permissioned reads,
 * so a caller without `assess.question.view` simply gets no banks to pick from and the editor
 * says so, instead of an empty picker that looks broken.
 */
export default async function AssessmentPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('assessments');
  const { id } = await params;

  try {
    const paper = await apiClient.getAssessment(session.accessToken, id);
    const [banks, batches] = await Promise.all([
      apiClient.listQuestionBanks(session.accessToken).catch(() => []),
      apiClient.listBatches(session.accessToken, paper.courseId).catch(() => []),
    ]);

    return (
      <PaperClient
        paper={paper}
        banks={banks.map((bank) => ({ id: bank.id, name: bank.name }))}
        batches={batches.map((batch) => ({ id: batch.id, name: batch.name }))}
      />
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
