import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { GradebookClient } from './gradebook-client';
import { MyGradesClient } from './my-grades-client';

/**
 * The gradebook (E16).
 *
 * Staff pick a course and get the grid; a learner gets their own line on every course. As with
 * live classes, which of the two this is comes from the API's answer rather than from a role name
 * guessed here: the staff grid is attempted first, and a 403 falls through to the learner view.
 */
export default async function GradebookPage({
  searchParams,
}: {
  searchParams: Promise<{ course?: string }>;
}) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('gradebook');
  const { course } = await searchParams;

  const courses = await apiClient
    .listCourses(session.accessToken, { pageSize: 100 })
    .then((result) => result.items.map((item) => ({ id: item.id, title: item.title })))
    .catch(() => []);

  if (courses.length > 0) {
    const courseId = course ?? courses[0]?.id ?? '';
    try {
      const book = await apiClient.getGradebook(session.accessToken, courseId);
      // The scales list rides on `grade.grade.view` like the grid itself, but a failure here is
      // not a failure of the gradebook: an institute with no scales gets the grid without letters.
      const scales = await apiClient
        .gradeScales(session.accessToken)
        .then((result) => result.items)
        .catch(() => []);
      return <GradebookClient gradebook={book} courses={courses} scales={scales} />;
    } catch (err) {
      if (!(err instanceof ApiError) || (err.status !== 403 && err.status !== 404)) {
        return <ErrorState title={t('loadError')} />;
      }
      // Falls through to the learner view: seeing courses does not mean seeing a gradebook.
    }
  }

  try {
    const mine = await apiClient.myGrades(session.accessToken);
    return <MyGradesClient grades={mine} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
