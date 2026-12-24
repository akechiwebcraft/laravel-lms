import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { AttendanceClient } from './attendance-client';

/**
 * The attendance register (FR-ATT-1/2/3) — one course at a time.
 *
 * Staff-only, unlike `/live`, which serves both audiences: a learner's own attendance appears on
 * their class list and in the correction they can ask for there, so there is nothing here for
 * them that would not be a worse version of it.
 *
 * The pending corrections are fetched beside the register but their failure is not the page's
 * failure — a teacher who can read a register but not decide corrections still gets the register.
 */
export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ course?: string }>;
}) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('attendance');
  const { course } = await searchParams;

  const courses = await apiClient
    .listCourses(session.accessToken, { pageSize: 100 })
    .then((result) => result.items.map((item) => ({ id: item.id, title: item.title })))
    .catch(() => []);

  if (courses.length === 0) {
    return <ErrorState title={t('noCourses.title')} description={t('noCourses.body')} />;
  }

  const courseId = course ?? courses[0]?.id ?? '';
  try {
    const register = await apiClient.attendanceRegister(session.accessToken, courseId);
    const pending = await apiClient
      .regularizations(session.accessToken, { courseId, status: 'PENDING' })
      .then((result) => result.items)
      .catch(() => []);
    return <AttendanceClient register={register} courses={courses} pending={pending} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
