import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';
import { writeSessionCookie } from '../../../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../../../lib/server/problem-response';

/**
 * BFF invitation acceptance.
 *
 * Two shapes, decided by the API and not by the client:
 *
 *  - **New account** — the person just chose a name and password, so we sign them in
 *    immediately and land them in the app. The email comes from the server-side preview of
 *    the token, never from the request body: a caller must not be able to accept one
 *    invitation and be logged in as some other address.
 *  - **Existing account** — acceptance only added the membership. No credential was
 *    presented that we could turn into a session, so the page sends them to sign in.
 *
 * The membership is created either way; a failure after that point is a sign-in problem,
 * not a joining problem, and is reported as such.
 */
export async function POST(req: Request) {
  let token: string;
  let name: string | undefined;
  let password: string | undefined;
  try {
    const body = (await req.json()) as { token?: unknown; name?: unknown; password?: unknown };
    if (typeof body.token !== 'string' || !body.token) {
      return NextResponse.json({ error: 'This invitation link is incomplete' }, { status: 400 });
    }
    token = body.token;
    name = typeof body.name === 'string' && body.name ? body.name : undefined;
    password = typeof body.password === 'string' && body.password ? body.password : undefined;
  } catch (err) {
    return zodProblem(err, 'Invalid request body');
  }

  // Resolve the invitation's own email before accepting, so the sign-in below cannot be
  // pointed at an address the caller supplied.
  let email: string;
  try {
    ({ email } = await apiClient.previewInvitation(token));
  } catch (err) {
    if (err instanceof ApiError) {
      return apiProblem(err);
    }
    return NextResponse.json({ error: 'Could not check this invitation' }, { status: 502 });
  }

  let createdAccount: boolean;
  try {
    ({ createdAccount } = await apiClient.acceptInvitation(token, name, password));
  } catch (err) {
    if (err instanceof ApiError) {
      return apiProblem(err);
    }
    return NextResponse.json({ error: 'Could not accept this invitation' }, { status: 502 });
  }

  if (!createdAccount || !password) {
    return NextResponse.json({ status: 'joined', signInRequired: true });
  }

  try {
    const result = await apiClient.login(email, password);
    if (result.status !== 'authenticated' || !result.accessToken || !result.refreshToken) {
      // A brand-new account belongs to exactly one institute and has no MFA, so neither
      // other login branch is reachable here. If one ever is, sign-in is the safe fallback.
      return NextResponse.json({ status: 'joined', signInRequired: true });
    }

    const res = NextResponse.json({ status: 'authenticated', user: result.user });
    writeSessionCookie(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      tenantId: result.tenantId,
    });
    return res;
  } catch {
    return NextResponse.json({ status: 'joined', signInRequired: true });
  }
}
