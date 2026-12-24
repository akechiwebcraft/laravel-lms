import { NextResponse } from 'next/server';
import { apiClient, ApiError, type LoginResponse } from '../../../../lib/server/api-client';
import { writeSessionCookie } from '../../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../../lib/server/problem-response';

interface Body {
  email?: unknown;
  password?: unknown;
  tenantId?: unknown;
}

/**
 * BFF login.
 *
 * Forwards the credential to the API, and on success stores the returned tokens in the
 * httpOnly session cookie — the tokens never reach the client. The three login outcomes
 * (authenticated / mfa_required / tenant_selection_required) are passed back so the login
 * page can drive the next step, but only the authenticated branch ever sets a cookie.
 */
export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch (err) {
    return zodProblem(err, 'Invalid request body');
  }

  const email = typeof body.email === 'string' ? body.email : '';
  const password = typeof body.password === 'string' ? body.password : '';
  const tenantId = typeof body.tenantId === 'string' ? body.tenantId : undefined;

  if (!email || !password) {
    return NextResponse.json({ error: 'Email and password are required' }, { status: 400 });
  }

  let result: LoginResponse;
  try {
    result = tenantId
      ? await apiClient.selectTenant(email, password, tenantId)
      : await apiClient.login(email, password);
  } catch (err) {
    if (err instanceof ApiError) {
      return apiProblem(err);
    }
    return NextResponse.json({ error: 'Sign-in is temporarily unavailable' }, { status: 502 });
  }

  if (result.status === 'authenticated' && result.accessToken && result.refreshToken) {
    const res = NextResponse.json({ status: 'authenticated', user: result.user });
    writeSessionCookie(res, {
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      tenantId: result.tenantId,
    });
    return res;
  }

  // MFA or tenant selection needed — hand the branch back without any tokens.
  return NextResponse.json(result);
}
