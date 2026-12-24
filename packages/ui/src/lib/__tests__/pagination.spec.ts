import { describe, expect, it } from 'vitest';
import { pageWindow } from '../table';

/**
 * The page numbers `<Pagination>` renders.
 *
 * `pageWindow` already had tests as `DataTable`'s helper; these pin the behaviour the *catalog*
 * depends on, which is a different question from "does the table paginate". The catalog offered
 * Prev / Next and the sentence "Page 3 of 17", so reaching page 12 was eleven clicks and reaching
 * the last page — the second most common paging action after "next" — had no affordance at all.
 *
 * Sharing one function between the two surfaces is the point: a second implementation is how
 * `1 … 4 5 6 … 20` ends up meaning two different things on two screens of the same product.
 */
describe('page window, as the catalog uses it', () => {
  it('shows every page when they all fit', () => {
    expect(pageWindow(1, 1)).toEqual([1]);
    expect(pageWindow(2, 3)).toEqual([1, 2, 3]);
    expect(pageWindow(3, 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it('always offers the first and last page', () => {
    // "Jump to the end" is the action Prev/Next could not express at all. Whatever else is
    // elided, these two are reachable in one click from anywhere.
    const window = pageWindow(9, 17);
    expect(window[0]).toBe(1);
    expect(window.at(-1)).toBe(17);
  });

  it('elides the middle of a long range', () => {
    expect(pageWindow(9, 17)).toEqual([1, 'gap', 8, 9, 10, 'gap', 17]);
  });

  it('never uses a gap to stand in for a single page', () => {
    // A "…" hiding exactly one page is worse than the page: it costs a click to discover
    // something that would have fitted in the same space. Page 4 of 10 puts 1 two steps from 3,
    // so the space between them holds one page — and gets the number rather than an ellipsis.
    expect(pageWindow(4, 10)).toEqual([1, 2, 3, 4, 5, 'gap', 10]);

    // Contrast: from page 3 of 17 the space after 4 holds pages 5–16, which is what "…" is for.
    expect(pageWindow(3, 17)).toEqual([1, 2, 3, 4, 'gap', 17]);
  });

  it('stays within range at both ends', () => {
    // Page zero and page eighteen are the two links a naive `current ± span` produces, and both
    // are 404s for a reader who trusts them.
    for (const page of [1, 2, 16, 17]) {
      const numbers = pageWindow(page, 17).filter((entry): entry is number => entry !== 'gap');
      expect(Math.min(...numbers)).toBeGreaterThanOrEqual(1);
      expect(Math.max(...numbers)).toBeLessThanOrEqual(17);
    }
  });

  it('returns pages in ascending order with no duplicates', () => {
    // Guards the guard: the window is built from a Set plus a sort, so a regression there would
    // show up as a repeated or out-of-order link rather than as an error.
    for (const [current, total] of [
      [1, 17],
      [9, 17],
      [17, 17],
      [2, 4],
    ] as const) {
      const numbers = pageWindow(current, total).filter((entry): entry is number => entry !== 'gap');
      expect(numbers).toEqual([...new Set(numbers)]);
      expect(numbers).toEqual([...numbers].sort((a, b) => a - b));
    }
  });
});
