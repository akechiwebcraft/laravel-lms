import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SITE_PLANS } from '../../../config/site-navigation';
import { Icon } from '../../../components/ui/icon';
import { CtaBand, PageHero, PrimaryLink, SecondaryLink, Section, SectionHeading } from '../sections';

/**
 * Plans, and why there are no numbers on them.
 *
 * Every figure that would go on this page depends on things only a conversation establishes:
 * learner count, which modules are switched on, where the data has to live, and how much of a
 * previous system has to be migrated. Printing a number anyway would be a fabrication a prospect
 * could reasonably rely on, which is the same failure `<ModuleStub />` exists to prevent inside the
 * product — so the cards describe what is included and the price comes from a quote.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('marketing');
  return {
    title: t('meta.pricingTitle'),
    description: t('meta.pricingDescription'),
    alternates: { canonical: '/pricing' },
  };
}

const PLAN_POINTS = ['a', 'b', 'c', 'd'] as const;
const FAQ_KEYS = ['price', 'migration', 'data', 'support'] as const;

export default async function PricingPage() {
  const t = await getTranslations('marketing');

  return (
    <>
      <PageHero title={t('pricing.title')} body={t('pricing.body')} />

      <Section labelledBy="plans">
        <SectionHeading id="plans" title={t('pricing.plansTitle')} body={t('pricing.plansBody')} />

        <ul className="mt-10 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {SITE_PLANS.map((plan) => (
            <li
              key={plan.key}
              className={`flex flex-col rounded-lg border bg-surface p-6 ${
                plan.featured ? 'border-brand' : 'border-border'
              }`}
            >
              {/* The highlight is a visual emphasis; it is announced too, so the recommendation is
                  not information only sighted readers receive. */}
              {plan.featured && (
                <p className="mb-3 inline-flex w-fit rounded-full bg-brand-soft px-3 py-1 text-caption uppercase tracking-wide text-brand">
                  {t('pricing.recommended')}
                </p>
              )}
              <h3 className="text-lg font-semibold text-fg">{t(`pricing.plans.${plan.key}.name`)}</h3>
              <p className="mt-2 text-sm leading-relaxed text-fg-muted">
                {t(`pricing.plans.${plan.key}.for`)}
              </p>
              <p className="mt-4 text-base font-medium text-fg">{t('pricing.onRequest')}</p>

              <ul className="mt-5 flex-1 space-y-3">
                {PLAN_POINTS.map((point) => (
                  <li key={point} className="flex gap-3">
                    <span className="mt-0.5 text-brand" aria-hidden="true">
                      <Icon name="ShieldCheck" size={16} />
                    </span>
                    <span className="text-sm leading-relaxed text-fg-muted">
                      {t(`pricing.plans.${plan.key}.points.${point}`)}
                    </span>
                  </li>
                ))}
              </ul>

              <div className="mt-6">
                {plan.featured ? (
                  <PrimaryLink href="/contact">{t('pricing.cta')}</PrimaryLink>
                ) : (
                  <SecondaryLink href="/contact">{t('pricing.cta')}</SecondaryLink>
                )}
              </div>
            </li>
          ))}
        </ul>

        <p className="mt-8 rounded-lg border border-border bg-surface p-5 text-sm leading-relaxed text-fg-muted">
          {t('pricing.included')}
        </p>
      </Section>

      <Section labelledBy="faq">
        <SectionHeading id="faq" title={t('faq.title')} />
        <ul className="mt-8 divide-y divide-border border-y border-border">
          {FAQ_KEYS.map((key) => (
            <li key={key} className="py-5">
              {/* `<details>` rather than a scripted accordion: keyboard operable, announced as
                  expandable, and open-able before hydration — on a page read by people on the slow
                  end of a conference-hotel connection. */}
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-md text-base font-medium text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand">
                  {t(`faq.items.${key}.q`)}
                  <span
                    className="shrink-0 text-fg-muted transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  >
                    <Icon name="ChevronDown" size={18} />
                  </span>
                </summary>
                <p className="mt-3 text-sm leading-relaxed text-fg-muted">{t(`faq.items.${key}.a`)}</p>
              </details>
            </li>
          ))}
        </ul>
      </Section>

      <CtaBand
        id="pricing-cta"
        title={t('cta.title')}
        body={t('cta.body')}
        primary={{ href: '/contact', label: t('cta.primary') }}
        secondary={{ href: '/product', label: t('nav.product') }}
      />
    </>
  );
}
