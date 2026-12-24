import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import type { QaInboxStatus } from '@akechi/contracts';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { StaffQaList } from './staff-qa-list';

/**
 * Staff Q&A inbox (E9.5). A teacher/moderator's worklist of learners' questions across the tenant
 * — the answering surface E9.4 left for staff (the learner panel is enrolment-gated, so a teacher
 * who is not enrolled had no way in). Server component: the list is fetched with the session token
 * via `apiClient`, and the API enforces `learn.qa.moderate` — a non-moderator gets a clean 403 here
 * rather than any data. Answering/resolving/deleting reuse the same E9.4 endpoints (which already
 * allow staff via `learn.qa.moderate`) through the client component below.
 */
export default async function QaInboxPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('qaInbox');
  const status: QaInboxStatus = (await searchParams).status === 'all' ? 'all' : 'open';

  let questions;
  try {
    questions = await apiClient.staffQuestions(session.accessToken, status);
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }

  return <StaffQaList questions={questions} status={status} />;
}
