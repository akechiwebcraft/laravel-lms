import { NextResponse } from 'next/server';
import { updateNotificationDigestSchema } from '@akechi/contracts';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';
import { readSession } from '../../../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../../../lib/server/problem-response';

/**
 * BFF: the signed-in user's email cadence (E11.8). Own settings only — the API scopes
 * by the token's user, and an unknown frequency fails validation before it leaves here.
 *
 * There is no GET: the cadence travels with the preference matrix (`GET /preferences`),
 * so a client that has the settings has the cadence.
 */
export async function PUT(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  let dto;
  try {
    dto = updateNotificationDigestSchema.parse(await req.json());
  } catch (err) {
    return zodProblem(err, 'Invalid email frequency');
  }

  try {
    return NextResponse.json(await apiClient.updateNotificationDigest(session.accessToken, dto));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not save the email frequency' }, { status: 502 });
  }
}
