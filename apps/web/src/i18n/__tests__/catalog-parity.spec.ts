import { describe, expect, it } from 'vitest';
import { NOTIFIABLE_KINDS } from '@akechi/contracts';
import ar from '../../../messages/ar.json';
import en from '../../../messages/en.json';
import enUS from '../../../messages/en-US.json';
import hi from '../../../messages/hi.json';
import ja from '../../../messages/ja.json';

/**
 * What each catalog actually covers, asserted rather than assumed.
 *
 * English holds ~3,450 keys. `ar`, `hi` and `ja` hold ~250 each — the learner and teacher
 * surfaces — and everything else falls back to English through the deep merge in
 * `i18n/request.ts`. That fallback is deliberate and it is the right call: a missing key would
 * otherwise render as its own path, so a reader would meet `settings.notifications.digest.hint`
 * where a sentence belongs. An English sentence is a smaller failure and an honest one.
 *
 * What was missing is any check on the *size* of that gap. Coverage could fall from 7% to 2% —
 * or a whole namespace could be dropped in a merge — and nothing would fail, because the fallback
 * makes every catalog "work". A silent degradation with a graceful failure mode is exactly the
 * kind that survives to production.
 *
 * So this pins two things:
 *
 * 1. **No orphan keys.** Every key in a translation must exist in English. An orphan is a
 *    translation of something that has been renamed or deleted — dead weight that reads as
 *    coverage.
 * 2. **Coverage cannot silently fall.** Each locale declares a floor. Translating more is always
 *    fine and the floor should be raised to match; translating *less* has to be a deliberate edit
 *    to this file, in a diff someone reviews.
 *
 * The floors are low because the honest state is low. They are a ratchet, not a target — the
 * product is not localised until they are near 100, and pretending otherwise in a test would be
 * the same lie the fallback is careful not to tell.
 */

type Catalog = Record<string, unknown>;

/** Every leaf path in a nested catalog, as `a.b.c`. Only leaves count — a namespace is not a string. */
function leafKeys(node: unknown, prefix = ''): string[] {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return [prefix];
  return Object.entries(node as Catalog).flatMap(([key, value]) =>
    leafKeys(value, prefix ? `${prefix}.${key}` : key),
  );
}

const ENGLISH = new Set(leafKeys(en));

/**
 * `en-US` is a spelling overlay, not a locale.
 *
 * It holds ~70 keys — "Enrollment" over "Enrolment", and the rest of the -ise/-ize split — so it
 * is measured against a different bar than a translation. Listing it here with its own floor is
 * what stops it being read as a locale that is 98% untranslated.
 */
const LOCALES = [
  // Raised from 6% when the commercial website landed: its 190 keys are the product's front door,
  // read by people who have not signed in and may never have — the last surface that should fall
  // back to English. All three were translated with it, so the floor moves with them.
  { name: 'ar', catalog: ar as Catalog, minCoverage: 0.12 },
  { name: 'hi', catalog: hi as Catalog, minCoverage: 0.12 },
  { name: 'ja', catalog: ja as Catalog, minCoverage: 0.12 },
  { name: 'en-US', catalog: enUS as Catalog, minCoverage: 0.01 },
];

describe('message catalogs', () => {
  it('English is the superset every other catalog is measured against', () => {
    expect(ENGLISH.size).toBeGreaterThan(3000);
  });

  /**
   * Every notifiable kind needs a label on the preferences screen.
   *
   * Measuring locales against English cannot catch English itself being short, and it was: of the
   * ten `NOTIFIABLE_KINDS`, five had no `settings.notifications.kinds.*` entry — the two CRM kinds
   * and all three HR leave kinds, added by E24 and E25. next-intl throws `MISSING_MESSAGE` for
   * each, so half the rows on /settings rendered their own key path where a sentence belongs.
   *
   * There is already a guard on the *other* label set: `notify()` refuses a kind with no
   * `notificationTemplates` entry, which is why the inbox and the emails were fine. This is the
   * same rule for the third place a kind has to be named, and the one nothing was checking.
   */
  it('every notifiable kind has a preferences label in English', () => {
    const labelled = new Set(
      leafKeys(en)
        .filter((k) => k.startsWith('settings.notifications.kinds.'))
        .map((k) => k.replace('settings.notifications.kinds.', '')),
    );
    // next-intl nests on dots, so a kind is stored dash-separated.
    const missing = NOTIFIABLE_KINDS.filter((kind) => !labelled.has(kind.replaceAll('.', '-')));

    expect(
      missing,
      `These kinds appear on /settings with no label, so next-intl renders the key path:\n${missing.join('\n')}`,
    ).toEqual([]);
  });

  for (const { name, catalog, minCoverage } of LOCALES) {
    describe(name, () => {
      it('translates nothing English does not define', () => {
        const orphans = leafKeys(catalog).filter((key) => !ENGLISH.has(key));
        expect(
          orphans,
          `${name}.json translates keys that no longer exist in en.json. They render for nobody ` +
            `and inflate the coverage figure:\n${orphans.slice(0, 20).join('\n')}`,
        ).toEqual([]);
      });

      it('has not lost coverage', () => {
        const translated = leafKeys(catalog).filter((key) => ENGLISH.has(key)).length;
        const coverage = translated / ENGLISH.size;
        expect(
          coverage,
          `${name}.json covers ${(coverage * 100).toFixed(1)}% of en.json (${translated}/${ENGLISH.size}), ` +
            `below its declared floor of ${(minCoverage * 100).toFixed(0)}%. Either restore the keys, ` +
            `or lower the floor in this file deliberately and say why in the commit.`,
        ).toBeGreaterThanOrEqual(minCoverage);
      });
    });
  }
});
