import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { RiskClient } from './risk-client';

/**
 * Learners who may be falling behind (E26).
 *
 * Staff only, and the list is produced by a nightly pass rather than on this request: scoring
 * every live enrolment reads four tables, which is precisely the work the ten-second request
 * transaction exists to keep out of a page load.
 */
export default async function RiskPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('risk');

  try {
    const risks = await apiClient.learnerRisks(session.accessToken);
    return <RiskClient risks={risks.items} lastComputedAt={risks.lastComputedAt} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
