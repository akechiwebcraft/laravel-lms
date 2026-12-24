import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SITE_FEATURES, SITE_TRUST } from '../../../config/site-navigation';
import { Icon } from '../../../components/ui/icon';
import { CardGrid, CtaBand, IconCard, PageHero, Section, SectionHeading } from '../sections';

/**
 * What the product does, module by module.
 *
 * The list is generated from `SITE_FEATURES`, which names modules that exist in this repository.
 * Adding a card here for something unbuilt would put a promise on the most public page in the
 * product — the inverse of what `<ModuleStub />` does inside it (CLAUDE.md rule 16).
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('marketing');
  return {
    title: t('meta.productTitle'),
    description: t('meta.productDescription'),
    alternates: { canonical: '/product' },
  };
}

export default async function ProductPage() {
  const t = await getTranslations('marketing');

  return (
    <>
      <PageHero title={t('product.title')} body={t('product.body')} />

      <Section labelledBy="modules">
        <SectionHeading id="modules" title={t('features.title')} body={t('features.body')} />
        <CardGrid columns={3}>
          {SITE_FEATURES.map((feature) => (
            <IconCard
              key={feature.key}
              icon={feature.icon}
              title={t(`features.items.${feature.key}.title`)}
              body={t(`features.items.${feature.key}.body`)}
            />
          ))}
        </CardGrid>
      </Section>

      <Section labelledBy="ai">
        <div className="grid gap-10 lg:grid-cols-2">
          <SectionHeading
            id="ai"
            eyebrow={t('ai.eyebrow')}
            title={t('ai.title')}
            body={t('ai.body')}
          />
          <ul className="space-y-4">
            {(['outline', 'content', 'questions', 'insight'] as const).map((key) => (
              <li key={key} className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
                  <Icon name="Sparkles" size={14} />
                </span>
                <div>
                  <p className="text-sm font-medium text-fg">{t(`ai.points.${key}.title`)}</p>
                  <p className="mt-1 text-sm leading-relaxed text-fg-muted">
                    {t(`ai.points.${key}.body`)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        {/* Said plainly rather than in a footnote: a buyer evaluating an "AI-first" product is
            entitled to know that a human approves what it drafts before a learner sees it. */}
        <p className="mt-8 rounded-lg border border-border bg-surface p-5 text-sm leading-relaxed text-fg-muted">
          {t('ai.disclaimer')}
        </p>
      </Section>

      <Section labelledBy="platform">
        <SectionHeading
          id="platform"
          eyebrow={t('trust.eyebrow')}
          title={t('trust.title')}
          body={t('trust.body')}
        />
        <CardGrid columns={4}>
          {SITE_TRUST.map((item) => (
            <IconCard
              key={item.key}
              icon={item.icon}
              title={t(`trust.items.${item.key}.title`)}
              body={t(`trust.items.${item.key}.body`)}
            />
          ))}
        </CardGrid>
      </Section>

      <CtaBand
        id="product-cta"
        title={t('cta.title')}
        body={t('cta.body')}
        primary={{ href: '/contact', label: t('cta.primary') }}
        secondary={{ href: '/solutions', label: t('nav.solutions') }}
      />
    </>
  );
}
