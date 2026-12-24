import { NextResponse } from 'next/server';
import { apiClient, ApiError } from '../../../../../../../../lib/server/api-client';
import { readSession } from '../../../../../../../../lib/server/session';
import { apiProblem } from '../../../../../../../../lib/server/problem-response';

/**
 * BFF: diff two published course versions (E6). Attaches the bearer and forwards to the API, which
 * enforces `course.course.view`. Returns the structural diff (`CourseVersionDiff`).
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string; version: string; against: string }> },
) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  const { id, version, against } = await params;
  const from = Number(version);
  const to = Number(against);
  if (!Number.isInteger(from) || from < 1 || !Number.isInteger(to) || to < 1) {
    return NextResponse.json({ error: 'Invalid version' }, { status: 400 });
  }

  try {
    const diff = await apiClient.diffCourseVersions(session.accessToken, id, from, to);
    return NextResponse.json(diff);
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not diff the versions' }, { status: 502 });
  }
}
