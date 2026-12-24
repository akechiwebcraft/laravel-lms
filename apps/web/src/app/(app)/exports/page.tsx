import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { ExportsClient } from './exports-client';

/**
 * Exports (E24).
 *
 * The subject list is the *report* registry, trimmed to this caller's grants by the API — so an
 * export can never reach records a report could not, and the screen cannot offer a subject the
 * server would refuse.
 */
export default async function ExportsPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('exports');

  try {
    const [jobs, entities] = await Promise.all([
      apiClient.exportJobs(session.accessToken),
      apiClient.reportEntities(session.accessToken).catch(() => ({ items: [] })),
    ]);
    return <ExportsClient jobs={jobs.items} entities={entities.items} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
