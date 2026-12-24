import Link from 'next/link';
import type { Route } from 'next';

/**
 * `next/link` behind a plain-string `href`.
 *
 * `experimental.typedRoutes` brands `href` as `Route` rather than `string`, which is a real
 * safety win everywhere in this app — a typo in a route literal is a build error. It also means
 * `next/link` cannot be handed directly to a component from `@akechi/ui`, because that package
 * has no idea Next exists and types its link slot as taking a `string`.
 *
 * So the cast lives here, once, instead of at every call site. This is the only place in the app
 * where a route string is asserted rather than checked, and it is narrow on purpose: the strings
 * reaching it come from breadcrumb trails built out of the nav registry and from ids the server
 * just returned, not from user input.
 */
export function RouteLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link href={href as Route} className={className}>
      {children}
    </Link>
  );
}
