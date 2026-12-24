import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { AssignmentDetailClient } from './assignment-detail-client';

/**
 * One assignment (E14): its rules, and the work handed in against it.
 *
 * The submissions list is fetched separately and allowed to fail: `assign.submission.view` is a
 * different key from `assign.assignment.view`, so someone may legitimately hold one without the
 * other — the page then shows the assignment without the hand-ins rather than a 403 for both.
 */
export default async function AssignmentPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('assignments');
  const { id } = await params;

  try {
    const assignment = await apiClient.getAssignment(session.accessToken, id);
    const submissions = await apiClient.assignmentSubmissions(session.accessToken, id).catch(() => null);
    return <AssignmentDetailClient assignment={assignment} submissions={submissions} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
