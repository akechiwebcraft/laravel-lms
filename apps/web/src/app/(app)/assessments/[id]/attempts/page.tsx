import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { ErrorState } from '@akechi/ui';
import { readSession } from '../../../../../lib/server/session';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';
import { RegisterClient } from './register-client';

/**
 * Who sat this paper (`assess.attempt.view`).
 *
 * The counterpart to the marking queue next door, and deliberately its opposite: named rather
 * than anonymised, every sitting rather than only the unmarked ones, and read-only — awarding a
 * mark stays on the marking screen behind its own permission.
 */
export default async function AttemptRegisterPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ attempt?: string }>;
}) {
  const session = await readSession();
  if (!session) return null;

  const t = await getTranslations('register');
  const { id } = await params;
  const { attempt } = await searchParams;

  try {
    const register = await apiClient.attemptRegister(session.accessToken, id);
    const open = attempt ? await apiClient.attemptReview(session.accessToken, attempt) : null;
    // Integrity signals (E28) are a separate key from reading the sitting — a reader without it
    // sees the answers and no tally, which is the intended split rather than a failure.
    const integrity = attempt
      ? await apiClient.attemptIntegrity(session.accessToken, attempt).catch(() => null)
      : null;
    return <RegisterClient register={register} open={open} integrity={integrity} />;
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    if (err instanceof ApiError && err.status === 403) {
      return <ErrorState title={t('noAccess.title')} description={t('noAccess.body')} />;
    }
    return <ErrorState title={t('loadError')} />;
  }
}
