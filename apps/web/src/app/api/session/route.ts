import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { clearSessionCookie, readSession, writeSessionCookie } from '../../../lib/server/session';

/**
 * BFF session endpoint.
 *
 * The browser calls this (same-origin, cookie-authenticated) to get the current user's
 * profile + grant list. Reads the httpOnly session cookie, calls the API, and — if the
 * access token has expired — refreshes once, persists the new pair, and retries. Tokens
 * never reach client JS (CLAUDE.md rule 4).
 */
export async function GET() {
  const session = await readSession();
  if (!session) {
    return NextResponse.json({ authenticated: false, user: null, permissions: [], permissionVersion: 0 });
  }

  try {
    const me = await apiClient.me(session.accessToken);
    return NextResponse.json({ authenticated: true, ...me });
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 401) {
      return NextResponse.json({ error: 'Session lookup failed' }, { status: 502 });
    }
  }

  // Access token expired — refresh once and retry.
  try {
    const pair = await apiClient.refresh(session.refreshToken);
    const me = await apiClient.me(pair.accessToken);
    const res = NextResponse.json({ authenticated: true, ...me });
    // `startedAt` carried through: refreshing a token is machinery, not a new sign-in, and
    // letting it restart the absolute cap would make that cap unreachable in any active session.
    writeSessionCookie(res, { ...pair, tenantId: session.tenantId, startedAt: session.startedAt });
    return res;
  } catch {
    const res = NextResponse.json({
      authenticated: false,
      user: null,
      permissions: [],
      permissionVersion: 0,
    });
    clearSessionCookie(res);
    return res;
  }
}
