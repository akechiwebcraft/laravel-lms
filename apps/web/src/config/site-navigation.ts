/**
 * Registry for the commercial website — the public, signed-out surface at `/`.
 *
 * Same rule as `navigation.ts`: the structure lives here and the words live in the message
 * catalog, so a page never hard-codes either. The difference is what gates an entry. The signed-in
 * sidebar filters by permission; nothing here is gated at all, because everything here is meant to
 * be read by someone who has no account and may never have one.
 *
 * `href` is typed `string`, not `Route`. These paths are rendered through `RouteLink`, which owns
 * the single cast in the app — see `components/ui/route-link.tsx` for why that cast is narrow.
 */

export interface SiteNavItem {
  key: string;
  href: string;
  /** i18n key under the `marketing.nav` namespace. */
  labelKey: string;
}

/** The header and footer read the same list, so the two can never drift apart. */
export const siteNavigation: SiteNavItem[] = [
  { key: 'product', href: '/product', labelKey: 'nav.product' },
  { key: 'solutions', href: '/solutions', labelKey: 'nav.solutions' },
  { key: 'pricing', href: '/pricing', labelKey: 'nav.pricing' },
  { key: 'contact', href: '/contact', labelKey: 'nav.contact' },
];

/**
 * Where the site stops and the product starts.
 *
 * The header's primary action points at `/dashboard` for a visitor with a session and `/login` for
 * everyone else. Both are resolved on the server from the session cookie, which is httpOnly and so
 * unreadable by client JS — a component that tried to decide this in the browser would have to ask
 * the API on every page view to learn something the server already knows.
 */
export const APP_ENTRY = { signedIn: '/dashboard', signedOut: '/login' } as const;

/**
 * Capability cards on the landing page and the product page.
 *
 * Every key here names a module that is actually built and reachable in this repository — the
 * landing page is the one surface where the temptation to describe the roadmap as if it shipped is
 * strongest, and CLAUDE.md rule 16 does not stop at the sign-in form. `icon` is a glyph name from
 * `components/ui/icon.tsx`; adding one that does not exist there renders nothing, so keep the two
 * in step.
 */
export interface SiteFeature {
  key: string;
  icon: string;
}

export const SITE_FEATURES: SiteFeature[] = [
  { key: 'courses', icon: 'BookOpen' },
  { key: 'learn', icon: 'GraduationCap' },
  { key: 'assess', icon: 'ClipboardCheck' },
  { key: 'live', icon: 'Video' },
  { key: 'people', icon: 'Users' },
  { key: 'finance', icon: 'IndianRupee' },
  { key: 'crm', icon: 'Target' },
  { key: 'placements', icon: 'Briefcase' },
  { key: 'reports', icon: 'BarChart3' },
  { key: 'certificates', icon: 'Award' },
  { key: 'ai', icon: 'Sparkles' },
  { key: 'branding', icon: 'Palette' },
];

/** The four buyers the product is built for. Ordered as they appear on `/solutions`. */
export const SITE_AUDIENCES = [
  { key: 'schools', icon: 'Building2' },
  { key: 'universities', icon: 'GraduationCap' },
  { key: 'coaching', icon: 'Presentation' },
  { key: 'corporate', icon: 'Briefcase' },
] as const;

/** Trust claims. Each one is a property of the system, not an aspiration — see `marketing.trust`. */
export const SITE_TRUST = [
  { key: 'tenancy', icon: 'Shield' },
  { key: 'rbac', icon: 'ShieldCheck' },
  { key: 'audit', icon: 'ScrollText' },
  { key: 'a11y', icon: 'Globe' },
] as const;

/**
 * Plans, without prices.
 *
 * Enterprise LMS pricing is quoted per institute — learner counts, modules, data residency and
 * migration all move it — and inventing a number to fill the card would be a fabrication a
 * prospect could reasonably rely on. So the tiers describe what is included and the figure comes
 * from a conversation.
 */
export const SITE_PLANS = [
  { key: 'institute', featured: false },
  { key: 'campus', featured: true },
  { key: 'enterprise', featured: false },
] as const;
