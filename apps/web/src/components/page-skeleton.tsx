import { Skeleton } from '@akechi/ui';

/**
 * The shape a page wears while its server component is still resolving.
 *
 * This exists because the App Router will not repaint anything at all until the new
 * segment's RSC payload arrives. With no `loading.tsx` in the tree — which was the state of
 * all 78 pages — a click produced no visible change whatsoever for as long as the render
 * took, so people clicked the same tab three or four times, each click cancelling and
 * restarting the navigation and making the wait longer. The skeleton is not decoration; it
 * is the signal that the click registered.
 *
 * `aria-busy` + a polite live region carry the same message to a screen reader, which
 * otherwise gets even less than a sighted user does: silence. Skeleton bars themselves are
 * `aria-hidden` (see @akechi/ui), so without this there would be nothing to announce.
 */
/**
 * Which shape to wear.
 *
 * One generic list skeleton stood in for every page, which meant the skeleton actively
 * mis-described the course player, the gradebook grid and the dashboard — and a skeleton that
 * predicts the wrong layout is worse than none, because the content then arrives by *replacing*
 * something rather than filling it in, which reads as a second load.
 *
 * A variant rather than sixty bespoke files: the shapes repeat, and sixty copies drift.
 */
export type SkeletonVariant = 'list' | 'detail' | 'grid' | 'dashboard' | 'player';

export function PageSkeleton({ label, variant = 'list' }: { label: string; variant?: SkeletonVariant }) {
  return (
    <div aria-busy="true" className="space-y-6">
      <span role="status" aria-live="polite" className="sr-only">
        {label}
      </span>

      {/* Page heading + primary action — every variant has one. */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Skeleton className="h-7 w-52" />
        <Skeleton className="h-9 w-28" />
      </div>

      {variant === 'list' ? <ListShape /> : null}
      {variant === 'detail' ? <DetailShape /> : null}
      {variant === 'grid' ? <GridShape /> : null}
      {variant === 'dashboard' ? <DashboardShape /> : null}
      {variant === 'player' ? <PlayerShape /> : null}
    </div>
  );
}

function ListShape() {
  return (
    <>
      {/* Filter/toolbar row */}
      <div className="flex flex-wrap gap-2">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-9 w-32" />
      </div>

      {/*
        Rows, not a spinner. A spinner says "wait"; a row skeleton also says roughly what is
        about to arrive, which makes the same wait feel shorter and stops the layout jumping
        when the real content lands.
      */}
      <div className="space-y-2 rounded-lg border border-border p-4">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 py-2">
            <Skeleton className="h-4 w-4 shrink-0 rounded-full" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="hidden h-4 w-32 sm:block" />
            <Skeleton className="hidden h-4 w-20 md:block" />
          </div>
        ))}
      </div>
    </>
  );
}

/** A record with a summary block and stacked panels — course detail, a person, a lead. */
function DetailShape() {
  return (
    <>
      <div className="space-y-3 rounded-lg border border-border p-5">
        <Skeleton className="h-5 w-2/3" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
        <div className="flex gap-2 pt-1">
          <Skeleton className="h-6 w-20" />
          <Skeleton className="h-6 w-24" />
        </div>
      </div>
      {Array.from({ length: 2 }, (_, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-border p-5">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
        </div>
      ))}
    </>
  );
}

/** Cards — the catalogue, the marketplace. */
function GridShape() {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-border p-4">
          <Skeleton className="h-4 w-3/4" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}

/** A stat row over panels — what `/dashboard` actually renders. */
function DashboardShape() {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="space-y-2 rounded-lg border border-border p-4">
            <Skeleton className="h-3 w-24" />
            <Skeleton className="h-7 w-16" />
          </div>
        ))}
      </div>
      {Array.from({ length: 2 }, (_, i) => (
        <div key={i} className="space-y-2 rounded-lg border border-border p-4">
          <Skeleton className="h-4 w-32" />
          {Array.from({ length: 3 }, (_, row) => (
            <div key={row} className="flex items-center gap-3 py-1.5">
              <Skeleton className="h-4 w-4 shrink-0 rounded-full" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-4 w-16" />
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

/** Progress bar over a nested outline — the course player. */
function PlayerShape() {
  return (
    <>
      <Skeleton className="h-2 w-full rounded-full" />
      {Array.from({ length: 3 }, (_, module) => (
        <div key={module} className="rounded-lg border border-border">
          <div className="border-b border-border px-4 py-2.5">
            <Skeleton className="h-4 w-40" />
          </div>
          <div className="space-y-2 px-4 py-3">
            {Array.from({ length: 3 }, (_, lesson) => (
              <div key={lesson} className="flex items-center gap-2 py-1.5">
                <Skeleton className="h-4 w-4 shrink-0 rounded-full" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-7 w-24 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
