import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';
import { readSession } from '../../../../../lib/server/session';
import { apiProblem } from '../../../../../lib/server/problem-response';

/** BFF: mark one own notification read (E11.1). Returns the new unread count. */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { id } = await params;
  try {
    return NextResponse.json(await apiClient.markNotificationRead(session.accessToken, id));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not update the notification' }, { status: 502 });
  }
}
