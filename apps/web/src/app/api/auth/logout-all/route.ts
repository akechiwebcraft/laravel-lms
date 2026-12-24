import { NextResponse } from 'next/server';
import { apiClient } from '../../../../lib/server/api-client';
import { clearSessionCookie, readSession } from '../../../../lib/server/session';

/**
 * Sign out of every device, including this one.
 *
 * This cannot go through the account proxy: revoking every session necessarily kills the
 * one this browser holds, so the cookie has to be cleared in the same response or the user
 * is left looking signed in with a session the API has already thrown away. Same
 * best-effort ordering as `/api/auth/logout` — a failed server revoke never leaves the
 * browser thinking it still has a session.
 */
export async function POST() {
  const session = await readSession();
  if (session) {
    try {
      await apiClient.logoutAll(session.accessToken);
    } catch {
      /* revoke is best-effort; the cookie is cleared regardless */
    }
  }
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
