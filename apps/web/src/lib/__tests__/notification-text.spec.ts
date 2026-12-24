import { describe, it, expect } from 'vitest';
import { notificationText, type Translator } from '../notification-text';

/**
 * Client-side notification rendering (E11.7). The whole reason params are stored is
 * that the inbox re-renders from them — so the test that matters is the one proving the
 * stored English is NOT what gets shown when a template exists, and IS what gets shown
 * when one doesn't.
 */

/** A translator over a tiny catalog, standing in for next-intl. */
function fakeTranslator(catalog: Record<string, string>): Translator {
  const t = ((key: string, values: Record<string, string> = {}) =>
    (catalog[key] ?? key).replace(
      /\{(\w+)\}/g,
      (_, name: string) => values[name] ?? `{${name}}`,
    )) as Translator;
  t.has = (key: string) => key in catalog;
  return t;
}

const t = fakeTranslator({
  'learn-enrollment-created.title': 'You were enrolled in “{courseTitle}”',
  'learn-qa-answered.title': 'Your question received an answer',
  'learn-qa-answered.body': '{excerpt}',
});

describe('notificationText', () => {
  it('renders from params, ignoring the stored server snapshot', () => {
    const out = notificationText(
      {
        kind: 'learn.enrollment.created',
        params: { courseTitle: 'Physics 101' },
        // Deliberately stale/wrong: if this leaks through, the client is not re-rendering.
        title: 'STALE SERVER TEXT',
        body: null,
      },
      t,
    );
    expect(out.title).toBe('You were enrolled in “Physics 101”');
  });

  it('renders a body when the template defines one', () => {
    const out = notificationText(
      { kind: 'learn.qa.answered', params: { excerpt: 'See chapter 4.' }, title: 'x', body: 'y' },
      t,
    );
    expect(out).toEqual({ title: 'Your question received an answer', body: 'See chapter 4.' });
  });

  it('falls back to the stored text for a pre-E11.7 row with no params', () => {
    const out = notificationText(
      {
        kind: 'learn.enrollment.created',
        params: null,
        title: 'You were enrolled in “Old Course”',
        body: null,
      },
      t,
    );
    expect(out.title).toBe('You were enrolled in “Old Course”');
  });

  it('falls back to the stored text for a kind the client has no template for', () => {
    // A mid-deploy skew: the server ships a new producer before the client has its copy.
    const out = notificationText(
      { kind: 'learn.brand.new', params: { thing: 'x' }, title: 'Server rendered this', body: 'And this' },
      t,
    );
    expect(out).toEqual({ title: 'Server rendered this', body: 'And this' });
  });

  it('keeps a template title while falling back on a body the template omits', () => {
    const out = notificationText(
      {
        kind: 'learn.enrollment.created',
        params: { courseTitle: 'Physics 101' },
        title: 'x',
        body: 'stored body',
      },
      t,
    );
    expect(out).toEqual({ title: 'You were enrolled in “Physics 101”', body: 'stored body' });
  });
});
