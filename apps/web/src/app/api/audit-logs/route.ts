import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { readSession } from '../../../lib/server/session';
import { apiProblem } from '../../../lib/server/problem-response';

/**
 * Cursor pages of the audit log, for the viewer's "load more".
 *
 * A read route rather than a proxy so the query is parsed here and only the four supported
 * filters are forwarded — the API takes them from the query string, and passing the browser's
 * string through untouched is how an unintended parameter eventually becomes a feature.
 */
export async function GET(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const url = new URL(req.url);
  const limitParam = url.searchParams.get('limit');
  const parsedLimit = limitParam ? Number.parseInt(limitParam, 10) : NaN;

  try {
    const page = await apiClient.listAuditLogs(session.accessToken, {
      cursor: url.searchParams.get('cursor') ?? undefined,
      entityType: url.searchParams.get('entityType') ?? undefined,
      entityId: url.searchParams.get('entityId') ?? undefined,
      actorId: url.searchParams.get('actorId') ?? undefined,
      limit: Number.isFinite(parsedLimit) ? parsedLimit : 50,
    });
    return NextResponse.json(page);
  } catch (err) {
    if (err instanceof ApiError) {
      return apiProblem(err);
    }
    return NextResponse.json({ error: 'Audit service unavailable' }, { status: 502 });
  }
}
