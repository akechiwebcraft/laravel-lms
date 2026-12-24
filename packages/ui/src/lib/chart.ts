/**
 * Chart geometry, as pure functions.
 *
 * There was not a single chart anywhere in this product — no charting library, and two matches
 * for `<svg` in the whole web app, both in comments explaining why something was *not* drawn.
 * Every analytics surface (`/reports`, `/finance/reports`, `/admin/platform`, item analysis,
 * risk, CRM) was a table plus a CSV link.
 *
 * These are inline SVG with no runtime dependency, for the reason `icon.tsx` inlines Lucide
 * geometry: a charting library is 40–100kB for a handful of shapes this product needs in six
 * places (CLAUDE.md rule 13). The maths lives here so it can be tested without a renderer.
 *
 * The axis-tick algorithm is the part worth having tests for. A "nice" scale — ticks at 1, 2,
 * 2.5 or 5 times a power of ten — is what makes an axis readable; ticks at 0, 137, 274 are
 * arithmetically correct and useless to a human.
 */

export interface Point {
  label: string;
  value: number;
}

/**
 * Round a range up to a readable maximum and produce its ticks.
 *
 * Always includes zero. A bar chart whose axis starts at 90 exaggerates a 2% difference into a
 * visual doubling — the most common way a truthful number becomes a misleading picture, and one
 * this product's honest-data culture (rule 16) should not commit in a chart having refused to
 * commit it in a table.
 */
export function niceScale(max: number, tickCount = 4): { max: number; ticks: number[] } {
  if (!Number.isFinite(max) || max <= 0) return { max: 1, ticks: [0, 1] };

  const rawStep = max / tickCount;
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const normalised = rawStep / magnitude;

  // The 1 / 2 / 2.5 / 5 / 10 ladder is what makes ticks land on numbers people read easily.
  const niceStep =
    (normalised <= 1 ? 1 : normalised <= 2 ? 2 : normalised <= 2.5 ? 2.5 : normalised <= 5 ? 5 : 10) *
    magnitude;

  const niceMax = Math.ceil(max / niceStep) * niceStep;
  const ticks: number[] = [];
  for (let t = 0; t <= niceMax + niceStep / 2; t += niceStep) {
    // Floating-point accumulation puts 0.30000000000000004 on an axis otherwise.
    ticks.push(Number(t.toPrecision(12)));
  }
  return { max: niceMax, ticks };
}

/** Fraction of the plot height a value occupies, clamped to [0, 1]. */
export function scaleValue(value: number, max: number): number {
  if (max <= 0) return 0;
  return Math.min(1, Math.max(0, value / max));
}

/**
 * An SVG polyline through the points, in a 0–100 × 0–100 viewBox.
 *
 * A `viewBox` with `preserveAspectRatio="none"` is what makes the chart responsive without
 * measuring the DOM — no ResizeObserver, no layout effect, and it renders correctly on the
 * server, which matters because most of these charts sit inside server components.
 */
export function linePath(points: readonly Point[], max: number): string {
  if (points.length === 0) return '';
  if (points.length === 1)
    return `M 0 ${100 - scaleValue(points[0]?.value ?? 0, max) * 100} L 100 ${100 - scaleValue(points[0]?.value ?? 0, max) * 100}`;

  return points
    .map((point, i) => {
      const x = (i / (points.length - 1)) * 100;
      const y = 100 - scaleValue(point.value, max) * 100;
      return `${i === 0 ? 'M' : 'L'} ${round(x)} ${round(y)}`;
    })
    .join(' ');
}

/**
 * Arc segments for a donut, as stroke-dasharray offsets on a circle.
 *
 * Dasharray rather than path arcs because it degrades honestly: a single segment of 100% draws
 * a complete ring, where the arc form needs a special case for it (an arc from a point back to
 * itself renders as nothing).
 */
export interface DonutSegment extends Point {
  /** Percentage of the circumference this segment covers. */
  percent: number;
  /** Where it starts, as a percentage of the circumference. */
  offset: number;
}

export function donutSegments(points: readonly Point[]): DonutSegment[] {
  const total = points.reduce((sum, p) => sum + Math.max(0, p.value), 0);
  if (total <= 0) return [];

  let offset = 0;
  return points
    .filter((p) => p.value > 0)
    .map((p) => {
      const percent = (p.value / total) * 100;
      const segment = { ...p, percent: round(percent), offset: round(offset) };
      offset += percent;
      return segment;
    });
}

/**
 * Which labels to draw on a category axis.
 *
 * With more categories than fit, drawing every label produces overlapping mush. Thinning to
 * every nth keeps the axis readable, and the full set is always available in the table fallback
 * that accompanies every chart — so nothing is lost, only decluttered.
 */
export function thinLabels<T>(items: readonly T[], maxLabels = 8): (T | null)[] {
  if (items.length <= maxLabels) return [...items];
  const step = Math.ceil(items.length / maxLabels);
  return items.map((item, i) => (i % step === 0 || i === items.length - 1 ? item : null));
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
