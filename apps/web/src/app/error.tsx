'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { ErrorState } from '@akechi/ui';

/**
 * The boundary for the four routes that belong to no group.
 *
 * `(app)`, `(auth)` and `s/[slug]` each have their own `error.tsx`, and because boundaries
 * cascade down the segment tree those three cover every route inside them — 74 of 78. The
 * remaining four sit directly under `app/`: the landing page, `/offline`, `/status` and
 * `/verify/[code]`.
 *
 * Until this file existed, a throw in any of them fell through to `global-error.tsx`, which is a
 * different thing than it looks: a global error boundary replaces the **entire document**,
 * including `<html>` and `<body>`, so it renders outside the layout, outside the theme, and
 * outside `NextIntlClientProvider` — meaning no branding and no translation, in whatever locale
 * the reader had chosen.
 *
 * `/verify/[code]` is the one that makes this worth a file. It is the public certificate check:
 * the page an employer opens from a link on a CV, usually having never seen this product before.
 * A bare, unstyled, English-only crash there is not a broken page so much as a broken claim about
 * the certificate.
 *
 * `global-error.tsx` stays where it is. It is the boundary for a failure in the root layout
 * itself, which is the one case where there is genuinely no shell left to render inside.
 */
export default function RootError({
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

  return (
    <main className="mx-auto flex min-h-[60vh] w-full max-w-lg items-center px-4">
      {/* `digest` is the server-side hash Next attaches in production — the only handle tying
          what the reader saw to what the server logged, so it is shown rather than swallowed. */}
      <ErrorState title={t('error')} requestId={error.digest} onRetry={reset} />
    </main>
  );
}
