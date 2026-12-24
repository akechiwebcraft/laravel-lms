import { NextResponse } from 'next/server';
import { createSavedSearchSchema } from '@akechi/contracts';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { readSession } from '../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../lib/server/problem-response';

/**
 * BFF: saved searches (E10.5). Attaches the bearer; the API enforces `search.saved.*` and
 * resolves ownership from the token's user — the list is "mine plus anyone's shared", and
 * only mine may be changed. Nothing about whose search this is comes from the client.
 */
export async function GET() {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  try {
    return NextResponse.json(await apiClient.listSavedSearches(session.accessToken));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not load your saved searches' }, { status: 502 });
  }
}

export async function POST(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  let dto;
  try {
    dto = createSavedSearchSchema.parse(await req.json());
  } catch (err) {
    return zodProblem(err, 'Give this search a name');
  }

  try {
    return NextResponse.json(await apiClient.createSavedSearch(session.accessToken, JSON.stringify(dto)));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not save this search' }, { status: 502 });
  }
}
