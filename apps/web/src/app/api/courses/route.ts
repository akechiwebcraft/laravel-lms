import { NextResponse } from 'next/server';
import { createCourseSchema } from '@akechi/contracts';
import { apiClient, ApiError } from '../../../lib/server/api-client';
import { readSession } from '../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../lib/server/problem-response';

/**
 * BFF: create a course.
 *
 * The browser posts here (same-origin, cookie-authenticated); this handler attaches the
 * session's bearer token and forwards to the API, which is where the real
 * `course.course.create` permission is enforced. The token never reaches client JS.
 * Validation is the shared Zod contract — the same shape the API re-validates.
 */
export async function POST(req: Request) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });

  let dto;
  try {
    dto = createCourseSchema.parse(await req.json());
  } catch (err) {
    return zodProblem(err, 'Please check the course details and try again.');
  }

  try {
    const course = await apiClient.createCourse(session.accessToken, dto);
    return NextResponse.json(course, { status: 201 });
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not create the course' }, { status: 502 });
  }
}
