import { NextResponse } from 'next/server';
import { courseTransitionSchema } from '@akechi/contracts';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';
import { readSession } from '../../../../../lib/server/session';
import { apiProblem } from '../../../../../lib/server/problem-response';

/**
 * BFF: run a course publishing-workflow transition.
 *
 * The `action` segment is validated against the shared `courseTransitionSchema`, so only
 * the seven known transitions forward — this can't become a generic course proxy. The API
 * enforces both the per-transition permission and the state-machine legality; here we only
 * attach the bearer and pass any reason (reject) through.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; action: string }> }) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { id, action } = await params;
  const parsed = courseTransitionSchema.safeParse(action);
  if (!parsed.success) return NextResponse.json({ error: 'Unknown transition' }, { status: 404 });

  const body = await req.text();
  try {
    const course = await apiClient.transitionCourse(session.accessToken, id, parsed.data, body || undefined);
    return NextResponse.json(course);
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not update the course' }, { status: 502 });
  }
}
