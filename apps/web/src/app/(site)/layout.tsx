import { NextIntlClientProvider } from 'next-intl';
import type { AbstractIntlMessages } from 'next-intl';
import { getMessages, getTranslations } from 'next-intl/server';
import { readSession } from '../../lib/server/session';
import { APP_ENTRY } from '../../config/site-navigation';
import { SiteHeader } from './site-header';
import { SiteFooter } from './site-footer';

/**
 * The commercial website (`/`, `/product`, `/solutions`, `/pricing`, `/contact`).
 *
 * This is the front door: one deployment serves both the site that sells the product and the
 * product itself, so there is no second repository, no second build and no second domain to keep
 * in step. The signed-in app lives under `(app)` behind the session edge; everything in this group
 * is reachable by a stranger, and the middleware matcher says so explicitly.
 *
 * **It never calls the API.** Every word on these pages comes from the message catalog, which is
 * part of the build. That is what makes the site survive a backend outage — the one time a
 * prospect is most likely to be reading the status page next to it — and what lets Vercel serve it
 * without the API being reachable from its network at all.
 *
 * Rendering is dynamic for exactly one reason: the header's primary action differs for a visitor
 * who already has a session. That decision needs the httpOnly cookie, which is unreadable from
 * client JS by design (CLAUDE.md rule 4), so it is made here rather than in the browser. No API
 * call is involved — `readSession` parses a cookie — so the cost is a render, not a round trip.
 */
export const dynamic = 'force-dynamic';

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const [session, messages, t] = await Promise.all([
    readSession(),
    getMessages(),
    getTranslations('marketing'),
  ]);

  /*
   * Only the namespaces the client components on this surface actually read.
   *
   * `getMessages()` returns the whole catalog — ~150 KB of English, almost all of it the signed-in
   * product's — and handing that to `NextIntlClientProvider` serialises every byte of it into the
   * HTML of a page whose job is to load fast for someone who has never been here before.
   */
  const { marketing, theme } = messages as { marketing: AbstractIntlMessages; theme: AbstractIntlMessages };
  const siteMessages: AbstractIntlMessages = { marketing, theme };

  const entryHref = session ? APP_ENTRY.signedIn : APP_ENTRY.signedOut;
  const entryLabel = session ? t('nav.dashboard') : t('nav.signIn');

  return (
    <NextIntlClientProvider messages={siteMessages}>
      <div className="flex min-h-dvh flex-col bg-surface-bg text-fg">
        <SiteHeader entryHref={entryHref} entryLabel={entryLabel} />
        <main id="main" className="flex-1">
          {children}
        </main>
        <SiteFooter />
      </div>
    </NextIntlClientProvider>
  );
}
