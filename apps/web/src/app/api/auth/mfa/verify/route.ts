import { NextResponse } from 'next/server';
import { apiClient, ApiError, type LoginResponse } from '../../../../../lib/server/api-client';
import { writeSessionCookie } from '../../../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../../../lib/server/problem-response';

/**
 * BFF second factor.
 *
 * The mirror of `/api/auth/login`: the challenge that login handed back is answered here,
 * and this is where the session cookie is finally set. The code may be a 6-digit TOTP or
 * one of the user's recovery codes — the API accepts either, and this route does not need
 * to know which.
 */
export async function POST(req: Request) {
  let challengeId: string;
  let code: string;
  try {
    const body = (await req.json()) as { challengeId?: unknown; code?: unknown };
    if (typeof body.challengeId !== 'string' || typeof body.code !== 'string') {
      return NextResponse.json({ error: 'Enter your verification code' }, { status: 400 });
    }
    challengeId = body.challengeId;
    code = body.code.trim();
  } catch (err) {
    return zodProblem(err, 'Invalid request body');
  }

  let result: LoginResponse;
  try {
    result = await apiClient.verifyMfa(challengeId, code);
  } catch (err) {
    if (err instanceof ApiError) {
      return apiProblem(err);
    }
    return NextResponse.json({ error: 'Sign-in is temporarily unavailable' }, { status: 502 });
  }

  if (result.status !== 'authenticated' || !result.accessToken || !result.refreshToken) {
    // The API only ever answers a verified challenge with a session; anything else here
    // would be a contract change, and guessing at it would mean a page that looks signed
    // in without a cookie.
    return NextResponse.json({ error: 'Could not complete sign-in' }, { status: 502 });
  }

  const res = NextResponse.json({ status: 'authenticated', user: result.user });
  writeSessionCookie(res, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    tenantId: result.tenantId,
  });
  return res;
}
