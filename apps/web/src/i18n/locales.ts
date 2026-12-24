import {
  BASE_CATALOG,
  COUNTRY_DEFINITIONS,
  DEFAULT_LOCALE,
  LOCALE_DEFINITIONS,
  LOCALE_TAGS,
  countryForLocale,
  directionOf,
  localeDefinition,
  resolveLocaleTag,
  type CountryDefinition,
  type LocaleDefinition,
  type LocaleTag,
  type TextDirection,
} from '@akechi/contracts';

/**
 * The web app's view of the shared locale list.
 *
 * The list itself lives in `@akechi/contracts` because the API needs it too — notification text
 * and email are rendered in `User.locale` at write time, so a list that existed only here would
 * let the interface and the inbox disagree about what a stored tag means. That is not
 * hypothetical: it is the bug that shipped, when the interface was hard-coded to `en-IN` while
 * email already honoured the stored value.
 *
 * ### Why the stored value is still treated as a request
 *
 * `User.locale` is a string column. Resolving it through a closed list rather than interpolating
 * it means an unknown tag falls back instead of throwing, and no user-controlled value ever
 * reaches a module specifier. Both matter: `getRequestConfig` runs for *every* render, so a throw
 * there takes out every page — including the settings page the user would need to fix it from.
 */
export {
  BASE_CATALOG,
  COUNTRY_DEFINITIONS,
  DEFAULT_LOCALE,
  LOCALE_DEFINITIONS,
  LOCALE_TAGS,
  countryForLocale,
  directionOf,
  localeDefinition,
  resolveLocaleTag as resolveLocale,
};

export type { CountryDefinition, LocaleDefinition, TextDirection };
export type Locale = LocaleTag;

/** Catalog names, deduplicated — several locales share one file (all Arabic regions read `ar`). */
export const CATALOGS = [...new Set(LOCALE_DEFINITIONS.map((l) => l.catalog))];

/**
 * Which catalog a locale renders from.
 *
 * Not the same as the tag: `ar-AE`, `ar-SA` and `ar-EG` are three locales — `Intl` needs the
 * region to format dates and numbers the way each country writes them — reading one Arabic
 * catalog, because the words are the same.
 */
export function catalogFor(tag: string): string {
  return localeDefinition(tag)?.catalog ?? BASE_CATALOG;
}
