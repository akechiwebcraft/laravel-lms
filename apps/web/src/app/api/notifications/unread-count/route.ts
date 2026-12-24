import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { readSession } from '../../../../lib/server/session';
import { apiProblem } from '../../../../lib/server/problem-response';

/**
 * BFF: unread badge count for the signed-in user (E11.1), and its long-poll (E11.9, ADR 0012).
 *
 * `?waitFor=N` is forwarded, and forwarding it is the whole point of this file. It used to take no
 * request argument at all, so the parameter was dropped here — between a client that polls in a
 * `while` loop expecting the server to hold the request, and an API that implements exactly that
 * hold. The result was not a broken badge, which is why nobody noticed: the count was always
 * correct. It was **843 requests per minute per open tab**, measured, where the 25-second hold is
 * designed to produce about 2.4. At a thousand concurrent readers that is roughly 14,000 requests
 * a second for a number that changes a few times a day.
 *
 * A dropped parameter in a proxy is invisible to every check this repository runs: the client is
 * right, the API is right, and this file looked like an ordinary pass-through. Only watching the
 * network on a running page shows it.
 */
export async function GET(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  // A non-numeric value is treated as absent rather than rejected: a malformed parameter should
  // give the reader a plain count, not an error inside a badge.
  const raw = new URL(req.url).searchParams.get('waitFor');
  const parsed = raw === null ? Number.NaN : Number(raw);
  const waitFor = Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;

  try {
    return NextResponse.json(await apiClient.unreadNotificationCount(session.accessToken, waitFor));
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not load the unread count' }, { status: 502 });
  }
}
