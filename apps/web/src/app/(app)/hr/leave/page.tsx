import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { LeaveClient } from './leave-client';

/**
 * Leave (E25).
 *
 * One read serves the colleague and the approver, because the API already answers differently
 * for each: `toDecide` comes back empty for somebody who cannot approve, rather than full and
 * hidden by the client. Who is off next week is personal information about everybody at once.
 */
export default async function LeavePage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('leave');

  try {
    const overview = await apiClient.leaveOverview(session.accessToken);
    return <LeaveClient overview={overview} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
