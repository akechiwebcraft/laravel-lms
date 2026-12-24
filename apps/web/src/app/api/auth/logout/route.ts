import { NextResponse } from 'next/server';
import { apiClient } from '../../../../lib/server/api-client';
import { clearSessionCookie, readSession } from '../../../../lib/server/session';

/**
 * BFF logout. Best-effort revokes the API session, then always clears the cookie —
 * a failed server revoke must not leave the browser looking signed in.
 */
export async function POST() {
  const session = await readSession();
  if (session) {
    try {
      await apiClient.logout(session.accessToken);
    } catch {
      /* revoke is best-effort; the cookie is cleared regardless */
    }
  }
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
}
