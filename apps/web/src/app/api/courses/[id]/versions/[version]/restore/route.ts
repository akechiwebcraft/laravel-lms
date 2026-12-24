import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../../../../lib/server/api-client';
import { readSession } from '../../../../../../../lib/server/session';
import { apiProblem } from '../../../../../../../lib/server/problem-response';

/**
 * BFF: restore a course to a past version (E6). Attaches the bearer and forwards to the API, which
 * enforces `course.course.update` and refuses a non-draft course (409). Returns the updated course.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ id: string; version: string }> }) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { id, version } = await params;
  const n = Number(version);
  if (!Number.isInteger(n) || n < 1) return NextResponse.json({ error: 'Invalid version' }, { status: 400 });

  try {
    const course = await apiClient.restoreCourseVersion(session.accessToken, id, n);
    return NextResponse.json(course);
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not restore the course' }, { status: 502 });
  }
}
