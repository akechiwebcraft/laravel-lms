import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import type { ApplicationStatus } from '@akechi/contracts';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { ApplicationsClient } from './applications-client';

/** Admissions decisions and the conversion to an enrolment (FR-CRM-5). */
export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; page?: string }>;
}) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('crm');
  const params = await searchParams;

  try {
    const applications = await apiClient.crmApplications(session.accessToken, {
      status: params.status as ApplicationStatus | undefined,
      q: params.q,
      page: params.page ? Number(params.page) : 1,
    });
    return (
      <ApplicationsClient
        applications={applications}
        filters={{ status: params.status ?? '', q: params.q ?? '' }}
      />
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
