import { expect, test } from '@playwright/test';
import { login } from './helpers';

/**
 * The page itself never scrolls — in either axis — on any signed-in route.
 *
 * The shell is `flex h-dvh overflow-hidden` with a single scrolling `<main>`. That is a design
 * decision with a testable consequence: the *document* should never gain a scrollbar, because the
 * sidebar and topbar are meant to stay put while only the content moves. When the document does
 * scroll, the whole chrome slides away and the user is looking at empty background.
 *
 * ### Horizontal
 *
 * CLAUDE.md rule 18 says verify at 360px before calling anything done. The axe scans already run
 * at that width, but "the page is 200px wider than the screen" is not an accessibility *rule* —
 * it is a layout fact, and no scanner reports it. So it went unmeasured, and the way it breaks is
 * always the same: a wide table with no `overflow-x-auto` wrapper pushes the whole document wide,
 * and then the header, the nav and every other row slide under the thumb together. Two such tables
 * (the course roster and the grade-scale bands) were found by reading the source, which is not a
 * method that scales.
 *
 * The unit check in `src/lib/__tests__/scrollable-tables.spec.ts` is the complement to this one:
 * it can see that a wrapper *claiming* to scroll has no tab stop, but it cannot know whether a
 * given table overflows, because that depends on rendered width. This can only be measured in a
 * browser, which is why it lives here.
 *
 * ### Vertical, and why this file grew a second axis
 *
 * The same invariant, the other way round, and it was broken on 5 of these 50 routes:
 * `/assessments?page=2` scrolled the entire application **2,094px**, `/admin/courses` 2,309px.
 *
 * The cause was one missing `relative`. An absolutely positioned element resolves against its
 * nearest *positioned* ancestor, and nothing from `<main>` up to `<html>` was positioned, so
 * anything `position: absolute` inside a page escaped to the initial containing block and claimed
 * its static position in the **document** instead of in the scroll box. `sr-only` is
 * `position: absolute` by necessity — the clip technique requires it — so every screen-reader-only
 * line below the fold of a long page pushed the document down by its own offset. `Pagination`'s
 * "Page 2 of 2" status is exactly that, and it sits at the very bottom of a list.
 *
 * Which is why it looked page-specific and was not. `/students` renders six of the same `sr-only`
 * spans and never leaked, because on that page they happen to land above the fold. Nothing was
 * wrong with the five pages that broke; the shell was wrong for all fifty.
 *
 * Measuring both axes on one page load costs nothing — the expensive part is the navigation — so
 * they share a test rather than a sweep each.
 *
 * ### On the tolerance
 *
 * A one-pixel allowance absorbs sub-pixel rounding in `scrollWidth`, which is an integer rounded
 * up from a fractional layout width and is off by one on perfectly fine pages. Anything genuinely
 * broken overflows by tens or hundreds of pixels, so this does not weaken the check.
 */
/**
 * Both ends of the supported range.
 *
 * 360px was the only width measured, and it is not the narrowest the product claims — rule 18
 * says verify at 360, but the responsive contract goes down to 320, and the 40px between them is
 * exactly where a two-column control row gives up. Checking only the width you designed against
 * tells you the design works at the width you designed against.
 */
const WIDTHS = [
  { name: '320px', size: { width: 320, height: 720 } },
  { name: '360px', size: { width: 360, height: 780 } },
];
const TOLERANCE = 1;

/**
 * Every signed-in surface that renders a list, a grid or a form.
 *
 * This was ten hand-picked routes — "the widest surfaces, the ones most likely to regress" — which
 * is a reasonable heuristic and also the reason the thirteen unmigrated tables went unnoticed for
 * as long as they did: a curated list only ever finds what somebody already suspected. The cost of
 * the full sweep is wall-clock time in CI, which is the cheapest thing being traded here.
 */
const ROUTES = [
  '/dashboard',
  '/courses',
  '/learn',
  '/learn/path',
  '/learn/practice',
  '/learn/assignments',
  '/learn/assessments',
  '/assessments',
  '/assignments',
  '/attendance',
  '/gradebook',
  '/batches',
  '/certificates',
  '/students',
  '/teachers',
  '/reports',
  '/exports',
  '/finance',
  '/finance/pricing',
  '/finance/reports',
  '/hr/staff',
  '/hr/register',
  '/hr/leave',
  '/crm',
  '/crm/applications',
  '/interviews',
  '/placements',
  '/live',
  '/qa',
  '/risk',
  '/marketplace',
  '/settings',
  '/family',
  '/admin',
  '/admin/courses',
  '/admin/categories',
  '/admin/grade-scales',
  '/admin/users',
  '/admin/roles',
  '/admin/invitations',
  '/admin/audit',
  '/admin/branding',
  '/admin/platform',
  '/admin/deliveries',
  '/admin/question-banks',
  '/admin/webhooks',
  '/admin/fields',
  '/admin/compliance',
  '/admin/evidence',
  '/admin/site',
];

for (const width of WIDTHS) {
  test.describe(`the page does not scroll at ${width.name}`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(width.size);
      await login(page);
    });

    for (const route of ROUTES) {
      test(`${route} fits the viewport and does not scroll the page`, async ({ page }) => {
        const response = await page.goto(route);
        // A route that 403s or redirects is not this test's business — it asserts layout, and a
        // permission failure here would read as an overflow bug and send someone the wrong way.
        test.skip(response?.status() === 403, 'not visible to the test user');
        test.skip(response?.status() === 404, 'route not present for the test user');

        /*
          Deliberately NOT `waitForLoadState('networkidle')`.

          Every signed-in page holds one request open on purpose: the notification badge
          long-polls, and the API keeps that request for up to 25 seconds (E11.9, ADR 0012). So
          the network is never idle, `networkidle` never resolves, and this spec timed out on
          every route the moment the long-poll started working. It had been passing only because
          the BFF was dropping the `waitFor` parameter and answering instantly — a broken feature
          was holding a test up.

          Waiting for the layout landmark instead is both correct and stricter: it says the shell
          has rendered, which is the precondition this spec actually needs before measuring width.
        */
        await page.waitForLoadState('domcontentloaded');
        await page.locator('#main').waitFor({ state: 'visible' });

        const { scrollWidth, clientWidth, offender, scrolledY, escapees } = await page.evaluate(() => {
          const doc = document.documentElement;
          // Name the widest element that sticks out, so a failure says *what* to fix rather than
          // only that something does. Without this the report is "the page is too wide", and
          // finding the cause means bisecting the DOM by hand.
          let offender: string | null = null;
          let worst = 0;
          for (const el of Array.from(document.body.querySelectorAll<HTMLElement>('*'))) {
            const right = el.getBoundingClientRect().right;
            if (right > doc.clientWidth + 1 && right > worst) {
              worst = right;
              offender = `<${el.tagName.toLowerCase()} class="${el.className}">`.slice(0, 160);
            }
          }

          /*
            The vertical culprit is NOT "the element furthest down the page".

            That was the first version of this, and it names ordinary content: everything below the
            fold inside `<main>` has a `bottom` past the viewport, which is what a scroll box is
            for. The horizontal check can use that shape because anything past `clientWidth` really
            is an offender; the vertical one cannot.

            What actually leaks is an element that has *escaped* the scroll box: absolutely
            positioned, with no positioned ancestor between it and `<html>`, so its containing
            block is the viewport and its static position is claimed in the document. That is a
            precise question, so ask it precisely.
          */
          const escapees: string[] = [];
          for (const el of Array.from(document.getElementById('main')?.querySelectorAll<HTMLElement>('*') ?? [])) {
            const position = getComputedStyle(el).position;
            if (position !== 'absolute' && position !== 'fixed') continue;
            let positionedAncestor = false;
            for (let p = el.parentElement; p; p = p.parentElement) {
              const ps = getComputedStyle(p);
              if (ps.position !== 'static' || ps.transform !== 'none' || ps.filter !== 'none') {
                positionedAncestor = true;
                break;
              }
            }
            if (!positionedAncestor) {
              escapees.push(`<${el.tagName.toLowerCase()} class="${el.className}">`.slice(0, 120));
            }
          }

          /*
            Scroll the window rather than trust `scrollHeight`.

            `documentElement.scrollHeight` is the number that *reports* the leak, but it is also a
            number a reader can argue with — a scroll box's content legitimately makes it large in
            some layouts. `scrollY` after asking for the bottom cannot be argued with: either the
            window moved or it did not, and if it moved the chrome went with it.
          */
          window.scrollTo(0, 99_999);
          const scrolledY = window.scrollY;
          window.scrollTo(0, 0);

          return { scrollWidth: doc.scrollWidth, clientWidth: doc.clientWidth, offender, scrolledY, escapees };
        });

        expect(
          scrollWidth,
          `${route} overflows by ${scrollWidth - clientWidth}px at ${width.name}. Widest offender: ${offender ?? 'unknown'}. ` +
            'A wide table needs an `overflow-x-auto tabIndex={0}` wrapper so the table scrolls instead of the page.',
        ).toBeLessThanOrEqual(clientWidth + TOLERANCE);

        expect(
          scrolledY,
          `${route} scrolls the whole page down ${scrolledY}px at ${width.name}, taking the sidebar and topbar ` +
            'with it. The shell is `h-dvh overflow-hidden` with one scrolling `<main>`, so the document is not ' +
            'supposed to scroll at all. Absolutely positioned elements inside `<main>` whose containing block is ' +
            `the viewport rather than that scroll box: ${escapees.length ? escapees.join(', ') : 'none found'}.`,
        ).toBeLessThanOrEqual(TOLERANCE);
      });
    }
  });
}
