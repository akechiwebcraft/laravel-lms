/**
 * Turning an audit entry's `before`/`after` JSONB into something a person can read.
 *
 * Pure, and unit-tested, because the interesting cases are all edge cases: a create has no
 * before, a delete has no after, and the values are `unknown` — they come out of JSONB, so
 * anything that assumes an object shape will meet a string or a null eventually.
 */

export interface FieldChange {
  field: string;
  before: string | null;
  after: string | null;
  kind: 'added' | 'removed' | 'changed';
}

const MAX_VALUE_LENGTH = 200;

/** Render any JSON value as one line, truncated. `null` is a value; absent is not. */
export function formatValue(value: unknown): string | null {
  if (value === undefined) return null;
  if (value === null) return 'null';
  if (typeof value === 'string') return truncate(value);
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return truncate(JSON.stringify(value));
  } catch {
    // Circular structures cannot come out of JSONB, but this runs on `unknown`.
    return '[unreadable]';
  }
}

function truncate(value: string): string {
  return value.length > MAX_VALUE_LENGTH ? `${value.slice(0, MAX_VALUE_LENGTH)}…` : value;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Field-level changes between two snapshots.
 *
 * Fields are compared by their rendered form rather than by reference: JSONB round-trips
 * objects with keys in whatever order Postgres chose, so `{a:1,b:2}` and `{b:2,a:1}` are the
 * same value and must not read as a change. (The same property the audit hash chain needs —
 * see the canonical-stringify fix in `audit.service.ts`.)
 */
export function diffSnapshots(before: unknown, after: unknown): FieldChange[] {
  const from = asRecord(before);
  const to = asRecord(after);

  // Not object-shaped on either side: nothing field-level to say. The raw values are still
  // rendered by the caller.
  if (!from && !to) return [];

  const fields = [...new Set([...Object.keys(from ?? {}), ...Object.keys(to ?? {})])].sort();

  const changes: FieldChange[] = [];
  for (const field of fields) {
    const beforeValue = from ? formatValue(from[field]) : null;
    const afterValue = to ? formatValue(to[field]) : null;
    if (beforeValue === afterValue) continue;

    changes.push({
      field,
      before: beforeValue,
      after: afterValue,
      kind: beforeValue === null ? 'added' : afterValue === null ? 'removed' : 'changed',
    });
  }
  return changes;
}

/**
 * `course.published` → `Course published`. Actions are dot-separated domain event names; this
 * is display only and never round-trips back into a filter.
 */
export function formatAction(action: string): string {
  const words = action.split('.').join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}
