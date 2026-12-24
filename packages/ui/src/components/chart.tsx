'use client';

import { useId, useState } from 'react';
import { cn } from '../lib/cn';
import { donutSegments, linePath, niceScale, scaleValue, thinLabels, type Point } from '../lib/chart';

/**
 * The chart set: bar, line, donut.
 *
 * Inline SVG with no runtime dependency, for the same reason `icon.tsx` inlines Lucide geometry
 * rather than importing a package — 40–100kB of charting library for a handful of shapes needed
 * in six places is not a trade this codebase makes (rule 13). Geometry and scales live in
 * `lib/chart.ts` with their own tests.
 *
 * **Every chart ships its data as a table.** Not as a nicety — a chart is a non-text
 * representation of information, and WCAG 1.1.1 wants a text alternative that conveys the same
 * thing. A summary sentence in an `aria-label` says "enrolments over twelve months"; it does not
 * say what the numbers were. The toggle exposes the same table to everyone, which also happens
 * to be what anyone who actually wants to read a value off a chart is looking for.
 *
 * **Colour is never the only channel.** Series are labelled directly where they can be, and the
 * donut's legend carries value and percentage as text — a pie chart distinguished only by hue is
 * unreadable to roughly one man in twelve and to anyone printing it.
 */

export interface ChartProps {
  /** What the chart is about. Rendered as the visible heading and names the figure. */
  title: string;
  data: readonly Point[];
  /** Formats a value for the axis, the tooltip and the table. Defaults to a plain number. */
  format?: (value: number) => string;
  /** Shown in place of the chart when `data` is empty. */
  empty?: React.ReactNode;
  className?: string;
  labels?: Partial<ChartLabels>;
}

export interface ChartLabels {
  showTable: string;
  showChart: string;
  category: string;
  value: string;
  share: string;
}

const DEFAULT_LABELS: ChartLabels = {
  showTable: 'View as table',
  showChart: 'View as chart',
  category: 'Category',
  value: 'Value',
  share: 'Share',
};

/**
 * The shell every chart sits in: heading, the chart-or-table toggle, and the table itself.
 *
 * Written once here so no individual chart can be shipped without its text alternative — the
 * same reasoning as `EmptyState.action` being a required prop. Making the correct thing
 * structural beats remembering to do it.
 */
function ChartFrame({
  title,
  data,
  format,
  labels,
  className,
  showShare = false,
  children,
}: ChartProps & {
  labels: ChartLabels;
  format: (v: number) => string;
  showShare?: boolean;
  children: React.ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  const titleId = useId();
  const total = data.reduce((sum, p) => sum + Math.max(0, p.value), 0);

  return (
    <figure className={cn('rounded-lg border border-border bg-surface p-4', className)}>
      <figcaption className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 id={titleId} className="text-sm font-semibold text-fg">
          {title}
        </h3>
        <button
          type="button"
          onClick={() => setAsTable((v) => !v)}
          aria-expanded={asTable}
          className="rounded text-xs font-medium text-brand hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
        >
          {asTable ? labels.showChart : labels.showTable}
        </button>
      </figcaption>

      {asTable ? (
        <div className="overflow-x-auto">
          <table className="w-full text-start text-sm">
            <thead className="border-b border-border text-xs uppercase tracking-wide text-fg-muted">
              <tr>
                <th scope="col" className="py-1.5">
                  {labels.category}
                </th>
                <th scope="col" className="py-1.5 text-end">
                  {labels.value}
                </th>
                {showShare ? (
                  <th scope="col" className="py-1.5 text-end">
                    {labels.share}
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {data.map((point) => (
                <tr key={point.label} className="border-b border-border last:border-0">
                  <th scope="row" className="py-1.5 font-normal text-fg">
                    {point.label}
                  </th>
                  <td className="py-1.5 text-end tabular-nums text-fg">{format(point.value)}</td>
                  {showShare ? (
                    <td className="py-1.5 text-end tabular-nums text-fg-muted">
                      {total > 0 ? `${Math.round((point.value / total) * 100)}%` : '—'}
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        children
      )}
    </figure>
  );
}

/** Vertical bars. The right default for comparing categories. */
export function BarChart(props: ChartProps) {
  const labels = { ...DEFAULT_LABELS, ...props.labels };
  const format = props.format ?? String;
  const { data, empty } = props;

  if (data.length === 0 && empty) return <>{empty}</>;

  const { max, ticks } = niceScale(Math.max(...data.map((d) => d.value), 0));

  return (
    <ChartFrame {...props} labels={labels} format={format}>
      <div className="flex gap-2">
        {/* Axis labels are real text, not SVG <text>: they stay selectable, they scale with the
            user's font size, and they never need a font shipped into the SVG. */}
        <ul
          aria-hidden="true"
          className="flex flex-col-reverse justify-between text-xs tabular-nums text-fg-muted"
        >
          {ticks.map((tick) => (
            <li key={tick}>{format(tick)}</li>
          ))}
        </ul>

        <div className="min-w-0 flex-1">
          <div className="flex h-40 items-end gap-1 border-b border-s border-border ps-1">
            {data.map((point) => (
              <div
                key={point.label}
                className="group relative flex min-w-0 flex-1 justify-center"
                style={{ height: '100%' }}
              >
                <div
                  className="w-full self-end rounded-t bg-brand transition-[height] motion-reduce:transition-none"
                  style={{ height: `${scaleValue(point.value, max) * 100}%` }}
                />
                {/*
                  A native `title` rather than a hover card: it works on keyboard focus, it is
                  announced, it needs no positioning logic, and it cannot escape the viewport —
                  four problems a custom tooltip would have to solve to be no better.
                */}
                <span className="absolute inset-0" title={`${point.label}: ${format(point.value)}`} />
              </div>
            ))}
          </div>

          <ul aria-hidden="true" className="mt-1 flex gap-1 ps-1 text-xs text-fg-muted">
            {thinLabels(data).map((point, i) => (
              <li key={i} className="min-w-0 flex-1 truncate text-center">
                {point?.label ?? ''}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </ChartFrame>
  );
}

/** A trend over time. */
export function LineChart(props: ChartProps) {
  const labels = { ...DEFAULT_LABELS, ...props.labels };
  const format = props.format ?? String;
  const { data, empty } = props;

  if (data.length === 0 && empty) return <>{empty}</>;

  const { max, ticks } = niceScale(Math.max(...data.map((d) => d.value), 0));

  return (
    <ChartFrame {...props} labels={labels} format={format}>
      <div className="flex gap-2">
        <ul
          aria-hidden="true"
          className="flex flex-col-reverse justify-between text-xs tabular-nums text-fg-muted"
        >
          {ticks.map((tick) => (
            <li key={tick}>{format(tick)}</li>
          ))}
        </ul>

        <div className="min-w-0 flex-1">
          {/*
            `preserveAspectRatio="none"` with a 0–100 viewBox makes this responsive with no
            measurement at all — no ResizeObserver, no layout effect — which is what lets it
            render correctly on the server, where most of these charts live.

            `vectorEffect="non-scaling-stroke"` stops the non-uniform scale stretching the line
            into a wedge, which is what makes this technique usually look wrong.
          */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
            className="h-40 w-full border-b border-s border-border"
          >
            <path
              d={linePath(data, max)}
              fill="none"
              stroke="var(--brand-500)"
              strokeWidth={2}
              vectorEffect="non-scaling-stroke"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          </svg>

          <ul aria-hidden="true" className="mt-1 flex text-xs text-fg-muted">
            {thinLabels(data).map((point, i) => (
              <li key={i} className="min-w-0 flex-1 truncate text-center">
                {point?.label ?? ''}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </ChartFrame>
  );
}

/**
 * Composition of a whole — a funnel's outcomes, a payment-status split.
 *
 * Five colours, from the brand and accent tokens rather than a hardcoded palette, so per-tenant
 * branding reaches the chart like it reaches everything else. Beyond five the legend is doing
 * the work anyway and a bar chart is the better answer.
 */
const DONUT_COLOURS = [
  'var(--brand-500)',
  'var(--accent-500)',
  'var(--brand-600)',
  'var(--warning)',
  'var(--text-muted)',
];

export function DonutChart(props: ChartProps) {
  const labels = { ...DEFAULT_LABELS, ...props.labels };
  const format = props.format ?? String;
  const { data, empty } = props;

  if (data.length === 0 && empty) return <>{empty}</>;

  const segments = donutSegments(data);
  const total = data.reduce((sum, p) => sum + Math.max(0, p.value), 0);

  return (
    <ChartFrame {...props} labels={labels} format={format} showShare>
      <div className="flex flex-wrap items-center gap-6">
        <svg viewBox="0 0 42 42" aria-hidden="true" className="size-32 shrink-0 -rotate-90">
          <circle cx="21" cy="21" r="15.915" fill="none" stroke="var(--surface-muted)" strokeWidth="5" />
          {segments.map((segment, i) => (
            <circle
              key={segment.label}
              cx="21"
              cy="21"
              r="15.915"
              fill="none"
              stroke={DONUT_COLOURS[i % DONUT_COLOURS.length]}
              strokeWidth="5"
              // Circumference is normalised to 100 by r = 15.915, so a percentage IS the dash
              // length — no arithmetic, and no rounding drift accumulating round the ring.
              strokeDasharray={`${segment.percent} ${100 - segment.percent}`}
              strokeDashoffset={-segment.offset}
            />
          ))}
        </svg>

        {/*
          The legend carries the value and the share as text. A donut whose slices are told
          apart only by hue is unreadable to roughly one man in twelve, and to anyone who
          prints it.
        */}
        <ul className="min-w-0 flex-1 space-y-1.5">
          {segments.map((segment, i) => (
            <li key={segment.label} className="flex items-center gap-2 text-sm">
              <span
                aria-hidden="true"
                className="size-3 shrink-0 rounded-sm"
                style={{ background: DONUT_COLOURS[i % DONUT_COLOURS.length] }}
              />
              <span className="min-w-0 flex-1 truncate text-fg">{segment.label}</span>
              <span className="tabular-nums text-fg">{format(segment.value)}</span>
              <span className="w-10 text-end tabular-nums text-fg-muted">
                {Math.round((segment.value / (total || 1)) * 100)}%
              </span>
            </li>
          ))}
        </ul>
      </div>
    </ChartFrame>
  );
}

/**
 * A single metric's shape over time, inline and unlabelled.
 *
 * The one chart with no table toggle, deliberately: it belongs beside a number that already
 * states the current value, and it carries a text summary instead. A toggle on something this
 * small would be larger than the chart.
 */
export function Sparkline({
  data,
  label,
  className,
}: {
  data: readonly Point[];
  /** Describes the trend in words — this is the text alternative. */
  label: string;
  className?: string;
}) {
  if (data.length === 0) return null;
  const max = Math.max(...data.map((d) => d.value), 0);

  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
      className={cn('h-8 w-24', className)}
    >
      <path
        d={linePath(data, niceScale(max).max)}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
