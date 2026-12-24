import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { readSession } from '../../../lib/server/session';
import { apiProblem } from '../../../lib/server/problem-response';

/**
 * BFF: the signed-in user's notification inbox (E11.1). Attaches the bearer and
 * forwards; the API serves only the token's own rows — there is no cross-user path.
 */
export async function GET(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const url = new URL(req.url);
  try {
    const list = await apiClient.listNotifications(session.accessToken, {
      limit: url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : undefined,
      cursor: url.searchParams.get('cursor') ?? undefined,
      unread: url.searchParams.get('unread') === 'true' || undefined,
    });
    return NextResponse.json(list);
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not load notifications' }, { status: 502 });
  }
}
