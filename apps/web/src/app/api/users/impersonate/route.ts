import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { readSession, writeSessionCookie } from '../../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../../lib/server/problem-response';

/**
 * Begin impersonating a member (`identity.user.impersonate`).
 *
 * Its own route rather than a line in the `[[...path]]` proxy, because it does something no proxy
 * does: it **replaces the caller's session cookie**. That is a decision worth writing down in one
 * obvious place rather than hiding behind a path allowlist.
 *
 * The design is deliberately the simple one: **one cookie, and ending the impersonation signs you
 * out.** The alternative — keeping the administrator's own session alongside the impersonated one
 * — needs a second cookie and a defined precedence between them, which is a security design with
 * its own failure modes, not a wiring task. Signing out at the end is honest, has no precedence
 * question, and the banner says so before anyone starts.
 *
 * There is no refresh token: the API issues none for an impersonation session, so it expires in an
 * hour rather than rolling forward. When it does, the existing middleware finds an unusable refresh
 * token, clears the cookie and redirects to /login — which is exactly the intended ending.
 */
export async function POST(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  let userId: string;
  try {
    const body = (await req.json()) as { userId?: unknown };
    if (typeof body.userId !== 'string') throw new Error('bad body');
    userId = body.userId;
  } catch (err) {
    return zodProblem(err, 'A userId is required');
  }

  try {
    const result = await apiClient.impersonate(session.accessToken, userId);
    const res = NextResponse.json({ actingAs: result.actingAs, expiresAt: result.expiresAt });
    writeSessionCookie(res, {
      accessToken: result.accessToken,
      // Empty on purpose — an impersonation session must not be extendable. The middleware
      // treats a failed refresh as "sign out", which is the ending this flow wants.
      refreshToken: '',
      tenantId: session.tenantId,
    });
    return res;
  } catch (err) {
    if (err instanceof ApiError) {
      return apiProblem(err);
    }
    return NextResponse.json({ error: 'People service unavailable' }, { status: 502 });
  }
}
