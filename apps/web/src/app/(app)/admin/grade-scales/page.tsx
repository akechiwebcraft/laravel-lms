import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { GradeScalesClient } from './grade-scales-client';

/**
 * Letter and GPA scales (FR-GRD-1) — the institute's statement of what an A means.
 *
 * Reading the list rides on `grade.grade.view`, which anyone who can see a gradebook holds;
 * writing needs `grade.grade.manage`, and the API is what enforces that. The screen shows the
 * scales either way, because a teacher who can see a letter should be able to see the table it
 * came from.
 */
export default async function GradeScalesPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('gradeScales');

  try {
    const scales = await apiClient.gradeScales(session.accessToken);
    return <GradeScalesClient initial={scales.items} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
