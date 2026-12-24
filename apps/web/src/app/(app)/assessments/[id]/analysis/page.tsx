import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';
import { ItemAnalysisClient } from './analysis-client';

/**
 * How each question on this paper behaved (FR-ASM-11).
 *
 * Under `assess.result.view` — the same authority as reading the results, because these numbers
 * are the results read down the columns instead of across the rows.
 */
export default async function ItemAnalysisPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('itemAnalysis');
  const { id } = await params;

  try {
    const report = await apiClient.itemAnalysis(session.accessToken, id);
    return <ItemAnalysisClient report={report} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
