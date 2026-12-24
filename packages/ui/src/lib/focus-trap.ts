/**
 * The keyboard contract of a modal, as pure functions.
 *
 * Kept out of the component so it can be tested without a DOM renderer — this package has no
 * jsdom or testing-library and deliberately does not add them (CLAUDE.md rule 13); the pattern
 * here is the one `markdown.ts` already uses, where the logic is a pure module and the JSX on
 * top of it is thin enough to read in one screen.
 *
 * The rules encoded here are the ones eleven hand-rolled dialogs in `apps/web` each got
 * slightly differently, and several got wrong: `aria-modal="true"` is a promise to assistive
 * tech that the rest of the page is inert, and without a trap that promise is a lie — Tab walks
 * straight out into content a screen-reader user has been told is not there.
 */

/**
 * What counts as focusable, in DOM order.
 *
 * `:not([disabled])` matters on buttons — a disabled submit is a very common first or last
 * element in a form dialog, and trapping onto it strands the user. `[tabindex="-1"]` is excluded
 * because it is programmatically focusable but deliberately not tabbable: the dialog container
 * itself usually carries one.
 */
export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export interface TrapTarget<T> {
  /** Focusable descendants, in DOM order. */
  focusable: readonly T[];
  /** Whichever of them currently has focus, or null when focus is elsewhere. */
  active: T | null;
  shiftKey: boolean;
}

/**
 * Where Tab should send focus, or null to let the browser handle it normally.
 *
 * Returning null for the common case is the point: intercepting every Tab and calling `focus()`
 * ourselves would override the browser's own notion of DOM order, which is correct far more
 * often than a hand-rolled walk. Only the two wrap-around edges need us.
 */
export function nextFocus<T>({ focusable, active, shiftKey }: TrapTarget<T>): T | null {
  if (focusable.length === 0) return null;

  const first = focusable[0] ?? null;
  const last = focusable[focusable.length - 1] ?? null;

  // Focus has escaped the dialog (or never entered it) — pull it back to the appropriate end
  // rather than letting Tab continue from wherever it drifted to.
  if (active === null) return shiftKey ? last : first;

  if (shiftKey && active === first) return last;
  if (!shiftKey && active === last) return first;
  return null;
}
