import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { LearnerAssignmentsClient } from './learner-assignments-client';

/**
 * The learner's assignments (E14): what is set, what they handed in, and what it earned.
 *
 * Whether they may still hand in — and why not — is the API's answer, computed from the deadline,
 * the late policy and their own submission. Recomputing it here would give a second opinion that
 * drifts the moment a policy changes.
 */
export default async function LearnerAssignmentsPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('myAssignments');

  try {
    const list = await apiClient.listLearnerAssignments(session.accessToken);
    return <LearnerAssignmentsClient items={list.items} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
