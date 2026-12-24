'use client';

import './globals.css';

/**
 * App Router global error boundary — the last-resort crash screen when even the root layout throws.
 * It renders its own <html>/<body> (it replaces the root layout), so it is deliberately self-
 * contained: no i18n provider, no shell, no data — anything of those could be part of what failed.
 * Its presence also stops the production build from generating Next's legacy Pages `/_error`/`/500`
 * (which pull in `next/document`'s `<Html>` and fail static export — see docs/12 Risk #12).
 */
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body className="min-h-dvh antialiased">
        <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-6 text-center">
          <p className="text-sm font-semibold text-brand">500</p>
          <h1 className="mt-2 text-2xl font-semibold text-fg">Something went wrong</h1>
          <p className="mt-3 text-fg-muted">An unexpected error occurred. Please try again.</p>
          <button
            type="button"
            onClick={() => reset()}
            className="mt-6 rounded-md border border-border px-4 py-2 text-sm font-medium text-fg hover:bg-surface-muted"
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
