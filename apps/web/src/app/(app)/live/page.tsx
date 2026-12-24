import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { LiveClient } from './live-client';

/**
 * Live classes (E15).
 *
 * One route, two audiences, decided by what the caller may do rather than by a role name: staff
 * get the schedule they manage, a learner gets the classes they are expected at. The staff list
 * is tried first and a 403 falls through to the learner list — the API is the authority on which
 * of the two this person is, and asking it is cheaper than duplicating the rule here.
 */
export default async function LivePage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('live');
  const { page } = await searchParams;

  try {
    const staff = await apiClient
      .listLiveSessions(session.accessToken, { page: page ? Number(page) : 1 })
      .catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 403) return null;
        throw err;
      });

    if (staff) {
      const courses = await apiClient
        .listCourses(session.accessToken, { pageSize: 100 })
        .then((result) => result.items.map((course) => ({ id: course.id, title: course.title })))
        .catch(() => []);
      return <LiveClient staff={staff} courses={courses} learner={null} />;
    }

    const learner = await apiClient.listLearnerLiveSessions(session.accessToken);
    return <LiveClient staff={null} courses={[]} learner={learner} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
