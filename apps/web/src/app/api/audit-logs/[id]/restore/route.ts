import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';
import { readSession } from '../../../../../lib/server/session';
import { apiProblem } from '../../../../../lib/server/problem-response';

/**
 * Preview (GET) and apply (POST) a restore from one audit entry.
 *
 * Two verbs on one path because they are the same question asked twice — "what would this
 * change" and "do it" — and the API answers both with the same shape. The BFF forwards nothing
 * but the id: what may be restored, and by whom, is decided server-side (RestoreService).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return proxy(params, (token, id) => apiClient.previewAuditRestore(token, id));
}

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return proxy(params, (token, id) => apiClient.restoreFromAudit(token, id));
}

async function proxy(params: Promise<{ id: string }>, run: (token: string, id: string) => Promise<unknown>) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { id } = await params;
  try {
    return NextResponse.json(await run(session.accessToken, id));
  } catch (err) {
    if (err instanceof ApiError) {
      return apiProblem(err);
    }
    return NextResponse.json({ error: 'Audit service unavailable' }, { status: 502 });
  }
}
