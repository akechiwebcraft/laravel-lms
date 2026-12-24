import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { ReportsClient } from './reports-client';

/**
 * Analytics (E20): the widget grid, and the reports this person may open.
 *
 * The three fetches are independent and any of them may be refused — a teacher holds
 * `analytics.report.view` but not necessarily `analytics.dashboard.view`, and should still get
 * their reports rather than an error page. So a refusal becomes an absent section, not a failure.
 */
export default async function ReportsPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('reports');

  const [dashboard, reports, entities] = await Promise.all([
    apiClient.analyticsDashboard(session.accessToken).catch(orNull),
    apiClient.reports(session.accessToken).catch(orNull),
    apiClient.reportEntities(session.accessToken).catch(orNull),
  ]);

  if (!dashboard && !reports) {
    return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
  }

  return (
    <ReportsClient
      widgets={dashboard?.widgets ?? []}
      reports={reports?.items ?? []}
      entities={entities?.items ?? []}
    />
  );
}

/** A refusal is an absent section. Anything else is a real failure and is re-thrown. */
function orNull(err: unknown): null {
  if (err instanceof ApiError && (err.status === 403 || err.status === 401)) return null;
  throw err;
}
