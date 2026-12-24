'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { ErrorState } from '@akechi/ui';

/** A blank sign-in page is the worst place to leave someone: they cannot even get in to report it. */
export default function AuthError({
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
