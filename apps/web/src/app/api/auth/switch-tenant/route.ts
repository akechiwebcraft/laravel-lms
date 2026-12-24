import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { clearSessionCookie, readSession, writeSessionCookie } from '../../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../../lib/server/problem-response';

/**
 * Switch the active institute for a multi-tenant user.
 *
 * The API issues a fresh token pair scoped to the chosen tenant (after re-checking the
 * membership) — we swap the cookie to it. No password is re-presented because the
 * current session already proves identity; the API's membership check is the gate.
 */
export async function POST(req: Request) {
  const session = await readSession();
  if (!session) {
    return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  }

  let tenantId: string;
  try {
    const body = (await req.json()) as { tenantId?: unknown };
    if (typeof body.tenantId !== 'string' || !body.tenantId) {
      return NextResponse.json({ error: 'tenantId is required' }, { status: 400 });
    }
    tenantId = body.tenantId;
  } catch (err) {
    return zodProblem(err, 'Invalid request body');
  }

  try {
    const pair = await apiClient.switchTenant(session.accessToken, tenantId);
    const res = NextResponse.json({ ok: true });
    // Same person, same sitting — only the active institute changes, so the absolute cap keeps
    // counting from when they actually signed in.
    writeSessionCookie(res, { ...pair, tenantId, startedAt: session.startedAt });
    return res;
  } catch (err) {
    if (err instanceof ApiError) {
      const res = apiProblem(err);
      // A 401 means our session is gone — clear it so the UI falls back to login.
      if (err.status === 401) clearSessionCookie(res);
      return res;
    }
    return NextResponse.json({ error: 'Could not switch institute' }, { status: 502 });
  }
}
