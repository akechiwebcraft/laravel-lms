import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { ReportsClient } from './reports-client';

/**
 * Collections, tax and outstanding ageing (FR-FIN-5).
 *
 * The window in the URL applies to money *movement* — billed, collected, refunded. Outstanding
 * and the ageing table are always as at today, because "who owes us money" is not a question
 * about last month.
 */
export default async function FinanceReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; courseId?: string }>;
}) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('financeReports');
  const { from, to, courseId } = await searchParams;

  try {
    const report = await apiClient.collectionsReport(session.accessToken, {
      from: from ? new Date(from).toISOString() : undefined,
      to: to ? new Date(to).toISOString() : undefined,
      courseId,
    });
    const courses = await apiClient
      .listCourses(session.accessToken, { pageSize: 100 })
      .then((result) => result.items.map((item) => ({ id: item.id, title: item.title })))
      .catch(() => []);
    return (
      <ReportsClient
        report={report}
        courses={courses}
        filters={{ from: from ?? '', to: to ?? '', courseId: courseId ?? '' }}
      />
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
