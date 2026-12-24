import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  COUNTRY_DEFINITIONS,
  DEFAULT_LOCALE,
  LOCALE_DEFINITIONS,
  LOCALE_TAGS,
  countryForLocale,
  directionOf,
  localeTagSchema,
  resolveLocaleTag,
} from '@akechi/contracts';
import { BASE_CATALOG, CATALOGS, catalogFor } from '../locales';

/**
 * The locale list, and the catalogs behind it.
 *
 * `User.locale` is a plain string column the API already reads — notification text and email are
 * rendered in it at write time. A tag that resolves differently on the two sides means a user gets
 * their interface in one language and their inbox in another, which is exactly the bug that
 * shipped before this list was shared between them.
 */

const MESSAGES = join(__dirname, '..', '..', '..', 'messages');

function catalog(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(MESSAGES, `${name}.json`), 'utf8')) as Record<string, unknown>;
}

/** Every leaf path in a catalog, e.g. `settings.language.title`. */
function paths(node: unknown, prefix = ''): string[] {
  if (typeof node !== 'object' || node === null) return [prefix];
  return Object.entries(node).flatMap(([key, value]) => paths(value, prefix ? `${prefix}.${key}` : key));
}

function flatten(node: unknown, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  if (typeof node === 'string') out[prefix] = node;
  else if (node && typeof node === 'object')
    for (const [k, v] of Object.entries(node)) flatten(v, prefix ? `${prefix}.${k}` : k, out);
  return out;
}

describe('resolveLocaleTag', () => {
  it('accepts every tag the product ships', () => {
    for (const tag of LOCALE_TAGS) expect(resolveLocaleTag(tag)).toBe(tag);
  });

  it('falls back to a regional variant when only the language is known', () => {
    // A stored `ar` must land on a real catalog rather than on the default, or an Arabic reader
    // silently gets English and no error is raised anywhere.
    expect(resolveLocaleTag('ar')).toMatch(/^ar-/);
    expect(resolveLocaleTag('ja')).toBe('ja-JP');
    expect(resolveLocaleTag('hi')).toBe('hi-IN');
    expect(resolveLocaleTag('en')).toMatch(/^en-/);
  });

  it('is case-insensitive, because BCP 47 is', () => {
    expect(resolveLocaleTag('AR-ae')).toBe('ar-AE');
    expect(resolveLocaleTag('JA-jp')).toBe('ja-JP');
  });

  it('falls back rather than throwing on anything else', () => {
    // This runs inside `getRequestConfig`, for every render. A throw here takes out every page,
    // including the settings page the user would need to correct it from.
    for (const junk of ['', '   ', 'xx', 'klingon', '../../etc/passwd', null, undefined]) {
      expect(resolveLocaleTag(junk)).toBe(DEFAULT_LOCALE);
    }
  });

  it('rejects an unsupported tag at the API boundary', () => {
    // Resolution is lenient because it renders a page; storage is strict because it is a write.
    expect(localeTagSchema.safeParse('en-IN').success).toBe(true);
    expect(localeTagSchema.safeParse('fr-FR').success).toBe(false);
  });
});

describe('catalogs', () => {
  it('has a file for every catalog a locale points at', () => {
    for (const name of CATALOGS) expect(() => catalog(name)).not.toThrow();
  });

  it('shares one Arabic catalog across its regions', () => {
    // Three locales, one set of words. The tags differ so `Intl` formats dates and numbers the way
    // each country writes them; duplicating the translation would be three places to fix a typo.
    expect(catalogFor('ar-AE')).toBe('ar');
    expect(catalogFor('ar-SA')).toBe('ar');
    expect(catalogFor('ar-EG')).toBe('ar');
  });

  it('keeps the base catalog complete', () => {
    // `en` is what every other catalog is completed from, so it is the one that may not have gaps.
    const base = paths(catalog(BASE_CATALOG));
    expect(base.length).toBeGreaterThan(3000);
    expect(base).toContain('settings.language.title');
    expect(base).toContain('common.save');
  });

  it('defines no key the base catalog does not have', () => {
    /*
      A translation is an *overlay*. A key present only in `ar` is either a typo or a string with
      no English original — and because the merge is base-then-overlay, it would render for Arabic
      readers while staying invisible to everyone else, including whoever has to review it.
    */
    const base = new Set(paths(catalog(BASE_CATALOG)));
    for (const name of CATALOGS) {
      if (name === BASE_CATALOG) continue;
      const orphans = paths(catalog(name)).filter((path) => !base.has(path));
      expect(orphans, `${name}.json has keys the base catalog does not`).toEqual([]);
    }
  });

  it('translates the surfaces a learner cannot avoid', () => {
    // The catalogs are partial on purpose, but "partial" has to mean something. These namespaces
    // appear on every page for every signed-in person; English leaking there would make the
    // language setting look broken rather than unfinished.
    const required = ['common', 'nav', 'auth', 'shell', 'settings.language'];
    for (const name of CATALOGS) {
      if (name === BASE_CATALOG || name === 'en-US') continue;
      const present = paths(catalog(name));
      for (const namespace of required) {
        expect(
          present.some((path) => path.startsWith(`${namespace}.`)),
          `${name}.json is missing ${namespace}`,
        ).toBe(true);
      }
    }
  });

  it('keeps ICU placeholders identical to the base', () => {
    /*
      A translation that drops `{name}` renders "Welcome back," with nothing after it; one that
      invents `{naam}` throws at render time, inside a server component, for that locale only.
      Neither shows up in a typecheck or a build — this is the only place it can be caught.
    */
    /*
      Placeholders only — not the text inside a plural branch.

      The first version of this matched `{` followed by a word, which read `{You are not enrolled
      in any course yet}` as a placeholder named `You` and then reported every translation for
      "losing" it. Branch bodies are stripped first, and what remains must be an identifier
      immediately followed by `,` or `}` — which is what an ICU argument is and a sentence is not.
    */
    const tokens = (value: string) => {
      const withoutBranches = value.replace(/(=\d+|zero|one|two|few|many|other)\s*\{[^{}]*\}/g, '');
      return [...withoutBranches.matchAll(/\{\s*(\w+)\s*[,}]/g)]
        .map((m) => m[1])
        .filter((t): t is string => Boolean(t) && t !== 'plural');
    };

    const baseFlat = flatten(catalog(BASE_CATALOG));
    const mismatches: string[] = [];

    for (const name of CATALOGS) {
      if (name === BASE_CATALOG) continue;
      for (const [path, value] of Object.entries(flatten(catalog(name)))) {
        const original = baseFlat[path];
        if (original === undefined) continue;
        const actual = new Set(tokens(value));
        for (const token of new Set(tokens(original))) {
          if (!actual.has(token)) mismatches.push(`${name}: ${path} lost {${token}}`);
        }
      }
    }

    expect(mismatches).toEqual([]);
  });

  it('gives every plural an `other` branch', () => {
    // ICU requires it, and it is the *only* branch Japanese ever uses — a `ja` plural written with
    // just `one`/`other` copied from English still works, but one written without `other` throws.
    const broken: string[] = [];
    for (const name of CATALOGS) {
      for (const [path, value] of Object.entries(flatten(catalog(name)))) {
        if (/,\s*plural\s*,/.test(value) && !/\bother\s*\{/.test(value)) {
          broken.push(`${name}: ${path}`);
        }
      }
    }
    expect(broken).toEqual([]);
  });
});

describe('countries', () => {
  it('offers only locales the product ships', () => {
    const known = new Set<string>(LOCALE_TAGS);
    for (const country of COUNTRY_DEFINITIONS) {
      for (const tag of country.locales) {
        expect(known.has(tag), `${country.code} offers unknown locale ${tag}`).toBe(true);
      }
    }
  });

  it('gives every country at least one language', () => {
    // An empty list renders a country whose language picker has nothing in it.
    for (const country of COUNTRY_DEFINITIONS) expect(country.locales.length).toBeGreaterThan(0);
  });

  it('can find the country a stored locale was chosen under', () => {
    // The settings panel preselects the country from the saved locale; a tag no country offers
    // would show a country that does not match the language beside it.
    for (const tag of LOCALE_TAGS) {
      expect(countryForLocale(tag), `no country offers ${tag}`).toBeDefined();
    }
  });
});

describe('direction', () => {
  it('runs Arabic right-to-left and everything else left-to-right', () => {
    expect(directionOf('ar-AE')).toBe('rtl');
    expect(directionOf('ar-EG')).toBe('rtl');
    expect(directionOf('en-GB')).toBe('ltr');
    expect(directionOf('ja-JP')).toBe('ltr');
    expect(directionOf('hi-IN')).toBe('ltr');
  });

  it('defaults to ltr for an unknown tag rather than guessing', () => {
    expect(directionOf('fr-FR')).toBe('ltr');
  });

  it('agrees with the definition list', () => {
    for (const def of LOCALE_DEFINITIONS) expect(directionOf(def.tag)).toBe(def.dir);
  });
});
