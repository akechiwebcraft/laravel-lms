import { describe, expect, it } from 'vitest';
import { nextFocus } from './focus-trap';

/**
 * The trap is what makes `aria-modal="true"` honest, so these pin the wrap-around at both ends
 * and — just as importantly — that the *middle* of the dialog is left alone. Intercepting every
 * Tab and moving focus by hand would override the browser's own DOM-order walk, which is right
 * far more often than anything reimplemented here; returning null is the correct answer for the
 * common case and the tests say so explicitly.
 */
describe('nextFocus', () => {
  const els = ['first', 'middle', 'last'] as const;

  it('leaves ordinary tabbing to the browser', () => {
    expect(nextFocus({ focusable: els, active: 'first', shiftKey: false })).toBeNull();
    expect(nextFocus({ focusable: els, active: 'middle', shiftKey: false })).toBeNull();
    expect(nextFocus({ focusable: els, active: 'middle', shiftKey: true })).toBeNull();
    expect(nextFocus({ focusable: els, active: 'last', shiftKey: true })).toBeNull();
  });

  it('wraps forward off the last element', () => {
    expect(nextFocus({ focusable: els, active: 'last', shiftKey: false })).toBe('first');
  });

  it('wraps backward off the first element', () => {
    expect(nextFocus({ focusable: els, active: 'first', shiftKey: true })).toBe('last');
  });

  it('pulls focus back in when it has escaped the dialog', () => {
    // The realistic cause is focus sitting on the dialog container itself (tabindex -1, so not
    // in `focusable`) right after opening. Without this the first Tab would walk into the page
    // behind the overlay — the exact failure the trap exists to prevent.
    expect(nextFocus({ focusable: els, active: null, shiftKey: false })).toBe('first');
    expect(nextFocus({ focusable: els, active: null, shiftKey: true })).toBe('last');
  });

  it('does nothing when there is nothing to focus', () => {
    // A dialog with no controls at all is rare but reachable — a read-only message whose close
    // button is disabled. Returning null keeps Tab inert rather than throwing.
    expect(nextFocus({ focusable: [], active: null, shiftKey: false })).toBeNull();
  });

  it('treats a single focusable element as both ends', () => {
    expect(nextFocus({ focusable: ['only'], active: 'only', shiftKey: false })).toBe('only');
    expect(nextFocus({ focusable: ['only'], active: 'only', shiftKey: true })).toBe('only');
  });
});
