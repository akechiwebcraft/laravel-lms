/**
 * Deterministic date formatting for SSR + hydration.
 *
 * `new Date(x).toLocaleDateString()` uses the runtime's own locale AND timezone, so the server
 * (Node, often UTC) and the browser (the viewer's timezone) can format the same instant as
 * different day strings. React then sees a hydration mismatch, regenerates that subtree, and —
 * crucially — can drop the event handlers on sibling elements during the regeneration window,
 * so a button next to the date silently stops responding. That is a real bug, not cosmetic.
 *
 * Pinning both locale and timeZone makes the output identical on both sides. Asia/Kolkata is
 * the product's default tenant timezone (see the Tenant model); revisit if per-tenant timezone
 * display is added.
 */
const DATE_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

export function formatDate(value: string | number | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return DATE_FMT.format(date);
}

/**
 * Same pinned locale + timezone as `formatDate`, with the time of day — for records where several
 * can land on the same day (e.g. course version snapshots) and the day alone would not tell them
 * apart. Deterministic across SSR/hydration for the same reason.
 */
const DATE_TIME_FMT = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDateTime(value: string | number | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return DATE_TIME_FMT.format(date);
}
