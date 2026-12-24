import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import type { AssessmentStatus, AssessmentType } from '@akechi/contracts';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { AssessmentsClient } from './assessments-client';

/**
 * Assessments (E13.2) — the papers built over the E13.1 question bank.
 *
 * Server component: the list and the courses a new paper can be attached to are fetched with the
 * session bearer; writes go back through the BFF at /api/assess. Filters live in the URL so the
 * server does the filtering — a client-side filter over one page silently searches only what
 * happened to load.
 *
 * This is the staff view. A learner's list of the papers set for them arrives with attempts
 * (E13.3), which is also where the availability window starts to mean something.
 */
export default async function AssessmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; type?: string; q?: string; page?: string }>;
}) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('assessments');
  const { status, type, q, page } = await searchParams;

  try {
    const list = await apiClient.listAssessments(session.accessToken, {
      status: status as AssessmentStatus | undefined,
      type: type as AssessmentType | undefined,
      q,
      page: page ? Number(page) : 1,
    });

    // Courses are needed only in order to create a paper. Someone who cannot see courses still
    // sees the list; the create dialog is the thing with nothing to offer, and it says so.
    const courses = await apiClient
      .listCourses(session.accessToken, { pageSize: 100 })
      .then((result) => result.items.map((course) => ({ id: course.id, title: course.title })))
      .catch(() => []);

    return (
      <AssessmentsClient
        initial={list}
        courses={courses}
        filters={{ status: status ?? '', type: type ?? '', q: q ?? '' }}
      />
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
