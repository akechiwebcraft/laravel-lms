import { getTranslations } from 'next-intl/server';
import { siteNavigation } from '../../config/site-navigation';
import { RouteLink } from '../../components/ui/route-link';

/**
 * Site footer.
 *
 * A server component: it has no state, and keeping it off the client bundle matters on the one
 * page in the product that is loaded by people who have not decided to use it yet.
 *
 * `/status` and `/verify` are linked from here on purpose. Both are real, public, and the sort of
 * thing a buyer checks before signing — a status page nobody can find from the front door is a
 * status page that only helps people who already know the URL.
 */
export async function SiteFooter() {
  const t = await getTranslations('marketing');
  const year = new Date().getUTCFullYear();

  return (
    <footer className="border-t border-border">
      <div className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6">
        <div className="flex flex-col gap-8 sm:flex-row sm:justify-between">
          <div className="max-w-sm">
            <p className="text-base font-semibold text-fg">{t('brand')}</p>
            <p className="mt-2 text-sm leading-relaxed text-fg-muted">{t('footer.blurb')}</p>
          </div>

          <nav aria-label={t('footer.label')}>
            <ul className="grid grid-cols-2 gap-x-8 gap-y-1 text-sm sm:grid-cols-1">
              {siteNavigation.map((item) => (
                <li key={item.key}>
                  <RouteLink
                    href={item.href}
                    className="inline-flex min-h-11 items-center text-fg-muted hover:text-fg hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    {t(item.labelKey)}
                  </RouteLink>
                </li>
              ))}
              <li>
                <RouteLink
                  href="/status"
                  className="inline-flex min-h-11 items-center text-fg-muted hover:text-fg hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {t('footer.status')}
                </RouteLink>
              </li>
              <li>
                <RouteLink
                  href="/login"
                  className="inline-flex min-h-11 items-center text-fg-muted hover:text-fg hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  {t('nav.signIn')}
                </RouteLink>
              </li>
            </ul>
          </nav>
        </div>

        <p className="mt-10 border-t border-border pt-6 text-sm text-fg-muted">
          {t('footer.copyright', { year })}
        </p>
      </div>
    </footer>
  );
}
