import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../lib/server/session';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { PlacementsClient } from './placements-client';

/**
 * Placements (E22) — one page, two audiences.
 *
 * A learner gets the open roles and their own applications; the placement cell gets everything
 * plus the funnel. Which one you are is decided by the API from your grants, so this page asks
 * for all four things and treats a refusal as an absent section rather than an error.
 */
export default async function PlacementsPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('placements');

  const [jobs, applications, funnel, drives] = await Promise.all([
    apiClient.jobPosts(session.accessToken).catch(orNull),
    apiClient.jobApplications(session.accessToken).catch(orNull),
    apiClient.placementFunnel(session.accessToken).catch(orNull),
    apiClient.placementDrives(session.accessToken).catch(orNull),
  ]);

  if (!jobs && !applications) {
    return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
  }

  return (
    <PlacementsClient
      jobs={jobs?.items ?? []}
      applications={applications?.items ?? []}
      funnel={funnel}
      drives={drives?.items ?? []}
    />
  );
}

/** A refusal is an absent section. Anything else is a real failure and is re-thrown. */
function orNull(err: unknown): null {
  if (err instanceof ApiError && (err.status === 403 || err.status === 401)) return null;
  throw err;
}
