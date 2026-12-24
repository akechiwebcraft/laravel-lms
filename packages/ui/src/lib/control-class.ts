import { cn } from './cn';

/**
 * The form-control class, in a module with no `'use client'`.
 *
 * Living here rather than in `field.tsx` is the whole point. `field.tsx` is a client module, and a
 * Server Component may *render* a Client Component but may not **call** a function exported from
 * one — React throws "Attempted to call controlClass() from the server but controlClass is on the
 * client". This shipped: three server components (`students/page.tsx`, `teachers/page.tsx`,
 * `courses/catalog-filters.tsx`) called it and threw at render time, and because each of those
 * pages wraps its body in `try/catch` to turn an API failure into an honest error state, the throw
 * was caught and presented as "Could not load the student list." A layout helper broke two
 * directories and reported it as a network problem.
 *
 * `controlClass` computes a string from two enum values. Nothing about it needs a client boundary,
 * and putting it behind one made it callable from barely half the components that want it. The
 * lesson generalises: a pure helper exported from a `'use client'` module is only pure on one side
 * of the tree.
 */
export type ControlSize = 'sm' | 'md';

const CONTROL = [
  'w-full rounded-md border border-border bg-surface px-3 text-sm text-fg',
  'placeholder:text-fg-muted',
  'focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand',
  'disabled:cursor-not-allowed disabled:opacity-60',
  'aria-[invalid=true]:border-danger aria-[invalid=true]:focus:border-danger aria-[invalid=true]:focus:ring-danger',
].join(' ');

/**
 * Two heights, matching `Button`'s `sm` and `md`, and no others.
 *
 * There were six across the product — `h-7` through `h-12` — because this string was pasted rather
 * than imported and every copy drifted. `h-10` alone appeared 49 times and is on no scale at all:
 * it sits between `Button`'s `sm` (h-9) and `md` (h-11), so a control placed beside a button was
 * reliably a pixel or two out.
 *
 * `sm` exists because a control sitting inline with a `size="sm"` button has to match it. At 36px
 * it clears WCAG 2.2 §2.5.8's 24px floor but is under the 44px this system prefers, so it belongs
 * in filter bars and toolbars rather than in the forms people actually fill in.
 */
const HEIGHT: Record<ControlSize, string> = { sm: 'h-9', md: 'h-11' };

/**
 * The control class, for the places a bare `<input>` really is the right call.
 *
 * Prefer `<Field>` — it is the only thing that wires `aria-invalid` and `aria-describedby` — and
 * reach for this when a control needs no label of its own, such as a filter-bar `<select>` that a
 * `<label className="sr-only">` already names.
 */
export function controlClass(size: ControlSize = 'md', className?: string): string {
  return cn(CONTROL, HEIGHT[size], className);
}

/** The size-less base, for `Textarea`, whose height comes from `rows`. */
export const CONTROL_BASE = CONTROL;
