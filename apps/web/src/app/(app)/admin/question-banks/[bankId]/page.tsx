import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ErrorState } from '@akechi/ui';
import type { QuestionDifficulty, QuestionType } from '@akechi/contracts';
import { readSession } from '../../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';
import { QuestionsClient } from './questions-client';

/**
 * One question bank: its questions, filtered server-side from the URL (E13.1).
 *
 * Filters live in the URL rather than in component state so a filtered view is shareable and the
 * server does the filtering — a client-side filter over one page would silently search only what
 * happened to be loaded, which on a bank of thousands is a wrong answer, not a slow one.
 */
export default async function QuestionBankPage({
  params,
  searchParams,
}: {
  params: Promise<{ bankId: string }>;
  searchParams: Promise<{ type?: string; difficulty?: string; q?: string; page?: string }>;
}) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('questionBanks');
  const { bankId } = await params;
  const { type, difficulty, q, page } = await searchParams;

  try {
    const [bank, questions] = await Promise.all([
      apiClient.getQuestionBank(session.accessToken, bankId),
      apiClient.listQuestions(session.accessToken, bankId, {
        type: type as QuestionType | undefined,
        difficulty: difficulty as QuestionDifficulty | undefined,
        q,
        page: page ? Number(page) : 1,
      }),
    ]);
    // AI status decides whether the suggestion panel exists at all (docs/13 §1.1 rule 6): a
    // deployment with no provider, or a tenant that has spent its budget, gets no affordance
    // rather than a button that fails. A failed status call is the same answer.
    const aiStatus = await apiClient.getAiStatus(session.accessToken).catch(() => null);
    return (
      <QuestionsClient
        bank={bank}
        initial={questions}
        filters={{ type: type ?? '', difficulty: difficulty ?? '', q: q ?? '' }}
        aiStatus={aiStatus?.available ? aiStatus : null}
      />
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
