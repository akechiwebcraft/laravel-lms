import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { PlatformClient } from './platform-client';

/**
 * Feature flags, API keys and the job console (E23).
 *
 * Three independent panels, three independent permissions — so a refusal on one is an absent
 * section rather than an error page for the other two.
 */
export default async function PlatformPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('platform');

  const [flags, keys, jobs] = await Promise.all([
    apiClient.featureFlags(session.accessToken).catch(orNull),
    apiClient.apiKeys(session.accessToken).catch(orNull),
    apiClient.jobConsole(session.accessToken).catch(orNull),
  ]);

  if (!flags && !keys && !jobs) {
    return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
  }

  return <PlatformClient flags={flags?.items ?? []} keys={keys?.items ?? []} queues={jobs?.queues ?? []} />;
}

function orNull(err: unknown): null {
  if (err instanceof ApiError && (err.status === 403 || err.status === 401)) return null;
  throw err;
}
