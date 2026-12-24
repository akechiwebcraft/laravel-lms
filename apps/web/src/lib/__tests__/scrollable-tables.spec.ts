import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A horizontally scrolling table must be scrollable from a keyboard, and must have a name.
 *
 * ### The tab stop
 *
 * An `overflow-x-auto` container cannot be scrolled by keyboard unless something in it can take
 * focus. That is WCAG 2.1.1 and axe's `scrollable-region-focusable`. Eleven tables scrolled
 * horizontally and **ten had no tab stop** — so on a 360px screen every column past the first two
 * or three was unreachable without a mouse or a finger. The gradebook, which is one column per
 * assessment and the widest table in the product, was the worst of them.
 *
 * **Why the Playwright axe scans did not catch this.** axe only raises
 * `scrollable-region-focusable` for a region containing *no* focusable descendant. Most of these
 * tables have a link or a button somewhere in their rows, which satisfies the heuristic — and
 * tabbing to such a link does scroll it into view, so it half works by accident. But the columns
 * with no control in them stay unreachable, and the tables that are pure text (attendance, the
 * gradebook, the staff register, reports) have no focusable descendant in any column at all. The
 * rule is a proxy for the real requirement, and this is the gap between them.
 *
 * ### The name
 *
 * A `<table>` with no `<caption>` is announced as "table" and nothing else, which on a page with
 * more than one is not enough to tell them apart. Five had none.
 *
 * A test rather than a lint rule for the same reason as the sibling checks here: vitest already
 * runs in CI and needs no new dependency (CLAUDE.md rule 13).
 *
 * ### What this cannot see
 *
 * It only judges tables whose wrapper already says it scrolls. A wide table with **no** wrapper at
 * all is the worse bug — the *page* then scrolls sideways instead of the table, which CLAUDE.md
 * rule 18 rules out at 360px — and this check is silent on it, because whether a given table
 * overflows depends on rendered width and cannot be known from the source. Two such tables (the
 * course roster and the grade-scale bands) were found by reading, not by this.
 *
 * That class is covered by `e2e/no-page-scroll.spec.ts`, which measures
 * `document.documentElement.scrollWidth` against the viewport at 360px in a real browser and names
 * the widest offending element. The two checks are complements: this one sees intent in the
 * source, that one sees the result on screen.
 */

const repoRoot = resolve(__dirname, '..', '..', '..', '..', '..');
const webSrc = resolve(__dirname, '..', '..');

function stripComments(source: string): string {
  const blanked = source.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  return blanked
    .split('\n')
    .map((line) => (/^\s*\/\//.test(line) ? '' : line))
    .join('\n');
}

function* sourceFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.next' || entry === 'dist') continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) yield* sourceFiles(full);
    else if (/\.tsx$/.test(full)) yield full;
  }
}

/**
 * The wrapper is whatever element opens immediately before `<table`. Checking the preceding few
 * lines is coarse, but it matches how these are written without needing to parse JSX — and the
 * failure direction is safe: a wrapper further away than this window would be reported, and a
 * reported file gets looked at.
 */
const LOOKBACK = 10;

describe('scrolling tables', () => {
  it('are keyboard-scrollable and named', () => {
    const problems: string[] = [];

    for (const file of sourceFiles(webSrc)) {
      const rel = relative(repoRoot, file).replace(/\\/g, '/');
      const lines = stripComments(readFileSync(file, 'utf8')).split('\n');

      lines.forEach((line, i) => {
        if (!/<table\b/.test(line)) return;

        const before = lines.slice(Math.max(0, i - LOOKBACK), i).join('\n');
        // A table inside <DataTable> is not written here at all; this only sees hand-written ones.
        const scrolls = /overflow-x-auto|overflow-auto/.test(before);
        const after = lines.slice(i, i + LOOKBACK).join('\n');

        if (scrolls && !/tabIndex=\{0\}/.test(before)) {
          problems.push(
            `${rel}:${i + 1}  scrolling table with no tab stop — add tabIndex={0} to the wrapper`,
          );
        }
        if (scrolls && !/aria-label|aria-labelledby/.test(before)) {
          problems.push(
            `${rel}:${i + 1}  focusable scroll region with no name — add aria-label to the wrapper`,
          );
        }
        if (!/<caption/.test(after)) {
          problems.push(
            `${rel}:${i + 1}  table with no <caption> — it is announced as "table" and nothing else`,
          );
        }
      });
    }

    expect(
      problems,
      'A wide table needs a wrapper with `overflow-x-auto tabIndex={0} role="region" aria-label`, ' +
        'and every table needs a <caption> (use `sr-only` if it should not be seen). Or use ' +
        '<DataTable> from @akechi/ui, which does all of it.',
    ).toEqual([]);
  });

  it('knows what a violation looks like', () => {
    // Guards the guard: were the patterns or the stripper wrong, everything above would pass
    // vacuously and this file would be decoration.
    const bad = ['<div className="overflow-x-auto">', '  <table>', '    <thead>'].join('\n');
    const good = [
      '<div className="overflow-x-auto" tabIndex={0} aria-label="x">',
      '  <table>',
      '    <caption>',
    ].join('\n');

    const check = (src: string) => {
      const lines = stripComments(src).split('\n');
      const i = lines.findIndex((l) => /<table\b/.test(l));
      const before = lines.slice(0, i).join('\n');
      const after = lines.slice(i).join('\n');
      return {
        hasStop: /tabIndex=\{0\}/.test(before),
        hasName: /aria-label/.test(before),
        hasCaption: /<caption/.test(after),
      };
    };

    expect(check(bad)).toEqual({ hasStop: false, hasName: false, hasCaption: false });
    expect(check(good)).toEqual({ hasStop: true, hasName: true, hasCaption: true });
  });
});
