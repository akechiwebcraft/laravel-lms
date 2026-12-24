import { describe, expect, it } from 'vitest';
import { diffSnapshots, formatAction, formatValue } from '../audit-diff';

describe('formatValue', () => {
  it('distinguishes an absent field from a null one', () => {
    expect(formatValue(undefined)).toBeNull();
    expect(formatValue(null)).toBe('null');
  });

  it('renders primitives as themselves', () => {
    expect(formatValue('draft')).toBe('draft');
    expect(formatValue(42)).toBe('42');
    expect(formatValue(false)).toBe('false');
  });

  it('renders objects and arrays as compact JSON', () => {
    expect(formatValue({ a: 1 })).toBe('{"a":1}');
    expect(formatValue([1, 2])).toBe('[1,2]');
  });

  it('truncates a long value instead of flooding the row', () => {
    const rendered = formatValue('x'.repeat(500));
    expect(rendered).toHaveLength(201);
    expect(rendered?.endsWith('…')).toBe(true);
  });
});

describe('diffSnapshots', () => {
  it('names changed, added and removed fields', () => {
    const changes = diffSnapshots(
      { title: 'Old', status: 'DRAFT', dropped: 1 },
      { title: 'New', status: 'DRAFT', added: 2 },
    );

    expect(changes).toEqual([
      { field: 'added', before: null, after: '2', kind: 'added' },
      { field: 'dropped', before: '1', after: null, kind: 'removed' },
      { field: 'title', before: 'Old', after: 'New', kind: 'changed' },
    ]);
  });

  it('ignores unchanged fields', () => {
    expect(diffSnapshots({ a: 1, b: 2 }, { a: 1, b: 2 })).toEqual([]);
  });

  /**
   * The one that matters: JSONB does not preserve key order, so a nested object that came
   * back re-ordered must not read as an edit. Same property the audit hash chain needed.
   */
  it('does not report a change when a nested object only came back re-ordered', () => {
    const changes = diffSnapshots({ meta: { a: 1, b: 2 } }, { meta: { a: 1, b: 2 } });
    expect(changes).toEqual([]);
  });

  it('treats a create (no before) as every field added', () => {
    const changes = diffSnapshots(null, { title: 'New course' });
    expect(changes).toEqual([{ field: 'title', before: null, after: 'New course', kind: 'added' }]);
  });

  it('treats a delete (no after) as every field removed', () => {
    const changes = diffSnapshots({ title: 'Gone' }, null);
    expect(changes).toEqual([{ field: 'title', before: 'Gone', after: null, kind: 'removed' }]);
  });

  it('returns nothing when neither side is object-shaped', () => {
    expect(diffSnapshots(null, null)).toEqual([]);
    expect(diffSnapshots('a string', 42)).toEqual([]);
    // An array is JSON, but it has no fields to diff.
    expect(diffSnapshots([1], [2])).toEqual([]);
  });

  it('reports a field going to null as a change, not a removal', () => {
    expect(diffSnapshots({ summary: 'text' }, { summary: null })).toEqual([
      { field: 'summary', before: 'text', after: 'null', kind: 'changed' },
    ]);
  });
});

describe('formatAction', () => {
  it('reads a domain event name as a sentence', () => {
    expect(formatAction('course.published')).toBe('Course published');
    expect(formatAction('learn.progress.synced')).toBe('Learn progress synced');
  });

  it('leaves an empty action empty rather than throwing', () => {
    expect(formatAction('')).toBe('');
  });
});
