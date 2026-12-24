import { getTranslations } from 'next-intl/server';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { BanksClient } from './banks-client';

/**
 * Question banks (E13.1) — the first Assessment surface, and where every later slice starts:
 * a paper picks from a bank, an attempt snapshots what it picked.
 *
 * Server component: the list is fetched with the session bearer, writes go back through the
 * BFF at /api/assess. A caller without `assess.question.view` gets the honest no-access state
 * rather than an empty page that looks like "no banks yet".
 */
export default async function QuestionBanksPage() {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('questionBanks');

  try {
    const banks = await apiClient.listQuestionBanks(session.accessToken);
    return <BanksClient initial={banks} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
