import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { ChildClient } from './child-client';

/**
 * One child, in full (FR-IDN-13).
 *
 * The id in the URL is not trusted for anything: the API resolves it against this account's own
 * guardian links and answers 404 for a learner who is not their child, which this page renders as
 * an ordinary not-found. A parent typing another learner's id gets exactly what they would get
 * for an id that does not exist — which is the point.
 */
export default async function ChildPage({ params }: { params: Promise<{ childId: string }> }) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('family');
  const { childId } = await params;

  try {
    const child = await apiClient.myChild(session.accessToken, childId);
    return <ChildClient child={child} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
