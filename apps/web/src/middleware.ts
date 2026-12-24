import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { apiClient } from './lib/server/api-client';
import {
  SESSION_COOKIE,
  cookieOptions,
  isAccessTokenExpiring,
  parseSession,
  serializeSession,
  sessionEndReason,
  shouldBumpLastSeen,
  type SessionPayload,
} from './lib/server/session-codec';

/**
 * Auth edge for the app.
 *
 * 1. No session cookie on a protected route → send to /login.
 * 2. Session present but the access token is (nearly) expired → refresh it here and
 *    swap the cookie, so the server components that render next see a valid token.
 * 3. Refresh fails → the session is dead; clear it and send to /login.
 *
 * Keeping refresh in middleware is what lets server components stay simple: by the time
 * a layout calls the API, the token is already fresh.
 */
export async function middleware(req: NextRequest) {
  const session = parseSession(req.cookies.get(SESSION_COOKIE)?.value);
  const loginUrl = new URL('/login', req.url);

  if (!session) {
    return NextResponse.redirect(loginUrl);
  }

  const now = Math.floor(Date.now() / 1000);

  /*
   * Idle and absolute limits, checked before anything else.
   *
   * This has to come before the refresh: refreshing first would mint a fresh access token for a
   * session that has just been declared over, which is precisely backwards. The refresh loop is
   * also *why* the limits are needed — without them a tab left open renews itself forever, so
   * "session expiry" existed on paper and never once happened in practice.
   */
  const ended = sessionEndReason(session, now);
  if (ended) {
    loginUrl.searchParams.set('reason', ended);
    return endSession(loginUrl);
  }

  /*
   * Prefetches do not count as activity.
   *
   * Next prefetches sidebar routes on hover, and this app warms them deliberately
   * (`components/layout/sidebar.tsx`). Treating those as user activity would let a page sitting
   * untouched under a stationary cursor renew its own idle clock — the timeout would be defeated
   * by the mouse never moving, which is the exact opposite of what it measures.
   */
  const isPrefetch =
    req.headers.get('next-router-prefetch') === '1' || req.headers.get('purpose') === 'prefetch';

  const touched: SessionPayload = {
    ...session,
    startedAt: session.startedAt ?? now,
    lastSeenAt: isPrefetch ? (session.lastSeenAt ?? now) : now,
  };

  const needsRefresh = isAccessTokenExpiring(session.accessToken, now);
  const needsBump = !isPrefetch && (shouldBumpLastSeen(session, now) || session.startedAt === undefined);

  // Nothing to write: the overwhelmingly common case, and worth keeping free of a Set-Cookie.
  if (!needsRefresh && !needsBump) return NextResponse.next();

  if (!needsRefresh) {
    return withSession(req, touched);
  }

  try {
    const pair = await apiClient.refresh(session.refreshToken);
    // The refreshed pair replaces the tokens; the clocks carry over, because a token refresh is
    // machinery and not a sign of life — that distinction is the whole point of the idle limit.
    return withSession(req, { ...touched, ...pair });
  } catch {
    return endSession(loginUrl);
  }
}

/**
 * Continue the request with an updated session cookie.
 *
 * Both cookie jars are written: the *request* one so this render's server components see the new
 * value, and the *response* one so the browser stores it. Setting only the response cookie is a
 * subtle and long-lived bug — everything works on the next navigation and nothing works on this one.
 */
function withSession(req: NextRequest, payload: SessionPayload): NextResponse {
  const value = serializeSession(payload);
  req.cookies.set(SESSION_COOKIE, value);
  const res = NextResponse.next({ request: { headers: req.headers } });
  res.cookies.set(SESSION_COOKIE, value, cookieOptions);
  return res;
}

function endSession(loginUrl: URL): NextResponse {
  const res = NextResponse.redirect(loginUrl);
  res.cookies.set(SESSION_COOKIE, '', { ...cookieOptions, maxAge: 0 });
  return res;
}

/**
 * Run on everything except the auth pages, the BFF API routes (which manage their own
 * session), Next internals and static assets. The matcher, not per-request code, is what
 * keeps /login and /signup reachable while unauthenticated.
 */
export const config = {
  // `verify` is the certificate check (E17): the one page in the product meant to be opened by
  // someone with no account at all — an employer holding a code — so it sits outside the edge
  // like /login does, rather than being reachable only after signing in.
  //
  // `s` is the institutes' public websites (E21). Redirecting a visitor from a school's home page
  // to our login form would be absurd, and the pages read only what the API's public routes serve
  // — which is only what the institute has published on a site it has put online.
  //
  // `status` is the status page (E23), and it is here for a blunter reason: the people who most
  // need to know whether the service is up are the ones who cannot sign in to ask. A status page
  // behind a login is not a status page. (The Playwright suite caught this being missing.)
  // `offline` joins the exclusions for the same reason `status` did (E28): it is served from the
  // service worker's cache when there is no network, so a redirect to a sign-in page it also
  // cannot reach would be the one page guaranteed not to load.
  //
  // `product|solutions|pricing|contact` are the commercial website (`app/(site)`), and
  // `robots.txt|sitemap.xml` are what a crawler asks for before any of it. None of them read a
  // session, so a session edge in front of them can only ever turn a visitor away.
  //
  // The home page of that site — the bare domain — is excluded by the trailing `.+` rather than by
  // a name, because there is no name to exclude: after the leading `/` there is nothing left to
  // match. `.*` matched that empty remainder, which is precisely why the front door of the product
  // used to be a password prompt. `.+` is the whole fix, and it changes nothing else: the two
  // differ only on the empty string.
  matcher: [
    '/((?!product|solutions|pricing|contact|robots.txt|sitemap.xml|login|logout|signup|forgot-password|reset-password|invite|verify-email|verify|status|offline|s/|api|_next/static|_next/image|favicon.ico|manifest.webmanifest|.*\\.).+)',
  ],
};
