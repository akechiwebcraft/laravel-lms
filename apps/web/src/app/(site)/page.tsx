import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SITE_AUDIENCES, SITE_FEATURES, SITE_TRUST } from '../../config/site-navigation';
import { readSession } from '../../lib/server/session';
import { Icon } from '../../components/ui/icon';
import {
  CardGrid,
  CtaBand,
  IconCard,
  PrimaryLink,
  SecondaryLink,
  Section,
  SectionHeading,
  SiteContainer,
} from './sections';

/**
 * The landing page — what the bare domain serves.
 *
 * It used to be a redirect: signed in went to `/dashboard`, signed out went to `/login`, and the
 * product had no public face at all. That is defensible for an internal tool and wrong for
 * something sold to institutions — every visitor who had not already bought it met a password
 * prompt and no way to find out what they were being asked to sign in to.
 *
 * The redirect has not been lost so much as moved into the header: a visitor with a live session
 * gets a "Go to dashboard" action in the top right of every page here, which is the same journey
 * in one click and without hijacking the address someone typed.
 */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('marketing');
  return {
    // Absolute: the root layout's `%s · Akechi Lms` template would otherwise stutter the brand.
    title: { absolute: t('meta.homeTitle') },
    description: t('meta.homeDescription'),
    alternates: { canonical: '/' },
  };
}

export default async function LandingPage() {
  const [t, session] = await Promise.all([getTranslations('marketing'), readSession()]);

  return (
    <>
      {/* Hero. No border-top — it is the first thing under the header. */}
      <div className="py-16 sm:py-24">
        <SiteContainer>
          <p className="text-caption uppercase tracking-wide text-brand">{t('hero.eyebrow')}</p>
          <h1 className="mt-3 max-w-3xl text-3xl font-semibold tracking-tight text-fg sm:text-5xl sm:leading-tight">
            {t('hero.title')}
          </h1>
          <p className="mt-5 max-w-2xl text-base leading-relaxed text-fg-muted sm:text-lg">
            {t('hero.body')}
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {/* The primary action follows the visitor, not the marketing funnel: someone who is
                already signed in is not a lead, and asking them to "book a demo" of the product
                they are logged into is the kind of detail that makes a site feel unattended. */}
            {session ? (
              <PrimaryLink href="/dashboard">{t('hero.ctaDashboard')}</PrimaryLink>
            ) : (
              <PrimaryLink href="/contact">{t('hero.ctaPrimary')}</PrimaryLink>
            )}
            <SecondaryLink href="/product">{t('hero.ctaSecondary')}</SecondaryLink>
          </div>
          <p className="mt-6 text-sm text-fg-muted">{t('hero.note')}</p>
        </SiteContainer>
      </div>

      <Section labelledBy="audiences">
        <SectionHeading
          id="audiences"
          eyebrow={t('audiences.eyebrow')}
          title={t('audiences.title')}
          body={t('audiences.body')}
        />
        <CardGrid columns={4}>
          {SITE_AUDIENCES.map((audience) => (
            <IconCard
              key={audience.key}
              icon={audience.icon}
              title={t(`audiences.items.${audience.key}.title`)}
              body={t(`audiences.items.${audience.key}.body`)}
            />
          ))}
        </CardGrid>
      </Section>

      <Section labelledBy="capabilities">
        <SectionHeading
          id="capabilities"
          eyebrow={t('features.eyebrow')}
          title={t('features.title')}
          body={t('features.body')}
        />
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

      <Section labelledBy="one-login">
        <div className="grid gap-10 lg:grid-cols-2">
          <SectionHeading
            id="one-login"
            eyebrow={t('single.eyebrow')}
            title={t('single.title')}
            body={t('single.body')}
          />
          <ul className="space-y-4">
            {(['roles', 'stack', 'brand'] as const).map((key) => (
              <li key={key} className="flex gap-3">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand">
                  <Icon name="ShieldCheck" size={14} />
                </span>
                <div>
                  <p className="text-sm font-medium text-fg">{t(`single.points.${key}.title`)}</p>
                  <p className="mt-1 text-sm leading-relaxed text-fg-muted">
                    {t(`single.points.${key}.body`)}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </Section>

      <Section labelledBy="trust">
        <SectionHeading
          id="trust"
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
        id="home-cta"
        title={t('cta.title')}
        body={t('cta.body')}
        primary={{ href: '/contact', label: t('cta.primary') }}
        secondary={{ href: '/pricing', label: t('cta.secondary') }}
      />
    </>
  );
}
