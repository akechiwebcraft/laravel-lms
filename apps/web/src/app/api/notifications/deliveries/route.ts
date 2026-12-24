import { NextResponse } from 'next/server';
import type { DeliveryStatus } from '@akechi/contracts';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { readSession } from '../../../../lib/server/session';
import { apiProblem } from '../../../../lib/server/problem-response';

const STATUSES: DeliveryStatus[] = ['PENDING', 'SENT', 'FAILED'];

/**
 * BFF: the tenant's email delivery log (E11.6). The API enforces
 * `notification.delivery.view` — a non-admin gets its 403 verbatim.
 */
export async function GET(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const url = new URL(req.url);
  const status = url.searchParams.get('status');
  try {
    const list = await apiClient.listNotificationDeliveries(session.accessToken, {
      limit: url.searchParams.has('limit') ? Number(url.searchParams.get('limit')) : undefined,
      cursor: url.searchParams.get('cursor') ?? undefined,
      status: STATUSES.includes(status as DeliveryStatus) ? (status as DeliveryStatus) : undefined,
    });
    return NextResponse.json(list);
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not load deliveries' }, { status: 502 });
  }
}
