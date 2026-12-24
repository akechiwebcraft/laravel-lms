import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';
import { CoursePlayer } from './course-player';

/**
 * The learner course player (E9.1). Server component: fetches the enrollment-gated course view
 * with the session bearer. A 403 here means "not enrolled" — an honest state, not an error;
 * a 404 means the course does not exist in this tenant.
 */
export default async function LearnerCoursePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('player');

  try {
    const course = await apiClient.getLearnerCourse(session.accessToken, id);
    return <CoursePlayer course={course} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('notEnrolled.title')} description={t('notEnrolled.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
