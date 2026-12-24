import { describe, expect, it } from 'vitest';
import {
  ariaSort,
  compareValues,
  headerCheckboxState,
  nextSort,
  pageWindow,
  sortRows,
  toggleAll,
  toggleOne,
} from './table';

describe('nextSort', () => {
  it('cycles asc → desc → unsorted on the same column', () => {
    const a = nextSort(null, 'name');
    expect(a).toEqual({ columnKey: 'name', direction: 'asc' });
    const b = nextSort(a, 'name');
    expect(b).toEqual({ columnKey: 'name', direction: 'desc' });
    // The third state is the point: without it there is no way back to the server's own order.
    expect(nextSort(b, 'name')).toBeNull();
  });

  it('starts a different column ascending regardless of the previous one', () => {
    expect(nextSort({ columnKey: 'name', direction: 'desc' }, 'created')).toEqual({
      columnKey: 'created',
      direction: 'asc',
    });
  });
});

describe('ariaSort', () => {
  it('reports only the active column', () => {
    const sort = { columnKey: 'name', direction: 'asc' } as const;
    expect(ariaSort(sort, 'name')).toBe('ascending');
    expect(ariaSort(sort, 'email')).toBe('none');
    expect(ariaSort({ columnKey: 'name', direction: 'desc' }, 'name')).toBe('descending');
    expect(ariaSort(null, 'name')).toBe('none');
  });
});

describe('compareValues', () => {
  it('sinks empty values in both directions', () => {
    // The behaviour that stops a descending sort filling the first screen with blanks.
    expect(compareValues(null, 'a')).toBeGreaterThan(0);
    expect(compareValues('a', null)).toBeLessThan(0);
    expect(compareValues(undefined, 5)).toBeGreaterThan(0);
    expect(compareValues('', 'a')).toBeGreaterThan(0);
    expect(compareValues(null, undefined)).toBe(0);
  });

  it('compares numbers numerically, not as text', () => {
    expect(compareValues(9, 10)).toBeLessThan(0);
  });

  it('orders embedded numbers the way people read them', () => {
    // "Batch 2" before "Batch 10" — plain string order famously gets this backwards.
    expect(compareValues('Batch 2', 'Batch 10')).toBeLessThan(0);
  });

  it('compares booleans', () => {
    expect(compareValues(false, true)).toBeLessThan(0);
  });
});

describe('sortRows', () => {
  const rows = [
    { id: 'a', name: 'Meera', marks: 72 },
    { id: 'b', name: 'Arjun', marks: null as number | null },
    { id: 'c', name: 'Sana', marks: 91 },
  ];
  const valueOf = (row: (typeof rows)[number], key: string) => row[key as 'name' | 'marks'];

  it('returns a new array rather than sorting in place', () => {
    const result = sortRows(rows, { columnKey: 'name', direction: 'asc' }, valueOf);
    expect(result).not.toBe(rows);
    expect(rows[0]?.name).toBe('Meera');
  });

  it('sorts ascending and descending', () => {
    expect(sortRows(rows, { columnKey: 'name', direction: 'asc' }, valueOf).map((r) => r.name)).toEqual([
      'Arjun',
      'Meera',
      'Sana',
    ]);
    expect(sortRows(rows, { columnKey: 'name', direction: 'desc' }, valueOf).map((r) => r.name)).toEqual([
      'Sana',
      'Meera',
      'Arjun',
    ]);
  });

  it('keeps unmarked rows last even when sorting descending', () => {
    // An unmarked learner is not a learner who scored zero, and must not be presented as one.
    expect(sortRows(rows, { columnKey: 'marks', direction: 'desc' }, valueOf).map((r) => r.id)).toEqual([
      'c',
      'a',
      'b',
    ]);
  });

  it('passes rows through untouched when unsorted', () => {
    expect(sortRows(rows, null, valueOf).map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('selection', () => {
  const page = ['a', 'b', 'c'];

  it('reports the tri-state header checkbox', () => {
    expect(headerCheckboxState(new Set(), page)).toBe('unchecked');
    expect(headerCheckboxState(new Set(['a']), page)).toBe('indeterminate');
    expect(headerCheckboxState(new Set(page), page)).toBe('checked');
    expect(headerCheckboxState(new Set(['a']), [])).toBe('unchecked');
  });

  it('selects the rest from a partial selection', () => {
    expect([...toggleAll(new Set(['a']), page)].sort()).toEqual(['a', 'b', 'c']);
  });

  it('clears the page from a full selection', () => {
    expect([...toggleAll(new Set(page), page)]).toEqual([]);
  });

  it('leaves selections made on other pages alone', () => {
    // Ticking three rows, paging forward and using the header box must not lose the three.
    const selected = new Set(['x', 'y']);
    expect([...toggleAll(selected, page)].sort()).toEqual(['a', 'b', 'c', 'x', 'y']);
    expect([...toggleAll(new Set([...page, 'x']), page)]).toEqual(['x']);
  });

  it('toggles one row without disturbing the rest', () => {
    expect([...toggleOne(new Set(['a']), 'b')].sort()).toEqual(['a', 'b']);
    expect([...toggleOne(new Set(['a', 'b']), 'a')]).toEqual(['b']);
  });
});

describe('pageWindow', () => {
  it('lists every page when there are few', () => {
    expect(pageWindow(1, 3)).toEqual([1, 2, 3]);
    expect(pageWindow(1, 1)).toEqual([1]);
  });

  it('always offers the first and last page', () => {
    // "Jump to the end" is the second most common paging action; without it a 200-page audit
    // log costs 199 clicks or a hand-edited URL.
    const window = pageWindow(10, 20);
    expect(window[0]).toBe(1);
    expect(window[window.length - 1]).toBe(20);
    expect(window).toContain('gap');
  });

  it('keeps the current page and its neighbours', () => {
    expect(pageWindow(10, 20)).toEqual([1, 'gap', 9, 10, 11, 'gap', 20]);
  });

  it('shows the page rather than a gap standing in for exactly one', () => {
    // A "…" hiding a single page is both silly and one extra click.
    expect(pageWindow(3, 6)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('handles the ends without duplicating pages', () => {
    expect(pageWindow(1, 20)).toEqual([1, 2, 'gap', 20]);
    expect(pageWindow(20, 20)).toEqual([1, 'gap', 19, 20]);
  });
});
