import { getRequestConfig } from 'next-intl/server';
import { getServerSession } from '../lib/server/get-session';
import { BASE_CATALOG, DEFAULT_LOCALE, catalogFor, resolveLocale, type Locale } from './locales';

type Messages = Record<string, unknown>;

/**
 * next-intl server configuration.
 *
 * The locale comes from the signed-in user's profile, resolved through the shared list in
 * `@akechi/contracts`. Adding a language is a JSON file, a tag in that list, and a branch in
 * `load` below — no other code changes.
 */
export default getRequestConfig(async () => {
  const locale = await currentLocale();
  const messages = await messagesFor(locale);

  return { locale, messages };
});

/**
 * The catalog for a locale, completed from English.
 *
 * `ar`, `ja` and `hi` are translated for the surfaces a learner and a teacher actually live in;
 * the rest of the 3,000-key catalog is still English. Without a merge, next-intl renders a missing
 * key as its own path — a screen reading `settings.notifications.digest.hint` at a parent. Merging
 * over the base means an untranslated string appears in English, which is a smaller failure and an
 * honest one: the reader can act on the sentence either way.
 *
 * A deep merge rather than `{...base, ...overlay}`, because the catalogs are nested and a spread
 * would let a partially-translated namespace *delete* every English sibling it did not mention.
 */
async function messagesFor(locale: Locale): Promise<Messages> {
  const catalog = catalogFor(locale);
  const base = await load(BASE_CATALOG);
  if (catalog === BASE_CATALOG) return base;

  return deepMerge(base, await load(catalog));
}

/** `overlay` wins wherever it has a value; `base` fills every gap, at any depth. */
function deepMerge(base: Messages, overlay: Messages): Messages {
  const out: Messages = { ...base };
  for (const [key, value] of Object.entries(overlay)) {
    const existing = out[key];
    out[key] = isRecord(existing) && isRecord(value) ? deepMerge(existing, value) : value;
  }
  return out;
}

function isRecord(value: unknown): value is Messages {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/*
  Statically imported, one branch per catalog, rather than `import(`../../messages/${name}.json`)`.

  A template literal here would put a value derived from user input into a module specifier. The
  bundler narrows the generated context to this directory, so it is not the traversal it looks
  like — but that safety is a property of the bundler rather than of the code, and it evaporates
  the day these messages come from a fetch or the database instead.
*/
async function load(catalog: string): Promise<Messages> {
  switch (catalog) {
    case 'en-US':
      return (await import('../../messages/en-US.json')).default;
    case 'ar':
      return (await import('../../messages/ar.json')).default;
    case 'ja':
      return (await import('../../messages/ja.json')).default;
    case 'hi':
      return (await import('../../messages/hi.json')).default;
    case 'en':
    default:
      return (await import('../../messages/en.json')).default;
  }
}

/**
 * The signed-in user's locale, or the default.
 *
 * `getRequestConfig` runs for *every* render, including ones with no request context. A failure to
 * determine the locale falls back rather than failing the render: a page in the wrong language is
 * a smaller problem than a page that will not load.
 *
 * The call is free on public pages (no session cookie means no API round trip) and a cache hit on
 * signed-in ones, because `getServerSession` is wrapped in React `cache()` and the app layout has
 * already called it for this request.
 *
 * ### The cost, stated
 *
 * Reading cookies opts a route into dynamic rendering, and because this runs for every render it
 * applies to every route. Three pages were prerendered before this and are now server-rendered on
 * demand: `/_not-found`, `/forgot-password` and `/offline`. All three are ~300 B with no data
 * fetching, and on all three `getServerSession` returns `null` without an API call.
 *
 * `/offline` is the one worth checking rather than assuming: it is the PWA fallback, and a
 * fallback that cannot be served offline would be useless. It is unaffected — `public/sw.js`
 * fetches and caches it at **install** time, while the browser is online.
 */
async function currentLocale(): Promise<Locale> {
  try {
    const session = await getServerSession();
    return resolveLocale(session?.user.locale);
  } catch {
    return DEFAULT_LOCALE;
  }
}
