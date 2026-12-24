import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { readSession } from '../../../../lib/server/session';
import { apiProblem } from '../../../../lib/server/problem-response';

/** BFF: mark every own notification read (E11.1). Returns `{ unread: 0 }`. */
export async function POST() {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  try {
    return NextResponse.json(await apiClient.markAllNotificationsRead(session.accessToken));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not update notifications' }, { status: 502 });
  }
}
