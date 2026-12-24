import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import en from '../../../messages/en.json';
import {
  APP_ENTRY,
  SITE_AUDIENCES,
  SITE_FEATURES,
  SITE_PLANS,
  SITE_TRUST,
  siteNavigation,
} from '../site-navigation';

/**
 * The commercial site is the one surface where a missing piece is met by a stranger.
 *
 * Inside the product a broken translation key is embarrassing; on the front door it is the first
 * sentence a prospective buyer reads, and next-intl renders the key path when a message is absent
 * — `marketing.features.items.crm.title` where a product name belongs. Nothing else catches that:
 * `catalog-parity.spec.ts` checks the *translations* against English and cannot see a key English
 * itself never defined, TypeScript cannot type a dotted string built at runtime, and the pages
 * render fine in a build because the failure is a string.
 *
 * So this walks the other way round: from every key the site's registries reference to the English
 * catalog, and from every route in the header to a file that actually serves it.
 */

const webSrc = resolve(__dirname, '..', '..');
const appDir = join(webSrc, 'app', '(site)');

function message(path: string): unknown {
  // Every lookup on this page is relative to the `marketing` namespace — the same root the
  // pages themselves read through `getTranslations('marketing')` / `useTranslations('marketing')`.
  return path.split('.').reduce<unknown>((node, key) => {
    if (node === null || typeof node !== 'object') return undefined;
    return (node as Record<string, unknown>)[key];
  }, (en as { marketing: unknown }).marketing);
}

function expectSentence(path: string): void {
  const value = message(path);
  expect(typeof value, `marketing.${path} is missing from en.json — next-intl renders the key path`).toBe(
    'string',
  );
  expect(String(value).trim().length, `marketing.${path} is empty`).toBeGreaterThan(0);
}

describe('commercial site registry', () => {
  it('every header and footer link has a label in English', () => {
    for (const item of siteNavigation) expectSentence(item.labelKey);
    expectSentence('nav.signIn');
    expectSentence('nav.dashboard');
    expectSentence('nav.label');
  });

  /**
   * A route in the registry with no page is a 404 in the site's own navigation. The check is on the
   * file system rather than on Next's route table because the table only exists after a build, and
   * this has to fail in the unit run.
   */
  it('every header link resolves to a page in the (site) group', () => {
    const missing = siteNavigation
      .map((item) => ({ item, file: join(appDir, item.href.replace(/^\//, ''), 'page.tsx') }))
      .filter(({ file }) => !existsSync(file))
      .map(({ item }) => item.href);

    expect(missing, `These site routes are linked but have no page.tsx:\n${missing.join('\n')}`).toEqual(
      [],
    );
  });

  it('the app entry points are the real routes', () => {
    expect(existsSync(join(webSrc, 'app', '(app)', 'dashboard', 'page.tsx'))).toBe(true);
    expect(existsSync(join(webSrc, 'app', '(auth)', 'login', 'page.tsx'))).toBe(true);
    expect(APP_ENTRY.signedIn).toBe('/dashboard');
    expect(APP_ENTRY.signedOut).toBe('/login');
  });

  it('every capability, audience and trust card has a title and a body', () => {
    for (const feature of SITE_FEATURES) {
      expectSentence(`features.items.${feature.key}.title`);
      expectSentence(`features.items.${feature.key}.body`);
    }
    for (const audience of SITE_AUDIENCES) {
      expectSentence(`audiences.items.${audience.key}.title`);
      expectSentence(`audiences.items.${audience.key}.body`);
      expectSentence(`solutions.items.${audience.key}.body`);
      for (const point of ['a', 'b', 'c', 'd']) {
        expectSentence(`solutions.items.${audience.key}.points.${point}`);
      }
    }
    for (const item of SITE_TRUST) {
      expectSentence(`trust.items.${item.key}.title`);
      expectSentence(`trust.items.${item.key}.body`);
    }
  });

  it('every plan has a name, an audience and four points', () => {
    for (const plan of SITE_PLANS) {
      expectSentence(`pricing.plans.${plan.key}.name`);
      expectSentence(`pricing.plans.${plan.key}.for`);
      for (const point of ['a', 'b', 'c', 'd']) {
        expectSentence(`pricing.plans.${plan.key}.points.${point}`);
      }
    }
    // Exactly one plan is highlighted. Two recommendations is no recommendation, and the
    // highlighted card is also the only one whose CTA is the primary button.
    expect(SITE_PLANS.filter((plan) => plan.featured)).toHaveLength(1);
  });

  /**
   * `Icon` returns `null` for a name it does not know, so a typo here is an invisible hole in the
   * card rather than an error. The glyph set is read as source because it is a JSX map, not data.
   */
  it('every icon name exists in the icon set', () => {
    const iconSource = readFileSync(join(webSrc, 'components', 'ui', 'icon.tsx'), 'utf8');
    const known = new Set([...iconSource.matchAll(/^ {2}([A-Z][A-Za-z0-9]*):/gm)].map((m) => m[1]));

    const used = [
      ...SITE_FEATURES.map((f) => f.icon),
      ...SITE_AUDIENCES.map((a) => a.icon),
      ...SITE_TRUST.map((t) => t.icon),
    ];
    const unknown = [...new Set(used)].filter((name) => !known.has(name));

    expect(
      unknown,
      `These glyphs are referenced by the site and render nothing:\n${unknown.join('\n')}`,
    ).toEqual([]);
  });
});

/**
 * The matcher, read from the source rather than imported.
 *
 * Importing `middleware.ts` would pull in `next/server` and the API client for a test about a
 * string. The string is the whole contract here: it is what decides whether the bare domain is the
 * product's front door or a redirect to a password prompt, and it is a regex nobody can read at a
 * glance. Getting it wrong in either direction is severe — too greedy and the site is unreachable,
 * too loose and a signed-in route serves without a session.
 */
describe('middleware matcher', () => {
  const source = readFileSync(join(webSrc, 'middleware.ts'), 'utf8');
  const literal = /matcher:\s*\[\s*'([^']+)'/.exec(source);
  const matcher = new RegExp(`^${literal?.[1] ?? '(?!)'}$`);

  it.each(['/', '/product', '/solutions', '/pricing', '/contact', '/robots.txt', '/sitemap.xml'])(
    'lets %s through without a session',
    (path) => {
      expect(matcher.test(path)).toBe(false);
    },
  );

  it.each(['/login', '/status', '/offline', '/verify/ABC123', '/s/sunrise'])(
    'leaves %s outside the session edge, as before',
    (path) => {
      expect(matcher.test(path)).toBe(false);
    },
  );

  it.each(['/dashboard', '/learn', '/admin/users', '/settings', '/courses/abc', '/finance/pricing'])(
    'still guards %s',
    (path) => {
      expect(matcher.test(path)).toBe(true);
    },
  );
});
