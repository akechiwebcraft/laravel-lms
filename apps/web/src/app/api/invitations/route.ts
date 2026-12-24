import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { readSession } from '../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../lib/server/problem-response';

/**
 * Send an invitation (C2). The API emails the link and also returns the raw token, which
 * this route passes back so the admin screen can offer a copyable link — the honest answer
 * when `MAIL_DRIVER=log` or an address bounces.
 *
 * Two operations live in explicit files rather than a catch-all: only `POST /invitations`
 * and `DELETE /invitations/:id` exist, and a catch-all cannot match the bare collection path.
 */
export async function POST(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  let email: string;
  let roleKey: string;
  try {
    const body = (await req.json()) as { email?: unknown; roleKey?: unknown };
    if (typeof body.email !== 'string' || !body.email) {
      return NextResponse.json({ error: 'Enter an email address' }, { status: 400 });
    }
    if (typeof body.roleKey !== 'string' || !body.roleKey) {
      return NextResponse.json({ error: 'Choose a role' }, { status: 400 });
    }
    email = body.email;
    roleKey = body.roleKey;
  } catch (err) {
    return zodProblem(err, 'Invalid request body');
  }

  try {
    const created = await apiClient.createInvitation(session.accessToken, email, roleKey);
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    if (err instanceof ApiError) {
      return apiProblem(err);
    }
    return NextResponse.json({ error: 'Could not send the invitation' }, { status: 502 });
  }
}
