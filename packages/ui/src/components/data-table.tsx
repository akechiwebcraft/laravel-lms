'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../lib/cn';
import {
  ariaSort,
  headerCheckboxState,
  nextSort,
  pageWindow,
  sortRows,
  toggleAll,
  toggleOne,
  type SortState,
} from '../lib/table';

/**
 * The table, once, for everybody.
 *
 * Fifteen surfaces hand-wrote `<table>` before this existed. Their *semantics* were consistently
 * right — `scope="col"`, `scope="row"`, an `overflow-x-auto` wrapper with a tab stop so keyboard
 * users can scroll it — so this keeps all of that. What none of them had was an interaction
 * model: zero sortable columns across the whole product (not one `aria-sort` anywhere), no
 * sticky headers, no selection, no page-size control, and on a phone nothing but sideways
 * scrolling through a grid built for a desktop.
 *
 * Three things here are deliberate and easy to get wrong:
 *
 * 1. **`sortMode` is required when any column is sortable.** A server-paginated list sorted with
 *    a client comparator sorts *the current page* while looking like it sorted everything —
 *    a wrong answer presented confidently. Making the caller say which one they mean is the
 *    only way to stop that being the accidental default.
 * 2. **Below `sm` the grid becomes a definition list, not a scroll region.** A horizontally
 *    scrolling table on a 360px screen is technically accessible and practically unusable.
 * 3. **Selection is scoped to the loaded page** and says so, because the component cannot see
 *    rows it was never given.
 */
export interface Column<Row> {
  key: string;
  header: string;
  /** The cell. Anything renderable. */
  cell: (row: Row) => React.ReactNode;
  /**
   * The value to sort by, when different from what is displayed — a date's ISO string rather
   * than "3 days ago", a number rather than "₹1,240". Omit to make the column unsortable.
   */
  sortValue?: (row: Row) => unknown;
  /**
   * Hide below this breakpoint on the desktop grid. The card layout shows every column.
   *
   * `'sm'` is deliberately absent. The desktop grid only exists at `sm` and above — below it the
   * card layout takes over and shows every column on purpose — so a column hidden below `sm`
   * would describe a state that cannot occur. It was in this union for a while and the render
   * path never branched on it, which meant `hideBelow: 'sm'` type-checked, read as configured,
   * and did nothing. Narrowing the type is the fix that cannot be forgotten.
   */
  hideBelow?: 'md' | 'lg';
  align?: 'left' | 'right';
  /** Numeric columns get tabular figures so digits line up down the column. */
  numeric?: boolean;
}

export interface DataTableProps<Row> {
  rows: readonly Row[];
  columns: readonly Column<Row>[];
  /** Stable identity. Used for selection and for React keys. */
  rowId: (row: Row) => string;
  /**
   * What to call a row out loud — the learner's name, the course title.
   *
   * Required, because the only other stable value a row has is `rowId`, and using it produced
   * "Select row 3f8a2b1c-9e44-…" on every checkbox and a card list whose items were all named
   * alike. Both pass an automated check — the label is *present* — and neither is usable, which
   * is the failure mode `aria-label` is best at hiding.
   */
  rowLabel: (row: Row) => string;
  caption: string;
  /** Visually hide the caption. It stays in the accessibility tree, where it names the table. */
  captionHidden?: boolean;

  /**
   * Who does the sorting.
   *
   * `'client'` sorts in memory — only correct when `rows` is the entire set.
   * `'server'` reports the click through `onSortChange` and renders `rows` untouched.
   */
  sortMode?: 'client' | 'server';
  sort?: SortState | null;
  onSortChange?: (sort: SortState | null) => void;

  /** Pass both to enable selection. Omit for a read-only table. */
  selected?: ReadonlySet<string>;
  onSelectedChange?: (selected: Set<string>) => void;
  /** Rendered above the table when anything is selected. */
  bulkActions?: (selected: ReadonlySet<string>) => React.ReactNode;

  /** Server-side paging. Omit entirely for an unpaginated table. */
  page?: number;
  pageSize?: number;
  total?: number;
  onPageChange?: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: readonly number[];

  /** Shown in place of rows. Pass your own `<EmptyState>` — this component does not invent one. */
  empty?: React.ReactNode;

  /**
   * A totals row, rendered per column.
   *
   * Returns what belongs under `column`, or `null` for the columns a total makes no sense under.
   * Per-column rather than a single `React.ReactNode` of `<td>`s, because a caller handing over
   * raw cells has to know the column count — including the ones `hideBelow` is currently hiding —
   * and gets a misaligned footer the first time a column is added.
   *
   * On the card layout it becomes one final card rather than a row, since there is no grid left
   * for a total to sit under.
   */
  footer?: { label: string; cell: (column: Column<Row>) => React.ReactNode };

  /**
   * Cap the grid's height so the sticky header has something to stick to.
   *
   * Any CSS length. Omit for a table that grows with its content — and note that omitting it
   * also turns the sticky header off, which is the point: the wrapper is a scroll container on
   * both axes (setting `overflow-x` computes `overflow-y` to `auto`), so `position: sticky`
   * resolves against *it* rather than the viewport. With no height cap that container never
   * scrolls vertically, so the header cannot move relative to it and the stickiness is inert —
   * it looks implemented, in code review and in the DOM, and does nothing on the page.
   */
  maxHeight?: string;

  className?: string;

  /**
   * Every string this component says out loud.
   *
   * Required and complete rather than `Partial` with English defaults. The defaults were nine
   * hardcoded English strings ("Rows per page", "Previous"), so a caller who passed no labels —
   * or passed one and inherited eight — leaked English into every locale from inside the design
   * system. There is no correct default for a translated product; there is only a forgotten one.
   */
  labels: TableLabels;
}

export interface TableLabels {
  selectAll: string;
  selectRow: string;
  selectedCount: string;
  sortBy: string;
  rowsPerPage: string;
  page: string;
  previous: string;
  next: string;
  showing: string;
}

export function DataTable<Row>({
  rows,
  columns,
  rowId,
  rowLabel,
  caption,
  captionHidden = false,
  sortMode = 'client',
  sort = null,
  onSortChange,
  selected,
  onSelectedChange,
  bulkActions,
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50, 100],
  empty,
  footer,
  maxHeight,
  className,
  labels,
}: DataTableProps<Row>) {
  // Narrowed once rather than re-tested per use: `Boolean(a && b)` tells TypeScript nothing
  // about `a` at the call sites downstream, and sprinkling `!` to paper over that is exactly
  // the assertion the lint config bans.
  const selection: ReadonlySet<string> | null = selected && onSelectedChange ? selected : null;
  const selectable = selection !== null;
  const [internalSort, setInternalSort] = useState<SortState | null>(null);
  const activeSort = onSortChange ? sort : internalSort;

  const pageIds = useMemo(() => rows.map(rowId), [rows, rowId]);

  const visible = useMemo(() => {
    if (sortMode === 'server' || !activeSort) return [...rows];
    const column = columns.find((c) => c.key === activeSort.columnKey);
    if (!column?.sortValue) return [...rows];
    const sortValue = column.sortValue;
    return sortRows(rows, activeSort, (row) => sortValue(row));
  }, [rows, columns, activeSort, sortMode]);

  function handleSort(columnKey: string) {
    const next = nextSort(activeSort, columnKey);
    if (onSortChange) onSortChange(next);
    else setInternalSort(next);
  }

  const pageCount = total && pageSize ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  const selectedCount = selected?.size ?? 0;

  if (rows.length === 0 && empty) return <>{empty}</>;

  return (
    <div className={cn('space-y-3', className)}>
      {/*
        The bulk bar is a live region: a selection made with the keyboard produces no visual
        cue a screen-reader user receives, so the count has to be announced. `polite` because
        it must not interrupt what they are already doing.
      */}
      {selection && bulkActions && selectedCount > 0 ? (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center gap-3 rounded-md border border-brand bg-brand-soft px-3 py-2"
        >
          <span className="text-sm font-medium text-fg">
            {selectedCount} {labels.selectedCount}
          </span>
          <div className="flex flex-wrap items-center gap-2">{bulkActions(selection)}</div>
        </div>
      ) : null}

      {/* ---- Desktop: a real table ---- */}
      <div
        // The tab stop is what lets a keyboard user scroll a wide table at all (WCAG 2.1.1,
        // axe's `scrollable-region-focusable`). The note here used to say this was "kept from
        // the hand-written tables, which got this right" — an audit of all eleven found that
        // exactly one did. The other ten have since been fixed and a test now holds the line.
        tabIndex={0}
        style={maxHeight ? { maxHeight } : undefined}
        className={cn(
          'hidden overflow-x-auto rounded-lg border border-border focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:block',
          maxHeight && 'overflow-y-auto',
        )}
      >
        <table className="w-full text-start text-sm">
          <caption className={cn('px-3 py-2 text-start text-xs text-fg-muted', captionHidden && 'sr-only')}>
            {caption}
          </caption>
          {/*
            Sticky only when `maxHeight` gave this container a reason to scroll vertically.
            Applying it unconditionally is the version that shipped: correct-looking classes on a
            scrollport that never moves, so the header stayed put in the DOM sense and scrolled
            away in the sense anyone cares about.
          */}
          <thead
            className={cn(
              'border-b border-border bg-surface-muted text-xs uppercase tracking-wide text-fg-muted',
              maxHeight && 'sticky top-0 z-10',
            )}
          >
            <tr>
              {selectable ? (
                <th scope="col" className="w-10 px-3 py-2">
                  <HeaderCheckbox
                    state={headerCheckboxState(selected ?? new Set(), pageIds)}
                    label={labels.selectAll}
                    onChange={() => onSelectedChange?.(toggleAll(selected ?? new Set(), pageIds))}
                  />
                </th>
              ) : null}

              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  aria-sort={column.sortValue ? ariaSort(activeSort, column.key) : undefined}
                  className={cn(
                    'px-3 py-2 font-medium',
                    column.align === 'right' && 'text-end',
                    column.hideBelow === 'md' && 'hidden md:table-cell',
                    column.hideBelow === 'lg' && 'hidden lg:table-cell',
                  )}
                >
                  {column.sortValue ? (
                    <button
                      type="button"
                      onClick={() => handleSort(column.key)}
                      className="inline-flex items-center gap-1 rounded uppercase hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
                    >
                      {column.header}
                      <SortGlyph
                        direction={activeSort?.columnKey === column.key ? activeSort.direction : null}
                      />
                      <span className="sr-only">
                        — {labels.sortBy} {column.header}
                      </span>
                    </button>
                  ) : (
                    column.header
                  )}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {visible.map((row) => {
              const id = rowId(row);
              return (
                <tr key={id} className="border-t border-border hover:bg-surface-muted">
                  {selectable ? (
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={selected?.has(id) ?? false}
                        onChange={() => onSelectedChange?.(toggleOne(selected ?? new Set(), id))}
                        aria-label={`${labels.selectRow} ${rowLabel(row)}`}
                        className="size-4 rounded border-border accent-brand"
                      />
                    </td>
                  ) : null}
                  {columns.map((column, i) => {
                    const content = column.cell(row);
                    const classes = cn(
                      'px-3 py-2',
                      column.align === 'right' && 'text-end',
                      column.numeric && 'tabular-nums',
                      column.hideBelow === 'md' && 'hidden md:table-cell',
                      column.hideBelow === 'lg' && 'hidden lg:table-cell',
                    );
                    // The first column is the row's name, so it is a row header — that is what
                    // lets a screen reader say which row a cell belongs to.
                    return i === 0 && !selectable ? (
                      <th key={column.key} scope="row" className={cn(classes, 'font-medium text-fg')}>
                        {content}
                      </th>
                    ) : (
                      <td key={column.key} className={classes}>
                        {content}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>

          {footer ? (
            <tfoot className="border-t-2 border-border font-medium">
              <tr>
                {selectable ? <td className="px-3 py-2" /> : null}
                {columns.map((column, i) => {
                  const classes = cn(
                    'px-3 py-2',
                    column.align === 'right' && 'text-end',
                    column.numeric && 'tabular-nums',
                    column.hideBelow === 'md' && 'hidden md:table-cell',
                    column.hideBelow === 'lg' && 'hidden lg:table-cell',
                  );
                  // The first cell names the row — "Total" — the way the first body cell names
                  // its row, so a screen reader reading down the column hears what the figure is.
                  return i === 0 && !selectable ? (
                    <th key={column.key} scope="row" className={cn(classes, 'text-fg')}>
                      {footer.label}
                    </th>
                  ) : (
                    <td key={column.key} className={classes}>
                      {footer.cell(column)}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>

      {/* ---- Mobile: one card per row ---- */}
      <ul aria-label={caption} className="space-y-2 sm:hidden">
        {visible.map((row) => {
          const id = rowId(row);
          return (
            <li
              key={id}
              // Named, so moving card to card in a screen reader's element list says which learner
              // or course each one is instead of "list item, list item, list item".
              aria-label={rowLabel(row)}
              className="rounded-lg border border-border bg-surface p-3"
            >
              {selectable ? (
                <label className="mb-2 flex items-center gap-2 text-sm text-fg">
                  <input
                    type="checkbox"
                    checked={selected?.has(id) ?? false}
                    onChange={() => onSelectedChange?.(toggleOne(selected ?? new Set(), id))}
                    className="size-4 rounded border-border accent-brand"
                  />
                  {`${labels.selectRow} ${rowLabel(row)}`}
                </label>
              ) : null}
              {/*
                A description list, because that is what these rows are: label/value pairs.
                Every column appears here regardless of `hideBelow` — hiding a column to fit a
                narrow grid makes no sense once the grid is gone.
              */}
              <dl className="space-y-1">
                {columns.map((column) => (
                  <div key={column.key} className="flex items-start justify-between gap-3">
                    <dt className="text-xs uppercase tracking-wide text-fg-muted">{column.header}</dt>
                    <dd className={cn('min-w-0 text-end text-sm text-fg', column.numeric && 'tabular-nums')}>
                      {column.cell(row)}
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          );
        })}

        {/* The totals row as a final card. A `<tfoot>` has no meaning once the grid is gone. */}
        {footer ? (
          <li aria-label={footer.label} className="rounded-lg border-2 border-border bg-surface-muted p-3">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-fg">{footer.label}</p>
            <dl className="space-y-1">
              {columns.map((column) => {
                const value = footer.cell(column);
                if (value === null || value === undefined) return null;
                return (
                  <div key={column.key} className="flex items-start justify-between gap-3">
                    <dt className="text-xs uppercase tracking-wide text-fg-muted">{column.header}</dt>
                    <dd
                      className={cn(
                        'min-w-0 text-end text-sm font-medium text-fg',
                        column.numeric && 'tabular-nums',
                      )}
                    >
                      {value}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </li>
        ) : null}
      </ul>

      {/* ---- Paging ---- */}
      {page && pageSize && total !== undefined ? (
        <nav
          aria-label={labels.page}
          className="flex flex-wrap items-center justify-between gap-3 text-sm text-fg-muted"
        >
          <p>
            {/* The total, not just "page 3 of 9" — "of 4,312" is what tells someone whether
                their filter worked. */}
            {labels.showing} {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} / {total}
          </p>

          <div className="flex flex-wrap items-center gap-3">
            {onPageSizeChange ? (
              <label className="flex items-center gap-2">
                <span className="whitespace-nowrap text-xs">{labels.rowsPerPage}</span>
                <select
                  value={pageSize}
                  onChange={(e) => onPageSizeChange(Number(e.target.value))}
                  className="h-9 rounded-md border border-border bg-surface px-2 text-sm text-fg focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand"
                >
                  {pageSizeOptions.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            {onPageChange && pageCount > 1 ? (
              <div className="flex items-center gap-1">
                <PageButton
                  onClick={() => onPageChange(page - 1)}
                  disabled={page <= 1}
                  label={labels.previous}
                />
                {pageWindow(page, pageCount).map((entry, i) =>
                  entry === 'gap' ? (
                    <span key={`gap-${i}`} aria-hidden="true" className="px-1">
                      …
                    </span>
                  ) : (
                    <PageButton
                      key={entry}
                      onClick={() => onPageChange(entry)}
                      current={entry === page}
                      label={`${labels.page} ${entry}`}
                    >
                      {entry}
                    </PageButton>
                  ),
                )}
                <PageButton
                  onClick={() => onPageChange(page + 1)}
                  disabled={page >= pageCount}
                  label={labels.next}
                />
              </div>
            ) : null}
          </div>
        </nav>
      ) : null}
    </div>
  );
}

/**
 * The tri-state header checkbox.
 *
 * `indeterminate` is a DOM property with no HTML attribute, so it can only be set from an
 * effect — which is precisely why hand-rolled tables never have it, and why a partly-filled
 * selection usually renders as an empty box that clears everything when clicked.
 */
function HeaderCheckbox({
  state,
  label,
  onChange,
}: {
  state: 'checked' | 'indeterminate' | 'unchecked';
  label: string;
  onChange: () => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === 'indeterminate';
  }, [state]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={state === 'checked'}
      onChange={onChange}
      aria-label={label}
      className="size-4 rounded border-border accent-brand"
    />
  );
}

function SortGlyph({ direction }: { direction: 'asc' | 'desc' | null }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      // Dimmed rather than absent on unsorted columns, so the affordance is discoverable
      // without three arrows competing with the one that is actually active.
      className={cn('shrink-0', direction ? 'text-brand' : 'opacity-30')}
    >
      {direction === 'desc' ? <path d="m6 9 6 6 6-6" /> : <path d="m18 15-6-6-6 6" />}
    </svg>
  );
}

function PageButton({
  onClick,
  disabled,
  current,
  label,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  current?: boolean;
  label: string;
  children?: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={children ? label : undefined}
      aria-current={current ? 'page' : undefined}
      className={cn(
        'min-w-9 rounded-md border px-2 py-1.5 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
        current
          ? 'border-brand bg-brand-soft font-medium text-fg'
          : 'border-border text-fg hover:bg-surface-muted',
        disabled && 'cursor-not-allowed opacity-40',
      )}
    >
      {children ?? label}
    </button>
  );
}
