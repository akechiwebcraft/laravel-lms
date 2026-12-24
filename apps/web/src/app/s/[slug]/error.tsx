'use client';

import { useEffect } from 'react';
import { ErrorState } from '@akechi/ui';

/**
 * Public-site error boundary.
 *
 * Deliberately not translated: this renders for a visitor with no session, and the strings
 * are the two the layout above already hardcodes. A 404 does not reach here — `notFound()`
 * in the layout routes to not-found.tsx — so this is a real failure, and it must not leak
 * which institute exists by varying its wording.
 */
export default function PublicSiteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return <ErrorState requestId={error.digest} onRetry={reset} />;
}
