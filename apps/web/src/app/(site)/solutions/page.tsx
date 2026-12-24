import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SITE_AUDIENCES } from '../../../config/site-navigation';
import { Icon } from '../../../components/ui/icon';
import { CtaBand, PageHero, Section, SectionHeading, SiteContainer } from '../sections';

/**
 * The same product, described four ways.
 *
 * One deployment serves a school, a university, a coaching institute and a corporate L&D team —
 * they differ in which modules they switch on and what the roles are called, not in which system
 * they run. Each block below therefore says what that buyer uses, and does not claim a separate
 * edition exists.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('marketing');
  return {
    title: t('meta.solutionsTitle'),
    description: t('meta.solutionsDescription'),
    alternates: { canonical: '/solutions' },
  };
}

export default async function SolutionsPage() {
  const t = await getTranslations('marketing');

  return (
    <>
      <PageHero title={t('solutions.title')} body={t('solutions.body')} />

      {SITE_AUDIENCES.map((audience) => (
        <Section key={audience.key} labelledBy={`audience-${audience.key}`}>
          <div className="grid gap-8 lg:grid-cols-[1fr_1.2fr]">
            <div>
              <span className="flex h-11 w-11 items-center justify-center rounded-md bg-brand-soft text-brand">
                <Icon name={audience.icon} size={22} />
              </span>
              <h2
                id={`audience-${audience.key}`}
                className="mt-4 text-2xl font-semibold text-fg"
              >
                {t(`audiences.items.${audience.key}.title`)}
              </h2>
              <p className="mt-3 text-base leading-relaxed text-fg-muted">
                {t(`solutions.items.${audience.key}.body`)}
              </p>
            </div>
            <ul className="space-y-3 rounded-lg border border-border bg-surface p-5 sm:p-6">
              {(['a', 'b', 'c', 'd'] as const).map((point) => (
                <li key={point} className="flex gap-3">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-brand" aria-hidden="true" />
                  <span className="text-sm leading-relaxed text-fg-muted">
                    {t(`solutions.items.${audience.key}.points.${point}`)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </Section>
      ))}

      <Section labelledBy="migration">
        <SiteContainer className="px-0 sm:px-0">
          <SectionHeading
            id="migration"
            eyebrow={t('migration.eyebrow')}
            title={t('migration.title')}
            body={t('migration.body')}
          />
        </SiteContainer>
      </Section>

      <CtaBand
        id="solutions-cta"
        title={t('cta.title')}
        body={t('cta.body')}
        primary={{ href: '/contact', label: t('cta.primary') }}
        secondary={{ href: '/pricing', label: t('nav.pricing') }}
      />
    </>
  );
}
