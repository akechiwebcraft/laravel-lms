import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { PracticeClient } from './practice-client';

/**
 * Interview practice (E26).
 *
 * The AI status is read first and the screen changes shape around it: with no provider configured
 * the feature is *absent*, with an honest sentence saying so, rather than present and broken. That
 * is the rule every AI surface in this product follows (docs/13 §1.5 rule 6).
 */
export default async function PracticePage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('practice');

  try {
    const [interviews, ai] = await Promise.all([
      apiClient.mockInterviews(session.accessToken),
      apiClient.getAiStatus(session.accessToken).catch(() => null),
    ]);
    return <PracticeClient interviews={interviews.items} available={ai?.available ?? false} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
