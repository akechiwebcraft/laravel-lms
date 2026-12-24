import type { Metadata, Viewport } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getMessages } from 'next-intl/server';
import { directionOf } from '../i18n/locales';
import { NO_FLASH_SCRIPT } from '../lib/theme';
import { ThemeProvider } from '../components/theme/theme-provider';
import { ServiceWorker } from '../components/service-worker';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'Akechi Lms',
    template: '%s · Akechi Lms',
  },
  description: 'One platform for the whole institute — courses, live classes, assessments, fees and reports.',
  // E28: installable. The worker caches the offline page and nothing else — see public/sw.js for
  // why caching an API response or a rendered page would be a data-leak rather than a speed-up.
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon.svg', apple: '/icon.svg' },
  appleWebApp: { capable: true, title: 'Akechi', statusBarStyle: 'default' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fcfcfd' },
    { media: '(prefers-color-scheme: dark)', color: '#17171c' },
  ],
};

/**
 * `lang` and `dir` come from the reader's locale, not from a constant.
 *
 * `lang` is what a screen reader uses to choose a voice and pronunciation — a Hindi page announced
 * with an English voice is close to unusable — and what the browser uses to pick hyphenation and
 * quotation marks. `dir="rtl"` is what actually mirrors the interface for Arabic: it flips the
 * layout, text alignment, scrollbars and the direction the caret moves, none of which can be
 * achieved by translating strings alone.
 *
 * This is the root layout, so it also covers the public tenant site and the auth pages, which are
 * rendered before anyone has signed in — `getLocale()` falls back to the default there.
 */
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [locale, messages] = await Promise.all([getLocale(), getMessages()]);

  return (
    <html lang={locale} dir={directionOf(locale)} suppressHydrationWarning>
      <head>
        {/* Set the theme attribute before first paint so an explicit light/dark
            choice never flashes the wrong colours. Mirrors lib/theme.ts. */}
        <script dangerouslySetInnerHTML={{ __html: NO_FLASH_SCRIPT }} />
      </head>
      <body className="min-h-dvh antialiased">
        {/* Keyboard users must be able to skip the shell. */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface focus:px-4 focus:py-2"
        >
          Skip to content
        </a>
        {/*
          Theme context spans the WHOLE app, not just the signed-in shell. Scoping it to
          AppShell meant /login, /reset-password, /invite and the public tenant site had no
          provider — and so no toggle — leaving anyone on a dark-mode OS with no way to reach
          light mode until after they had signed in.
        */}
        {/*
          Only the `common` namespace, on purpose. Each route group's own layout mounts the full
          provider for its pages; this one exists for the error boundaries that sit *above* those
          layouts. When a group layout itself throws (e.g. the session lookup times out), the error
          bubbles to `app/error.tsx`, which is outside the group's provider — and its
          `useTranslations('common')` then crashed with "context from NextIntlClientProvider was
          not found", hiding the real failure behind a second one. `common` is all those
          boundaries read, so the whole catalogue is not shipped twice on every page.
        */}
        <NextIntlClientProvider locale={locale} messages={{ common: messages.common }}>
          <ThemeProvider>{children}</ThemeProvider>
        </NextIntlClientProvider>
        <ServiceWorker />
      </body>
    </html>
  );
}
