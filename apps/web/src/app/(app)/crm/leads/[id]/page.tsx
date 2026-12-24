import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';
import { LeadClient } from './lead-client';

/** One enquiry: its timeline, its open work, the people it might be a duplicate of, and its applications. */
export default async function LeadPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('crm');
  const { id } = await params;

  try {
    const [detail, members, courses] = await Promise.all([
      apiClient.crmLead(session.accessToken, id),
      apiClient
        .listMembers(session.accessToken, { limit: 200 })
        .then((result) => result.items.map((item) => ({ id: item.id, name: item.name })))
        .catch(() => []),
      apiClient
        .listCourses(session.accessToken, { pageSize: 100, status: 'PUBLISHED' })
        .then((result) => result.items.map((item) => ({ id: item.id, title: item.title })))
        .catch(() => []),
    ]);

    return <LeadClient detail={detail} members={members} courses={courses} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      return <ErrorState title={t('lead.notFound.title')} description={t('lead.notFound.body')} />;
    }
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
