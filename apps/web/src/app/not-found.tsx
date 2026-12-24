import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

/**
 * App Router 404. Its presence also stops the production build from falling back to Next's
 * legacy Pages-Router `/404` (which pulls in `next/document`'s `<Html>` and fails static export —
 * see docs/12 Risk #12). Rendered inside the root layout, so it inherits the theme tokens; copy
 * comes from i18n via the server helper (the request config is request-independent, so it resolves
 * during static generation).
 */
export default async function NotFound() {
  const t = await getTranslations('notFound');
  return (
    <main
      id="main"
      className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-6 text-center"
    >
      <p className="text-sm font-semibold text-brand">{t('code')}</p>
      <h1 className="mt-2 text-2xl font-semibold text-fg">{t('title')}</h1>
      <p className="mt-3 text-fg-muted">{t('body')}</p>
      <Link
        href="/"
        className="mt-6 rounded-md border border-border px-4 py-2 text-sm font-medium text-fg hover:bg-surface-muted"
      >
        {t('home')}
      </Link>
    </main>
  );
}
