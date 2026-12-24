import { NextResponse } from 'next/server';
import { updateNotificationPreferenceSchema } from '@akechi/contracts';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { readSession } from '../../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../../lib/server/problem-response';

/**
 * BFF: the signed-in user's notification channel preferences (E11.3). Own settings
 * only — the API scopes by the token's user; unknown kinds/channels fail validation.
 */
export async function GET() {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  try {
    return NextResponse.json(await apiClient.getNotificationPreferences(session.accessToken));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not load preferences' }, { status: 502 });
  }
}

export async function PUT(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  let dto;
  try {
    dto = updateNotificationPreferenceSchema.parse(await req.json());
  } catch (err) {
    return zodProblem(err, 'Invalid preference');
  }

  try {
    return NextResponse.json(await apiClient.updateNotificationPreference(session.accessToken, dto));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not save the preference' }, { status: 502 });
  }
}
