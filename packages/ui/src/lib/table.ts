/**
 * DataTable behaviour, as pure functions.
 *
 * The tables in this product had no sorting at all — zero `aria-sort` attributes across fifteen
 * hand-written `<table>` elements — no sticky headers, no selection model and no page-size
 * control. What they *did* have was correct semantics (`scope="col"`, `scope="row"`, a focusable
 * scroll container), so the markup was never the problem; the interaction model simply did not
 * exist.
 *
 * Sorting lives here rather than in the component because of a specific trap: a list that is
 * server-paginated must sort on the server, and a client-side comparator over the current page
 * silently sorts *one page* while looking like it sorted everything. `sortMode` makes that a
 * decision the caller has to state rather than a default they inherit.
 */

export type SortDirection = 'asc' | 'desc';

export interface SortState {
  columnKey: string;
  direction: SortDirection;
}

/**
 * What clicking a column header should do next.
 *
 * Three states, not two: ascending → descending → unsorted. Losing the ability to get back to
 * the server's natural order (usually "newest first") is a small thing that becomes maddening
 * on a list someone reads every day, and a two-state toggle offers no way back.
 */
export function nextSort(current: SortState | null, columnKey: string): SortState | null {
  if (!current || current.columnKey !== columnKey) return { columnKey, direction: 'asc' };
  if (current.direction === 'asc') return { columnKey, direction: 'desc' };
  return null;
}

/** The `aria-sort` value for a header — the attribute that makes sorting perceivable at all. */
export function ariaSort(current: SortState | null, columnKey: string): 'ascending' | 'descending' | 'none' {
  if (!current || current.columnKey !== columnKey) return 'none';
  return current.direction === 'asc' ? 'ascending' : 'descending';
}

/**
 * Compare two values of unknown type for sorting.
 *
 * Nullish always sinks, in both directions. Sorting descending and getting a screenful of blanks
 * at the top is the single most common complaint about naive table sorting: an absent value is
 * not a large one, and "no due date" is not "due last".
 *
 * Numbers compare numerically and strings compare with `localeCompare` so that accented and
 * non-Latin names order the way a reader of that language expects — `'Ö' < 'P'` in Swedish and
 * `'Ö' > 'Z'` nowhere that matters here, but byte order gets both wrong.
 */
export function isEmptyValue(value: unknown): boolean {
  return value === null || value === undefined || value === '';
}

export function compareValues(a: unknown, b: unknown): number {
  if (isEmptyValue(a) && isEmptyValue(b)) return 0;
  if (isEmptyValue(a)) return 1;
  if (isEmptyValue(b)) return -1;

  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);

  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * Sort rows in memory.
 *
 * Only ever correct when the caller holds the whole set — see the note on `sortMode` above.
 * Returns a new array; mutating the caller's rows would fight React's change detection.
 *
 * `numeric: true` in the comparator means "Batch 2" sorts before "Batch 10", which is what
 * anyone naming batches, sections or question numbers expects and what plain string order
 * famously does not do.
 */
export function sortRows<Row>(
  rows: readonly Row[],
  sort: SortState | null,
  valueOf: (row: Row, columnKey: string) => unknown,
): Row[] {
  if (!sort) return [...rows];
  const factor = sort.direction === 'asc' ? 1 : -1;

  return [...rows].sort((rowA, rowB) => {
    const a = valueOf(rowA, sort.columnKey);
    const b = valueOf(rowB, sort.columnKey);

    /*
     * Emptiness is resolved BEFORE the direction factor is applied, and this is the whole
     * subtlety of the function. Folding it into `compareValues` and then negating for descending
     * inverts the sinking too, so "sort by marks, highest first" leads with every unmarked
     * learner — presenting an absent value as the top result. The first draft of this did
     * exactly that and its own test caught it.
     */
    if (isEmptyValue(a) && isEmptyValue(b)) return 0;
    if (isEmptyValue(a)) return 1;
    if (isEmptyValue(b)) return -1;

    return factor * compareValues(a, b);
  });
}

/**
 * The state of the header "select all" checkbox.
 *
 * Indeterminate is a real third state and not a cosmetic one: with some rows selected, a plain
 * unchecked box invites a click that *selects* everything when the user meant to clear it, and
 * a plain checked box invites the opposite. Only the tri-state answer is honest.
 */
export function headerCheckboxState(
  selected: ReadonlySet<string>,
  pageIds: readonly string[],
): 'checked' | 'indeterminate' | 'unchecked' {
  if (pageIds.length === 0) return 'unchecked';
  const count = pageIds.filter((id) => selected.has(id)).length;
  if (count === 0) return 'unchecked';
  return count === pageIds.length ? 'checked' : 'indeterminate';
}

/**
 * Select or clear every row on the current page.
 *
 * Scoped to the page and never to the whole result set, because the component cannot see rows
 * it has not been given. A "select all 4,312 matching" affordance is a different feature with
 * different server semantics, and quietly implying it here would be a lie about what the next
 * bulk action will touch.
 *
 * Selections on other pages are preserved — someone who ticks three rows, pages forward and
 * uses the header box has not asked to lose the three.
 */
export function toggleAll(selected: ReadonlySet<string>, pageIds: readonly string[]): Set<string> {
  const next = new Set(selected);
  const state = headerCheckboxState(selected, pageIds);
  // Indeterminate resolves to "select the rest", which is the action a partially-filled box
  // most often means — and it is reversible in one further click.
  if (state === 'checked') pageIds.forEach((id) => next.delete(id));
  else pageIds.forEach((id) => next.add(id));
  return next;
}

export function toggleOne(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/**
 * Page numbers to render, with gaps.
 *
 * `1 … 4 5 6 … 20` rather than twenty buttons. Always includes the first and last page: "jump
 * to the end" is the second most common paging action after "next", and without it a reader of
 * a 200-page audit log has to click 199 times or edit the URL.
 */
export function pageWindow(current: number, total: number, span = 1): (number | 'gap')[] {
  if (total <= 1) return [1];
  const pages = new Set<number>([1, total]);
  for (let p = current - span; p <= current + span; p++) {
    if (p >= 1 && p <= total) pages.add(p);
  }

  const sorted = [...pages].sort((a, b) => a - b);
  const out: (number | 'gap')[] = [];
  let previous = 0;
  for (const page of sorted) {
    // A gap standing in for exactly one page is silly — show the page instead.
    if (previous && page - previous > 1) out.push(page - previous === 2 ? page - 1 : 'gap');
    out.push(page);
    previous = page;
  }
  return out;
}
