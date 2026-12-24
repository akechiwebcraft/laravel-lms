import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';
import { AttemptClient } from './attempt-client';

/**
 * One sitting (E13.3).
 *
 * The attempt is fetched on the server with the session bearer — including `serverTime` and
 * `remainingSeconds`, which is what the countdown is seeded from. A reload therefore re-reads the
 * clock from the server rather than continuing a browser-side one, which is the whole point of a
 * server-authoritative timer: refreshing the page cannot buy time.
 *
 * Someone else's attempt 404s here for the same reason it does in the API — a 403 would confirm
 * the id exists.
 */
export default async function AttemptPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('attempt');
  const { id } = await params;

  try {
    const attempt = await apiClient.getAttempt(session.accessToken, id);
    return <AttemptClient attempt={attempt} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
