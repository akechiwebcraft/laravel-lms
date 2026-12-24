import type { Route } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { ThemeToggle } from '../../../components/theme/theme-toggle';

/**
 * The public website (E21).
 *
 * Outside every route group with a session: no `AppShell`, no nav registry, no `<Can>`, no
 * cookie. What a visitor sees is decided entirely by what the API's public routes return, which
 * is decided entirely by what the institute published. A component here that read the session
 * would be a bug, not a feature — the same page has to render identically for a stranger and for
 * the head of the institute.
 */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  try {
    const site = await apiClient.publicSite(slug);
    return {
      title: site.seoTitle ?? site.institute.name,
      description: site.seoDesc ?? site.tagline ?? undefined,
    };
  } catch {
    return { title: 'Not found' };
  }
}

export default async function PublicSiteLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  // Only for chrome the visitor can operate (the theme toggle's labels). Page content still
  // comes entirely from what the institute published — no message catalog decides that.
  const messages = await getMessages();

  let site;
  try {
    site = await apiClient.publicSite(slug);
  } catch (err) {
    // An institute that does not exist, one that is suspended, and one whose site is not online
    // all answer the same way — the API refuses to distinguish them, and neither does this.
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }

  return (
    <NextIntlClientProvider messages={messages}>
      {/* `bg-surface-bg`, not `bg-bg` — the preset defines `surface.bg` and there is no bare
          `bg` colour, so the old class generated no rule at all. */}
      <div className="min-h-dvh bg-surface-bg text-fg">
        <header className="border-b border-border">
          <div className="mx-auto flex w-full max-w-4xl flex-wrap items-center justify-between gap-4 px-4 py-4">
            <Link href={`/s/${slug}` as Route} className="text-lg font-semibold text-fg hover:underline">
              {site.institute.name}
            </Link>
            <nav aria-label={site.institute.name}>
              <ul className="flex flex-wrap gap-4 text-sm">
                {site.nav.map((item) => (
                  <li key={item.slug}>
                    <Link
                      href={`/s/${slug}/${item.slug}` as Route}
                      className="text-fg-muted hover:text-fg hover:underline"
                    >
                      {item.title}
                    </Link>
                  </li>
                ))}
                <li>
                  <Link
                    href={`/s/${slug}/blog` as Route}
                    className="text-fg-muted hover:text-fg hover:underline"
                  >
                    News
                  </Link>
                </li>
              </ul>
            </nav>
            {/* Outside the <nav> list: it is a control, not a destination. */}
            <ThemeToggle />
          </div>
        </header>

        <main className="mx-auto w-full max-w-4xl px-4 py-8">{children}</main>

        <footer className="border-t border-border">
          <div className="mx-auto w-full max-w-4xl px-4 py-6 text-sm text-fg-muted">
            <p>{site.institute.name}</p>
            {site.address && <p className="mt-1">{site.address}</p>}
            <p className="mt-1">
              {site.contactEmail && <a href={`mailto:${site.contactEmail}`}>{site.contactEmail}</a>}
              {site.contactEmail && site.contactPhone && ' · '}
              {site.contactPhone}
            </p>
            {Object.keys(site.socialLinks).length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-3">
                {Object.entries(site.socialLinks).map(([name, href]) => (
                  <li key={name}>
                    {/* The API only ever stores http(s) here; the contract refuses anything else. */}
                    <a
                      href={href}
                      rel="noopener noreferrer nofollow"
                      target="_blank"
                      className="hover:underline"
                    >
                      {name}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </footer>
      </div>
    </NextIntlClientProvider>
  );
}
