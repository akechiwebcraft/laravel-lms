import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A live region is a delivery mechanism. It must not also answer to being a message.
 *
 * `role="alert"` and `role="status"` are defined as `aria-live` plus `aria-atomic="true"`. So an
 * element carrying a role *and* `aria-live` is one of two things: redundant, or — much more often —
 * an always-mounted shell that content is later poured into. The shell is the problem.
 *
 * ### The bug this was written for
 *
 * `ToastProvider` mounted two empty live regions on every page, one of them `role="alert"`. The
 * announcement behaviour was fine. What was not fine is that an **empty** `role="alert"` then sat
 * in the document for as long as the app was open, so anything that asked the page for "the alert"
 * got the shell instead of the real message.
 *
 * That is not a hypothetical about assistive technology. Eight e2e specs share a `pageAlert()`
 * helper built on `[role="alert"]`, and four of them across three files were failing on main
 * because of this — half on `expect(pageAlert(page)).toHaveCount(0)`, which an always-present shell
 * can never satisfy, and half on a strict-mode violation from resolving to two nodes. The failures
 * read as "MFA is broken" and "the plan panel is broken". Nothing was broken except the shell.
 *
 * The second half of the same mistake: `aria-atomic="true"` (which the role implies) re-reads the
 * whole region on every change, so a person who saves twice hears the first confirmation again
 * underneath the second.
 *
 * ### Why every existing gate missed it
 *
 * axe does not flag it — an empty live region is valid ARIA, and Storybook's scans run per story,
 * where the provider's shell is genuinely the only alert on the canvas so nothing looks ambiguous.
 * `tsc` and ESLint see two correct JSX attributes. The e2e suite *did* catch it, but as four
 * failures pointing at four unrelated features, which is the most expensive way to be told.
 *
 * ### The rule, and why it is narrower than the problem
 *
 * `role="alert"` goes on the element that holds the message, rendered only when there is a message.
 * A container that content is poured into uses `aria-live` alone. The static tell for the second
 * shape wearing the first one's clothes is carrying both, so that is what this checks.
 *
 * Only `alert`, not `status` — and that limit was learned the hard way. The first version of this
 * rule covered both, on the grounds that the redundancy is identical. It is, but the *consequence*
 * is not. `role="alert"` is what every test, browser extension and audit tool means by "the page's
 * error", so an empty one actively misdirects. Nothing asks a page for its `status` that way, and
 * for a toast the role is the only accessible handle a success message has — three specs find their
 * confirmation through exactly that. Applying the rule symmetrically broke all three.
 *
 * So `role="status"` alongside `aria-live` stays allowed, and seven places rely on it: the
 * `ToastProvider`'s polite region, `page-skeleton`, the two `loading.tsx` files, `bulk-enroll`,
 * `paper-client`, and `DataTable`'s selection bar. Every one of them either mounts with its text or
 * is something a person is meant to be able to find. The assertive region is the one held to the
 * rule, and after the `ToastProvider` fix there is not a single legitimate instance left to argue
 * with it.
 */

const webSrc = resolve(__dirname, '..', '..');
const uiSrc = resolve(__dirname, '..', '..', '..', '..', '..', 'packages', 'ui', 'src');
const repoRoot = resolve(__dirname, '..', '..', '..', '..', '..');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : walk(path);
    return /\.tsx$/.test(path) ? [path] : [];
  });
}

/**
 * Strip comments before matching.
 *
 * The prose above contains every pattern this file bans, and a scanner that reads its own
 * explanation as a violation is a scanner nobody keeps.
 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

/**
 * Split a source file into JSX opening tags.
 *
 * Deliberately crude — one regex for `<tag ... >` and no parser. The attributes of a single element
 * are what matters, and the failure mode of crudeness here is a missed violation rather than a
 * false one, because a tag that does not match simply is not checked.
 */
function openingTags(source: string): string[] {
  return source.match(/<[a-zA-Z][^<>]*>/g) ?? [];
}

const ALERT_ROLE = /role=(['"])alert\1/;
const ARIA_LIVE = /aria-live=/;

const files = [...walk(webSrc), ...walk(uiSrc)];

describe('live regions', () => {
  it('scans a meaningful number of components', () => {
    // A path that silently stops resolving would make every assertion below vacuous.
    expect(files.length).toBeGreaterThan(100);
  });

  it('never puts role="alert" on an element that also carries aria-live', () => {
    const offenders: string[] = [];

    for (const file of files) {
      const source = stripComments(readFileSync(file, 'utf8'));
      for (const tag of openingTags(source)) {
        if (ALERT_ROLE.test(tag) && ARIA_LIVE.test(tag)) {
          offenders.push(`${relative(repoRoot, file)}: ${tag.replace(/\s+/g, ' ').slice(0, 120)}`);
        }
      }
    }

    expect(
      offenders,
      'An element carrying both `role="alert"` and `aria-live` is a live-region shell wearing a ' +
        "message's clothes. Give the container `aria-live` alone with an explicit `aria-atomic`, " +
        'and let the message element carry the role, rendered only when there is a message.',
    ).toEqual([]);
  });

  describe('the scanner itself', () => {
    it('flags a shell', () => {
      const tag = openingTags('<div role="alert" aria-live="assertive" className="contents" />')[0];
      expect(tag && ALERT_ROLE.test(tag) && ARIA_LIVE.test(tag)).toBe(true);
    });

    it('allows a message that carries the role alone', () => {
      const tag = openingTags('<p role="alert" className="text-danger-text">{error}</p>')[0];
      expect(tag && ALERT_ROLE.test(tag) && ARIA_LIVE.test(tag)).toBe(false);
    });

    it('allows a container that carries aria-live alone', () => {
      const tag = openingTags('<div aria-live="assertive" aria-atomic="false" />')[0];
      expect(tag && ALERT_ROLE.test(tag) && ARIA_LIVE.test(tag)).toBe(false);
    });

    it('leaves the tolerated role="status" redundancy alone', () => {
      const tag = openingTags('<span role="status" aria-live="polite" className="sr-only" />')[0];
      expect(tag && ALERT_ROLE.test(tag) && ARIA_LIVE.test(tag)).toBe(false);
    });

    it('does not read its own prose as source', () => {
      expect(stripComments('/* role="alert" aria-live="assertive" */ const x = 1;')).not.toMatch(ALERT_ROLE);
    });
  });
});
