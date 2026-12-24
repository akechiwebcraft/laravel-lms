import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pageCountOf, pageHref } from '../page-href';

/**
 * A list that has more pages must offer a way to reach them.
 *
 * Nine screens failed this, and not one of them looked broken — each printed a perfectly accurate
 * sentence about pages it would not let anyone visit:
 *
 *   `/assessments`          "Page 1 of 5 · 98 in total"     the 21st paper was unopenable
 *   question banks          "Page 1 of 3"                   question 21 could not be re-keyed
 *   `/crm?view=list`        "Showing 25 of 340"             315 enquiries invisible
 *   `/admin/courses`        "· 63 courses", 50 rows         the 51st course was uneditable
 *   `/assignments`, `/crm/applications`, `/finance`, `/live` — same shape, no sentence at all
 *
 * Nothing threw, nothing logged, and every count in every header was correct throughout.
 *
 * ### Why the offender list is derived, not written down
 *
 * The first version of this test looked for `.pageSize` in the JSX. It found three of the nine.
 * The two worst — `/admin/courses` and `/crm` — never mentioned `pageSize`, and four more had not
 * occurred to me at all. So the list comes from `packages/contracts` instead: a Zod object with
 * `items`, `total`, `page` and `pageSize` **is** a page of a longer list, whoever renders it. A
 * new paginated endpoint joins this test the moment its schema is written, which is the only
 * version of this check that stays true after I stop looking.
 */

const WEB = join(__dirname, '..', '..');
const CONTRACTS = join(WEB, '..', '..', '..', 'packages', 'contracts', 'src');

function walk(dir: string, ext: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : walk(path, ext);
    return path.endsWith(ext) ? [path] : [];
  });
}

/** Every exported type whose schema is a page of a longer list. */
function paginatedEnvelopes(): string[] {
  const found = new Set<string>();
  for (const file of walk(CONTRACTS, '.ts')) {
    const source = readFileSync(file, 'utf8');
    for (const match of source.matchAll(/export const (\w+) = z\.object\(\{([\s\S]*?)\n\}\)/g)) {
      const schema = match[1];
      const body = match[2];
      if (!schema || !body) continue;
      const isEnvelope = ['items', 'total', 'page', 'pageSize'].every((key) =>
        new RegExp(`\\b${key}\\s*:`).test(body),
      );
      if (!isEnvelope) continue;
      const alias = source.match(new RegExp(`export type (\\w+) = z\\.infer<typeof ${schema}>`));
      if (alias?.[1]) found.add(alias[1]);
    }
  }
  return [...found].sort();
}

const ENVELOPES = paginatedEnvelopes();

const APP = join(WEB, 'app');
const screens = walk(APP, '.tsx').map((path) => ({
  path: path.slice(APP.length + 1).replace(/\\/g, '/'),
  source: readFileSync(path, 'utf8'),
}));

/**
 * The question picker inside a paper is a dialog: the URL belongs to the paper behind it, so
 * paging would navigate away from a half-built section. It is exempt from *paging* and not from
 * honesty — it says how many matches it is hiding, which this test checks below.
 */
const DIALOG_PICKERS = ['(app)/assessments/[id]/paper-client.tsx'];

/**
 * Does this screen hold a page of a list, or has it only borrowed the row type?
 *
 * `LiveSessionList['items'][number]` is a dashboard panel naming the shape of one session. It has
 * no envelope, no total and nothing to page — it shows five and links to the full list. Matching
 * the bare type name flagged it as an offender, which would have "fixed" a correct screen by
 * bolting pagination onto a preview.
 */
function holdsAPage(source: string, type: string): boolean {
  // Imports are stripped first: `import type { LiveSessionList }` is a bare mention of the name
  // on a line that says nothing about how the file uses it, and it is the only bare mention a
  // preview panel makes.
  return new RegExp(`\\b${type}\\b(?!\\s*\\[)`).test(withoutImports(source));
}

function withoutImports(source: string): string {
  return source.replace(/^import[\s\S]*?from\s+'[^']+';$/gm, '');
}

function borrowsRowType(source: string, type: string): boolean {
  return new RegExp(`\\b${type}\\s*\\[`).test(source);
}

describe('every paginated list can be paged', () => {
  it('finds the list envelopes in the contracts', () => {
    // If this drops to nothing the scan below silently passes, so the detector is asserted first.
    expect(ENVELOPES.length).toBeGreaterThanOrEqual(9);
    expect(ENVELOPES).toContain('CourseList');
    expect(ENVELOPES).toContain('InvoiceList');
  });

  it('renders pagination on every screen that shows one page of a list', () => {
    const offenders = screens
      .filter((screen) => !DIALOG_PICKERS.includes(screen.path))
      .filter((screen) => ENVELOPES.some((type) => holdsAPage(screen.source, type)))
      .filter((screen) => !/<ListPagination\b|<Pagination\b/.test(screen.source))
      .map((screen) => screen.path);

    expect(offenders).toEqual([]);
  });

  it('gives every truncated preview a way through to the full list', () => {
    // A dashboard panel showing the next five classes is not a paging failure — but a panel that
    // slices with no exit is the same dead end wearing a different shape, so the escape hatch is
    // checked rather than assumed.
    const previews = screens.filter((screen) =>
      ENVELOPES.some((type) => borrowsRowType(screen.source, type)),
    );
    expect(previews.length).toBeGreaterThan(0);

    const trapped = previews
      .filter((screen) => /\.slice\(/.test(screen.source))
      .filter((screen) => !/href=/.test(screen.source))
      .map((screen) => screen.path);

    expect(trapped).toEqual([]);
  });

  it('says how much it is hiding where it cannot page', () => {
    for (const path of DIALOG_PICKERS) {
      const screen = screens.find((s) => s.path === path);
      expect(screen, `${path} no longer exists — update DIALOG_PICKERS`).toBeDefined();
      // Reading `.total` off the response is the whole point: without it the picker cannot know
      // it truncated, and 20 hits out of 500 look exactly like 20 matches.
      expect(screen!.source).toMatch(/\.total\b/);
      expect(screen!.source).toMatch(/truncated/);
    }
  });

  it('keeps the filters on the page links', () => {
    // The other half of the bug: paging works, but "next" on a search for physics returns page 2
    // of everything. Every call site routes through `pageHref`, so the behaviour is the one tested
    // below rather than nine hand-rolled query strings.
    //
    // Two ways to route through it, and both count. A client component calls it directly in
    // `hrefFor`. A **server** component cannot: `ListPagination` is `'use client'`, a function prop
    // has no serialization across that boundary, and passing one throws the render into the nearest
    // error boundary — which is exactly what the catalog did until it was found in a browser
    // console. Those pass `basePath` + `params` instead and `ListPagination` calls `pageHref` on the
    // client side. The filters still travel; they travel as data rather than as a closure.
    const handRolled = screens
      .filter((screen) => /<ListPagination\b|<Pagination\b/.test(screen.source))
      .filter((screen) => !/\bpageHref\(/.test(screen.source))
      .filter((screen) => !/\bbasePath=/.test(screen.source))
      .map((screen) => screen.path);

    expect(handRolled).toEqual([]);
  });

  it('never hands the page-link builder across the server/client boundary', () => {
    // The complement to the rule above, and the reason it needed one. `server-client-props.spec.ts`
    // enforces this generally for every client component; it is repeated here, narrowly, because
    // this is the file someone reads when they add the tenth paginated list.
    const offenders = screens
      .filter((screen) => !/^\s*(['"])use client\1/m.test(screen.source.slice(0, 400)))
      .filter((screen) => /hrefFor=\{/.test(screen.source))
      .map((screen) => screen.path);

    expect(
      offenders,
      'A server-rendered list must pass `basePath` + `params`, not `hrefFor` — a function cannot ' +
        'cross into a client component, and the failure is a silent error boundary.',
    ).toEqual([]);
  });
});

describe('pageHref', () => {
  it('carries the current filters into every page link', () => {
    expect(pageHref('/crm', { q: 'physics', stage: 'won', view: 'list' }, 3)).toBe(
      '/crm?q=physics&stage=won&view=list&page=3',
    );
  });

  it('drops empty filters rather than sending them as a filter', () => {
    // `''` is what an unset `<select>` submits. Left in, `?status=` reaches the API as a filter
    // matching nothing, and the list a reader was paging through comes back empty.
    expect(pageHref('/assessments', { q: '', status: 'DRAFT', type: undefined }, 2)).toBe(
      '/assessments?status=DRAFT&page=2',
    );
  });

  it('gives page one a single canonical URL', () => {
    // Not `?page=1`. One URL per page keeps Back, bookmarks and `aria-current` honest — two URLs
    // rendering the same list is a Back button that appears to do nothing.
    expect(pageHref('/courses', {}, 1)).toBe('/courses');
    expect(pageHref('/courses', { level: 'BEGINNER' }, 1)).toBe('/courses?level=BEGINNER');
  });

  it('escapes values instead of splicing them into a query string', () => {
    const href = pageHref('/crm', { q: 'a&b=c d' }, 2);
    expect(href).toBe('/crm?q=a%26b%3Dc+d&page=2');
    expect(new URL(href, 'https://x').searchParams.get('q')).toBe('a&b=c d');
  });
});

describe('pageCountOf', () => {
  it('counts the partial last page', () => {
    expect(pageCountOf({ total: 98, pageSize: 20 })).toBe(5);
    expect(pageCountOf({ total: 100, pageSize: 20 })).toBe(5);
    expect(pageCountOf({ total: 101, pageSize: 20 })).toBe(6);
  });

  it('is one page when the list is empty', () => {
    // Zero pages would render `Pagination` with `pageCount: 0`, and "page 1 of 0" is a sentence
    // no reader should be shown.
    expect(pageCountOf({ total: 0, pageSize: 20 })).toBe(1);
  });

  it('does not divide by a zero page size', () => {
    expect(pageCountOf({ total: 98, pageSize: 0 })).toBe(1);
  });
});
