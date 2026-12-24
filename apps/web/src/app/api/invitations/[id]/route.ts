import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { readSession } from '../../../../lib/server/session';
import { apiProblem } from '../../../../lib/server/problem-response';

/** Revoke a pending invitation. The API refuses (409) one that has already been accepted. */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { id } = await ctx.params;
  try {
    await apiClient.revokeInvitation(session.accessToken, id);
    return NextResponse.json({ revoked: true });
  } catch (err) {
    if (err instanceof ApiError) {
      return apiProblem(err);
    }
    return NextResponse.json({ error: 'Could not revoke the invitation' }, { status: 502 });
  }
}
