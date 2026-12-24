import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../../lib/server/api-client';
import { readSession } from '../../../../../lib/server/session';
import { apiProblem } from '../../../../../lib/server/problem-response';

/**
 * BFF: duplicate a course (E6). A dedicated route rather than the transition proxy — duplication is
 * not a state-machine move — so this static `duplicate` segment takes priority over the sibling
 * `[action]` route. Attaches the bearer and returns the new draft course; the API enforces
 * `course.course.create`.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { id } = await params;
  try {
    const course = await apiClient.duplicateCourse(session.accessToken, id);
    return NextResponse.json(course, { status: 201 });
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not duplicate the course' }, { status: 502 });
  }
}
