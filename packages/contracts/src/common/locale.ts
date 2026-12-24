import { z } from 'zod';

/**
 * The languages this product speaks, and the countries you reach them through.
 *
 * This lives in `contracts` rather than in the web app because **both sides need it**. The API
 * renders notification text and email in `User.locale` at write time; the web app renders the
 * interface in the same value. A list that existed only in the frontend would let the two disagree
 * about what a stored locale means — which is the bug that already happened once, when the
 * interface was hard-coded to `en-IN` while email honoured the stored value.
 *
 * ### Country first, then language
 *
 * A learner knows which country they are in; they do not necessarily know that `ar-AE` and `ar-EG`
 * share a catalog, or that "English (India)" exists as a distinct thing from "English (UK)".
 * Picking the country first turns one long ambiguous list into two short obvious ones, and the
 * country is the part that also decides how dates, numbers and currency are formatted.
 *
 * ### Catalogs vs locales
 *
 * Several locales share one message catalog: Arabic is written once and served to the UAE, Saudi
 * Arabia and Egypt. The locale tag still differs, because `Intl` needs the region to format
 * ٢٠٢٦/٠٧/٢٩ correctly for each. So a locale points at a `catalog`, and more than one may point at
 * the same file.
 */

export type TextDirection = 'ltr' | 'rtl';

export interface LocaleDefinition {
  /** BCP 47 tag. What is stored on `User.locale` and passed to `Intl`. */
  tag: string;
  /** The message catalog this locale renders from. Several locales may share one. */
  catalog: string;
  /** Name in the language itself — what belongs in a language picker. */
  nativeName: string;
  /** Name in English, for admin surfaces and audit logs. */
  englishName: string;
  dir: TextDirection;
}

export const LOCALE_DEFINITIONS = [
  { tag: 'en-IN', catalog: 'en', nativeName: 'English (India)', englishName: 'English (India)', dir: 'ltr' },
  { tag: 'en-GB', catalog: 'en', nativeName: 'English (UK)', englishName: 'English (UK)', dir: 'ltr' },
  { tag: 'en-US', catalog: 'en-US', nativeName: 'English (US)', englishName: 'English (US)', dir: 'ltr' },
  { tag: 'hi-IN', catalog: 'hi', nativeName: 'हिन्दी', englishName: 'Hindi', dir: 'ltr' },
  { tag: 'ar-AE', catalog: 'ar', nativeName: 'العربية (الإمارات)', englishName: 'Arabic (UAE)', dir: 'rtl' },
  { tag: 'ar-SA', catalog: 'ar', nativeName: 'العربية (السعودية)', englishName: 'Arabic (Saudi Arabia)', dir: 'rtl' },
  { tag: 'ar-EG', catalog: 'ar', nativeName: 'العربية (مصر)', englishName: 'Arabic (Egypt)', dir: 'rtl' },
  { tag: 'ja-JP', catalog: 'ja', nativeName: '日本語', englishName: 'Japanese', dir: 'ltr' },
] as const satisfies readonly LocaleDefinition[];

export type LocaleTag = (typeof LOCALE_DEFINITIONS)[number]['tag'];
export type CatalogName = (typeof LOCALE_DEFINITIONS)[number]['catalog'];

export const LOCALE_TAGS = LOCALE_DEFINITIONS.map((l) => l.tag) as readonly LocaleTag[];

/**
 * The fallback, and the catalog every other one is completed from.
 *
 * `en` is the base catalog: it is the only one guaranteed to hold every key. A locale whose
 * translation is still in progress renders English for what it is missing rather than a raw key
 * path — an untranslated sentence is a smaller failure than `settings.language.title` on screen.
 */
export const DEFAULT_LOCALE: LocaleTag = 'en-IN';
export const BASE_CATALOG = 'en';

export interface CountryDefinition {
  /** ISO 3166-1 alpha-2. */
  code: string;
  name: string;
  /** Offered languages, most likely first — the first is preselected. */
  locales: readonly LocaleTag[];
}

/**
 * Countries, and what each can be read in.
 *
 * English is offered everywhere as a second choice, because a product sold to international
 * schools is read by staff who do not share the country's first language. The regional English
 * varies with the country — an administrator in Dubai gets British spelling, one in Tokyo American
 * — because that is what the surrounding paperwork uses.
 */
export const COUNTRY_DEFINITIONS = [
  { code: 'IN', name: 'India', locales: ['en-IN', 'hi-IN'] },
  { code: 'GB', name: 'United Kingdom', locales: ['en-GB'] },
  { code: 'US', name: 'United States', locales: ['en-US'] },
  { code: 'AE', name: 'United Arab Emirates', locales: ['ar-AE', 'en-GB'] },
  { code: 'SA', name: 'Saudi Arabia', locales: ['ar-SA', 'en-GB'] },
  { code: 'EG', name: 'Egypt', locales: ['ar-EG', 'en-GB'] },
  { code: 'JP', name: 'Japan', locales: ['ja-JP', 'en-US'] },
] as const satisfies readonly CountryDefinition[];

export type CountryCode = (typeof COUNTRY_DEFINITIONS)[number]['code'];

/** A stored locale tag. Rejects anything this build has no catalog for. */
export const localeTagSchema = z.enum(
  LOCALE_TAGS as unknown as [LocaleTag, ...LocaleTag[]],
  { message: 'Choose one of the supported languages.' },
);

export const updateLocaleSchema = z.object({ locale: localeTagSchema });
export type UpdateLocaleDto = z.infer<typeof updateLocaleSchema>;

export function localeDefinition(tag: string): LocaleDefinition | undefined {
  return LOCALE_DEFINITIONS.find((l) => l.tag.toLowerCase() === tag.toLowerCase());
}

/** The country a locale is offered under. Used to preselect the country from a stored locale. */
export function countryForLocale(tag: string): CountryDefinition | undefined {
  return COUNTRY_DEFINITIONS.find((c) => (c.locales as readonly string[]).includes(tag));
}

/**
 * Resolve a stored or requested tag to one this build can render.
 *
 * Order: exact tag, then any locale sharing the language subtag, then the default. So `ar` reaches
 * `ar-AE`, `en` reaches `en-IN`, and an unknown tag falls back rather than throwing — the stored
 * value is a *request*, and a user whose locale cannot be honoured still needs the settings page
 * they would change it from.
 *
 * Case-insensitive, because BCP 47 is: `AR-ae` is the same tag as `ar-AE`.
 */
export function resolveLocaleTag(requested: string | null | undefined): LocaleTag {
  const tag = requested?.trim();
  if (!tag) return DEFAULT_LOCALE;

  const exact = LOCALE_DEFINITIONS.find((l) => l.tag.toLowerCase() === tag.toLowerCase());
  if (exact) return exact.tag;

  const language = tag.split('-')[0]?.toLowerCase();
  if (!language) return DEFAULT_LOCALE;

  const byLanguage = LOCALE_DEFINITIONS.find((l) => l.tag.split('-')[0]?.toLowerCase() === language);
  return byLanguage?.tag ?? DEFAULT_LOCALE;
}

/** Which way the interface runs for a locale. Drives `<html dir>`. */
export function directionOf(tag: string): TextDirection {
  return localeDefinition(tag)?.dir ?? 'ltr';
}
