import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { readSession } from '../../../../lib/server/session';
import { apiProblem } from '../../../../lib/server/problem-response';

/**
 * BFF: whether AI features are available to this tenant right now (E12.2).
 *
 * The course page reads this server-side to decide whether the "Suggest an outline" panel
 * exists at all. This route exposes the same answer to the browser, so a client can re-check
 * without a full page load — and so the e2e suite can assert the honest rule (panel present
 * **iff** AI is available) rather than hard-coding one deployment's configuration.
 *
 * It carries no tenant data beyond the caller's own token budget, and the generation route it
 * describes is fully permission-gated, so knowing AI exists grants nothing.
 */
export async function GET() {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  try {
    return NextResponse.json(await apiClient.getAiStatus(session.accessToken));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not read AI status' }, { status: 502 });
  }
}
