'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { ErrorState } from '@akechi/ui';

/**
 * Error boundary for every signed-in page.
 *
 * Without one, a throw inside any page unmounted the whole tree and left a blank screen —
 * indistinguishable, from the user's side, from the "nothing happened" that the missing
 * loading boundary produced. `reset()` re-renders the segment, so a transient API failure
 * costs a click rather than a full reload and a lost place in the app.
 *
 * `digest` is the server-side error hash Next puts on the error in production; it is the
 * only handle that ties what the user saw to what the server logged, which is why it is
 * shown rather than swallowed.
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('common');

  useEffect(() => {
    console.error(error);
  }, [error]);

  return <ErrorState title={t('error')} requestId={error.digest} onRetry={reset} />;
}
