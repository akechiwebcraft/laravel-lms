import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { clearSessionCookie } from '../../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../../lib/server/problem-response';

/**
 * BFF "set my new password".
 *
 * No session is issued on success. The API revokes every session for that user as part of
 * the reset — which is the point of a reset — so the correct next step is a fresh sign-in
 * with the new password. Any cookie this browser still holds is now dead, so it is cleared
 * here rather than left to fail on the next request.
 */
export async function POST(req: Request) {
  let token: string;
  let password: string;
  try {
    const body = (await req.json()) as { token?: unknown; password?: unknown };
    if (typeof body.token !== 'string' || !body.token) {
      return NextResponse.json({ error: 'This reset link is incomplete' }, { status: 400 });
    }
    if (typeof body.password !== 'string' || !body.password) {
      return NextResponse.json({ error: 'Choose a new password' }, { status: 400 });
    }
    token = body.token;
    password = body.password;
  } catch (err) {
    return zodProblem(err, 'Invalid request body');
  }

  try {
    await apiClient.resetPassword(token, password);
    const res = NextResponse.json({ reset: true });
    clearSessionCookie(res);
    return res;
  } catch (err) {
    if (err instanceof ApiError) {
      return apiProblem(err);
    }
    return NextResponse.json({ error: 'Could not reset your password' }, { status: 502 });
  }
}
