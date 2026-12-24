import { NextResponse } from 'next/server';
import { searchQuerySchema } from '@akechi/contracts';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { readSession } from '../../../lib/server/session';
import { apiProblem } from '../../../lib/server/problem-response';

/**
 * BFF: global search (E10). Attaches the bearer and forwards to the API, which
 * enforces `search.global.query` and trims results to what the caller may see
 * (staff → all courses incl. drafts, learner → enrolled published only).
 */
export async function GET(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const url = new URL(req.url);
  const parsed = searchQuerySchema.safeParse({
    q: url.searchParams.get('q') ?? '',
    limit: url.searchParams.get('limit') ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: 'Type at least 2 characters to search' }, { status: 400 });
  }

  try {
    const response = await apiClient.search(session.accessToken, parsed.data.q, parsed.data.limit);
    return NextResponse.json(response);
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Search is unavailable right now' }, { status: 502 });
  }
}
