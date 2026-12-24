import { NextResponse } from 'next/server';
import { updateSavedSearchSchema } from '@akechi/contracts';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { readSession } from '../../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../../lib/server/problem-response';

/**
 * BFF: one saved search (E10.5). Ownership is decided by the API from the token's user —
 * this proxy deliberately knows nothing about it, so there is one place to get it wrong
 * rather than two.
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  let dto;
  try {
    dto = updateSavedSearchSchema.parse(await req.json());
  } catch (err) {
    return zodProblem(err, 'Nothing to change');
  }

  const { id } = await ctx.params;
  try {
    return NextResponse.json(await apiClient.updateSavedSearch(session.accessToken, id, JSON.stringify(dto)));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not update this saved search' }, { status: 502 });
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { id } = await ctx.params;
  try {
    await apiClient.deleteSavedSearch(session.accessToken, id);
    return new NextResponse(null, { status: 204 });
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not delete this saved search' }, { status: 502 });
  }
}
