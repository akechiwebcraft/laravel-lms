import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../../../lib/server/api-client';
import { readSession } from '../../../../../../lib/server/session';
import { apiProblem } from '../../../../../../lib/server/problem-response';

/**
 * BFF: re-queue one FAILED email delivery (E11.6). The API enforces
 * `notification.delivery.retry` and 409s anything not FAILED.
 */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { id } = await ctx.params;
  try {
    return NextResponse.json(await apiClient.retryNotificationDelivery(session.accessToken, id));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not retry delivery' }, { status: 502 });
  }
}
