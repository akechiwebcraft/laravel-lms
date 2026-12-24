import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';
import { MarkingClient } from './marking-client';

/**
 * The marking queue for one paper (E13.4).
 *
 * Only attempts still waiting on a person appear here — an objective paper is marked at submit,
 * so a queue that listed everything would be a list of work already done. Candidates are
 * identified by a reference rather than a name (FR-ASM-9): marking is anonymised, and the audit
 * trail is where "whose paper was this" lives.
 */
export default async function MarkingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ attempt?: string }>;
}) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('marking');
  const { id } = await params;
  const { attempt } = await searchParams;

  try {
    const queue = await apiClient.evaluationQueue(session.accessToken, id);
    // One attempt open at a time: the marker picks from the queue and the page loads that paper.
    const open = attempt ? await apiClient.attemptForMarking(session.accessToken, attempt) : null;
    return <MarkingClient queue={queue} open={open} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
