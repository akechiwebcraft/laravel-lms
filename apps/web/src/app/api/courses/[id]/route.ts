import { NextResponse } from 'next/server';
import { updateCourseSchema } from '@akechi/contracts';
import { apiClient, ApiError } from '../../../../lib/server/api-client';
import { readSession } from '../../../../lib/server/session';
import { apiProblem, zodProblem } from '../../../../lib/server/problem-response';

/**
 * BFF: update / delete a single course. Forwards with the session bearer; the API
 * enforces `course.course.update` / `course.course.delete`. Delete is soft (the API
 * sets `deletedAt`), so this is reversible server-side.
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const { id } = await params;

  let dto;
  try {
    dto = updateCourseSchema.parse(await req.json());
  } catch (err) {
    return zodProblem(err, 'Please check the course details and try again.');
  }

  try {
    const course = await apiClient.updateCourse(session.accessToken, id, dto);
    return NextResponse.json(course);
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not update the course' }, { status: 502 });
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await readSession();
  if (!session) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const { id } = await params;

  try {
    const result = await apiClient.deleteCourse(session.accessToken, id);
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof ApiError) return apiProblem(err);
    return NextResponse.json({ error: 'Could not delete the course' }, { status: 502 });
  }
}
