import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import type { Utm } from '@akechi/contracts';
import { Icon } from '../../../components/ui/icon';
import { PageHero, SiteContainer } from '../sections';
import { ContactForm } from './contact-form';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('marketing');
  return {
    title: t('meta.contactTitle'),
    description: t('meta.contactDescription'),
    alternates: { canonical: '/contact' },
  };
}

/**
 * Campaign attribution, read on the server.
 *
 * `?utm_source=…` is the only part of this page that varies by URL, and the contract already has
 * a home for it (`utmSchema`) — the enquiry arrives in the CRM knowing what brought it in. Read
 * here rather than in the form so the form component stays free of `useSearchParams`, which would
 * otherwise push the whole route to the client.
 */
function readUtm(params: Record<string, string | string[] | undefined>): Utm {
  const one = (key: string) => {
    const value = params[key];
    const first = Array.isArray(value) ? value[0] : value;
    // The contract caps these at 120 characters; anything longer is not a campaign name.
    return first ? first.slice(0, 120) : null;
  };
  return {
    utmSource: one('utm_source'),
    utmMedium: one('utm_medium'),
    utmCampaign: one('utm_campaign'),
    utmTerm: one('utm_term'),
    utmContent: one('utm_content'),
  };
}

export default async function ContactPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [t, params] = await Promise.all([getTranslations('marketing'), searchParams]);
  const email = process.env.MARKETING_CONTACT_EMAIL;

  return (
    <>
      <PageHero title={t('contact.title')} body={t('contact.body')} />

      <div className="border-t border-border py-14 sm:py-20">
        <SiteContainer>
          <div className="grid gap-10 lg:grid-cols-[1.1fr_0.9fr]">
            <ContactForm utm={readUtm(params)} />

            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-semibold text-fg">{t('contact.expect.title')}</h2>
                <ul className="mt-4 space-y-3">
                  {(['a', 'b', 'c'] as const).map((key) => (
                    <li key={key} className="flex gap-3">
                      <span className="mt-0.5 text-brand" aria-hidden="true">
                        <Icon name="ShieldCheck" size={16} />
                      </span>
                      <span className="text-sm leading-relaxed text-fg-muted">
                        {t(`contact.expect.points.${key}`)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>

              {/*
                Shown only when an address is actually configured. A `mailto:` to a placeholder is
                worse than no address at all — it looks like a route to a human and is not one.
              */}
              {email && (
                <div className="rounded-lg border border-border bg-surface p-5">
                  <h2 className="text-sm font-semibold text-fg">{t('contact.direct.title')}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-fg-muted">
                    {t('contact.direct.body')}
                  </p>
                  <a
                    href={`mailto:${email}`}
                    className="mt-3 inline-flex min-h-11 items-center text-sm font-medium text-brand hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    {email}
                  </a>
                </div>
              )}

              <div className="rounded-lg border border-border bg-surface p-5">
                <h2 className="text-sm font-semibold text-fg">{t('contact.existing.title')}</h2>
                <p className="mt-2 text-sm leading-relaxed text-fg-muted">
                  {t('contact.existing.body')}
                </p>
              </div>
            </div>
          </div>
        </SiteContainer>
      </div>
    </>
  );
}
