import { NextResponse } from 'next/server';
import { suggestQuerySchema } from '@akechi/contracts';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { readSession } from '../../../../lib/server/session';
import { apiProblem } from '../../../../lib/server/problem-response';

/**
 * BFF: typeahead (E10.4). Attaches the bearer and forwards; the API enforces
 * `search.global.query` and applies the same permission trim as `GET /search`, so a
 * suggestion can never name a course the caller could not already find.
 */
export async function GET(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const url = new URL(req.url);
  const parsed = suggestQuerySchema.safeParse({
    q: url.searchParams.get('q') ?? '',
    limit: url.searchParams.get('limit') ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: 'Type at least 1 character' }, { status: 400 });
  }

  try {
    return NextResponse.json(await apiClient.suggest(session.accessToken, parsed.data.q, parsed.data.limit));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Search is unavailable right now' }, { status: 502 });
  }
}
