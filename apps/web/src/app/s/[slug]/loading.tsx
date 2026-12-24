import { Skeleton } from '@akechi/ui';

/**
 * The public site has no session and no message catalog of its own beyond the chrome, and
 * it is the surface most likely to be hit on a slow connection by someone who has never
 * seen the product. It gets a boundary too.
 */
export default function PublicSiteLoading() {
  return (
    <div aria-busy="true" className="space-y-4">
      {/* Deliberately English and not translated: the visible text here is a screen-reader
          label only, and the public layout resolves its locale from the published site
          rather than from a session. */}
      <span role="status" aria-live="polite" className="sr-only">
        Loading…
      </span>
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-4/5" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}
