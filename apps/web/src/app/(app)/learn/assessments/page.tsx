import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { LearnerAssessmentsClient } from './learner-assessments-client';

/**
 * The learner's assessments (E13.3): every published paper on a course they are enrolled in,
 * with — where they cannot sit it — the reason.
 *
 * The reasons come from the API, not from arithmetic done here: whether a paper is open, whether
 * this learner's batch was targeted and how many attempts are left are all decisions the server
 * makes when the Start button is pressed, so showing anything else would be a second opinion.
 */
export default async function LearnerAssessmentsPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('myAssessments');

  try {
    const list = await apiClient.listLearnerAssessments(session.accessToken);
    return <LearnerAssessmentsClient items={list.items} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
