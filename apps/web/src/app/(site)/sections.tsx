import { Icon } from '../../components/ui/icon';
import { RouteLink } from '../../components/ui/route-link';

/**
 * The commercial site's layout vocabulary.
 *
 * Five pages share one set of shapes so the site reads as one product rather than five documents.
 * These are presentation only — no data, no session, no translation lookups. Every string arrives
 * as a prop from a page that has already resolved it through `next-intl`, which keeps rule 17
 * checkable: if a literal sentence ever appears on this surface, it appears in a page file where a
 * reviewer is looking for it, not buried in a shared component.
 *
 * Spacing is deliberately larger than the signed-in product's. The app is a dense working surface;
 * this is a page someone reads once, on a phone, having arrived from a search result.
 */

/** Page width. Matches the public tenant site's `max-w-4xl` shell one level up for prose. */
export function SiteContainer({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`mx-auto w-full max-w-5xl px-4 sm:px-6 ${className}`}>{children}</div>;
}

export function Section({
  children,
  className = '',
  labelledBy,
}: {
  children: React.ReactNode;
  className?: string;
  labelledBy?: string;
}) {
  return (
    <section aria-labelledby={labelledBy} className={`border-t border-border py-14 sm:py-20 ${className}`}>
      <SiteContainer>{children}</SiteContainer>
    </section>
  );
}

/**
 * The heading pair every section opens with.
 *
 * `id` is required rather than optional: each section is an `aria-labelledby` target, and a
 * landmark that names nothing is worse than no landmark at all for anyone navigating by region.
 */
export function SectionHeading({
  id,
  eyebrow,
  title,
  body,
}: {
  id: string;
  eyebrow?: string;
  title: string;
  body?: string;
}) {
  return (
    <div className="max-w-2xl">
      {eyebrow && (
        <p className="text-caption uppercase tracking-wide text-brand">{eyebrow}</p>
      )}
      <h2 id={id} className="mt-2 text-2xl font-semibold text-fg sm:text-3xl">
        {title}
      </h2>
      {body && <p className="mt-3 text-base leading-relaxed text-fg-muted">{body}</p>}
    </div>
  );
}

/**
 * Responsive card grid. One column at 360px — the width CLAUDE.md rule 18 asks every surface to be
 * verified at, and the width most of this page's readers will actually be holding.
 */
export function CardGrid({ children, columns = 3 }: { children: React.ReactNode; columns?: 2 | 3 | 4 }) {
  const wide = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-2 lg:grid-cols-3', 4: 'sm:grid-cols-2 lg:grid-cols-4' };
  return <ul className={`mt-10 grid grid-cols-1 gap-4 ${wide[columns]}`}>{children}</ul>;
}

export function IconCard({ icon, title, body }: { icon: string; title: string; body: string }) {
  return (
    <li className="rounded-lg border border-border bg-surface p-5">
      <span className="flex h-10 w-10 items-center justify-center rounded-md bg-brand-soft text-brand">
        <Icon name={icon} size={20} />
      </span>
      <h3 className="mt-4 text-base font-semibold text-fg">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-fg-muted">{body}</p>
    </li>
  );
}

/**
 * The two link styles the site uses, as `next/link` rather than `<a>`.
 *
 * Prefetching matters more here than anywhere else in the product: a visitor deciding whether to
 * read the pricing page should not wait for a round trip to find out.
 */
export function PrimaryLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <RouteLink
      href={href}
      className="inline-flex min-h-11 items-center justify-center rounded-md bg-brand px-5 text-sm font-medium text-fg-inverse transition-colors hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-bg"
    >
      {children}
    </RouteLink>
  );
}

export function SecondaryLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <RouteLink
      href={href}
      className="inline-flex min-h-11 items-center justify-center rounded-md border border-border bg-surface px-5 text-sm font-medium text-fg transition-colors hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-bg"
    >
      {children}
    </RouteLink>
  );
}

/** The closing band every page ends on, so no page is a dead end. */
export function CtaBand({
  id,
  title,
  body,
  primary,
  secondary,
}: {
  id: string;
  title: string;
  body: string;
  primary: { href: string; label: string };
  secondary: { href: string; label: string };
}) {
  return (
    <Section labelledBy={id}>
      <div className="rounded-lg border border-border bg-surface p-6 sm:p-10">
        <h2 id={id} className="text-2xl font-semibold text-fg">
          {title}
        </h2>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-fg-muted">{body}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <PrimaryLink href={primary.href}>{primary.label}</PrimaryLink>
          <SecondaryLink href={secondary.href}>{secondary.label}</SecondaryLink>
        </div>
      </div>
    </Section>
  );
}

/**
 * The opening block of an inner page (`/product`, `/pricing`, …).
 *
 * The landing page does not use this — it has a hero of its own with the product's one-sentence
 * claim and the two entry points — but every other page needs the same title/subtitle rhythm.
 */
export function PageHero({ title, body }: { title: string; body: string }) {
  return (
    <div className="py-14 sm:py-20">
      <SiteContainer>
        <h1 className="max-w-3xl text-3xl font-semibold tracking-tight text-fg sm:text-4xl">{title}</h1>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-fg-muted sm:text-lg">{body}</p>
      </SiteContainer>
    </div>
  );
}
